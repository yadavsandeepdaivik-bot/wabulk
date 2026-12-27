process.env.TZ = process.env.TZ || "Asia/Kolkata";
const compression = require("compression"), express = require("express"), fs = require("fs"), path = require("path"), vm = require("vm"), crypto = require("crypto"), QR = require("qrcode"), pino = require("pino");
const SENT = new Map(), RETRY = new Map();   // sent messages (for re-send on retry) and retry counters
const retryCache = { get: k => RETRY.get(k), set: (k, v) => { RETRY.set(k, v); if (RETRY.size > 5000) RETRY.delete(RETRY.keys().next().value); }, del: k => RETRY.delete(k), flushAll: () => RETRY.clear() };
process.on("unhandledRejection", e => console.log("unhandledRejection:", e?.message || e));
process.on("uncaughtException", e => console.log("uncaughtException:", e?.message || e));
let BAI, WAVER;   // Baileys 7 is an ES module, so it is loaded with import(); the WhatsApp version is looked up only once
const loadBaileys = async () => BAI || (BAI = await import("@whiskeysockets/baileys"));
const DATA = process.env.DATA_DIR || "./data", AUTH = process.env.AUTH_DIR || path.join(DATA, "auth"), PORT = process.env.PORT || 3000;
// >>> ADMIN PASSWORD: yahan apna naya password likho (ya Railway Variable ADMIN_PASSWORD set karo). Badalke redeploy karte hi admin ka password ye ho jayega.
const PASS = process.env.ADMIN_PASSWORD || "admin123", SECRET = process.env.SECRET || PASS;
fs.mkdirSync(DATA, { recursive: true }); fs.mkdirSync(AUTH, { recursive: true });

// =====================================================================
//  STORAGE  -> db.users (login IDs), db.data[user] (PRIVATE per user), db.stats[user] (lifetime counters for admin)
// =====================================================================
const FILE = path.join(DATA, "store.json");
let raw = {}; try { raw = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (e) {}
let db;
if (raw.users) db = { users: raw.users, data: raw.data || {}, stats: raw.stats || {}, passSrc: raw.passSrc };
else { // one-time migration from the old single shared store: everything goes to "admin"
  db = { users: raw.wbs_users || [], data: {}, stats: {} };
  const old = {}; for (const k in raw) if (k.startsWith("wbs_") && k !== "wbs_users" && k !== "wbs_pwv") old[k] = raw[k];
  if (Object.keys(old).length) db.data.admin = old;
}
db.pol = raw.pol || {}; db.act = raw.act || [];
const hash = (p, salt) => crypto.createHash("sha256").update(salt + p).digest("hex");
if (!db.users.length) { const salt = crypto.randomUUID(); db.users.push({ user: "admin", name: "Admin", role: "admin", salt, hash: hash(PASS, salt) }); }
{ // admin password sync: runs only when PASS above has changed since last start (a password changed from the Admin page stays until PASS is edited again)
  const src = hash(PASS, "src"), a = db.users.find(x => x.user === "admin");
  if ((db.passSrc !== undefined || !!process.env.ADMIN_PASSWORD) && db.passSrc !== src && a) { a.salt = crypto.randomUUID(); a.hash = hash(PASS, a.salt); console.log("Admin password updated from server.js / ADMIN_PASSWORD"); }
  db.passSrc = src;
}
const p2 = n => String(n).padStart(2, "0"), dk = ts => { const d = new Date(ts); return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()); };
// build lifetime stats from old history once (so existing numbers do not start from 0)
for (const u in db.data) if (!db.stats[u]) { const t = db.stats[u] = { sent: 0, failed: 0, days: {}, last: 0 };
  for (const h of db.data[u].wbs_hist || []) { if (h.ok) { t.sent++; const d = dk(h.ts); t.days[d] = (t.days[d] || 0) + 1; } else t.failed++; t.last = Math.max(t.last, h.ts || 0); } }
let wt; const save = () => { if (wt) return; wt = setTimeout(() => { wt = null; const tmp = FILE + ".tmp"; fs.writeFile(tmp, JSON.stringify(db), e => { if (!e) fs.rename(tmp, FILE, () => {}); }); }, 5000); };
save();
const getUser = u => db.users.find(x => x.user === u), udata = u => db.data[u] || (db.data[u] = {});
const ver = {};
const kvGet = (u, k) => udata(u)[k];
const kvSet = (u, k, v, persist = 1) => { udata(u)[k] = v; (ver[u] || (ver[u] = {}))[k] = ((ver[u] || {})[k] || 0) + 1; if (persist) save(); };
const bump = (u, ok) => { const t = db.stats[u] || (db.stats[u] = { sent: 0, failed: 0, days: {}, last: 0 }); t.last = Date.now();
  if (ok) { t.sent++; const d = dk(Date.now()); t.days[d] = (t.days[d] || 0) + 1; const ks = Object.keys(t.days).sort(); while (ks.length > 400) delete t.days[ks.shift()]; } else t.failed++; save(); };

// =====================================================================
//  WHATSAPP  -> one connection (socket) PER USER, own auth folder
// =====================================================================
const authDir = u => path.join(AUTH, Buffer.from(u).toString("hex"));
// old single-number setup (creds.json directly in AUTH) -> moves to admin
if (fs.existsSync(path.join(AUTH, "creds.json"))) { const d = authDir("admin"); fs.mkdirSync(d, { recursive: true });
  for (const f of fs.readdirSync(AUTH)) if (f !== path.basename(d) && fs.statSync(path.join(AUTH, f)).isFile()) fs.renameSync(path.join(AUTH, f), path.join(d, f)); }
const sess = {};
const sessOf = u => sess[u] || (sess[u] = { sock: null, qr: "", me: "", wa: "connecting", on: false, starting: false, lastPoll: 0, err: "" });
const isLinked = u => fs.existsSync(path.join(authDir(u), "creds.json"));
async function connect(u) {
  const S = sessOf(u); if (S.starting || S.dead) return; S.starting = true; S.on = true;
  try {
    const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = await loadBaileys();
    const { state, saveCreds } = await useMultiFileAuthState(authDir(u));
    if (!WAVER) WAVER = await Promise.race([fetchLatestBaileysVersion().then(r => r.version).catch(() => null), sleep(5000).then(() => null)]);
    const sock = makeWASocket({ auth: state, ...(WAVER ? { version: WAVER } : {}), logger: pino({ level: "silent" }), browser: ["Bulk Sender", "Chrome", "1.0"], keepAliveIntervalMs: 20000, shouldSyncHistoryMessage: () => false, getMessage: async key => SENT.get(key.id), msgRetryCounterCache: retryCache, markOnlineOnConnect: false, syncFullHistory: false, generateHighQualityLinkPreview: false });
    S.sock = sock; sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", async upd => {
      if (S.sock !== sock) return;
      if (upd.qr) { S.qr = await QR.toDataURL(upd.qr); S.wa = "qr"; }
      if (upd.connection === "open") {
        const num = sock.user.id.split(":")[0].split("@")[0];
        const dup = Object.keys(sess).find(o => o !== u && sess[o].wa === "connected" && sess[o].me === num);
        if (dup) { S.err = "This number is already linked to another user. Use a different number."; S.qr = ""; S.wa = "connecting"; try { await sock.logout(); } catch (e) {} return; }
        S.err = ""; S.qr = ""; S.wa = "connected"; if (S.me !== num) act(u, "WhatsApp linked +" + num); S.me = num; kvSet(u, "wbs_wa", { number: num, last: num, ts: Date.now() });
      }
      if (upd.connection === "close") {
        S.wa = "connecting"; S.me = ""; S.qr = ""; S.sock = null;
        const code = upd.lastDisconnect?.error?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) { fs.rmSync(authDir(u), { recursive: true, force: true }); kvSet(u, "wbs_wa", { number: "", last: "", ts: Date.now() }, 0); }
        if (S.dead || !getUser(u)) return;
        if (state.creds.registered || Date.now() - S.lastPoll < 120000) setTimeout(() => connect(u), 2000); else S.on = false;   // unlinked user with no page open: stop retrying
      }
    });
  } catch (e) { console.log("connect error", u, e.message); setTimeout(() => connect(u), 5000); }
  finally { S.starting = false; }
}
setInterval(() => { for (const u in sess) if (sess[u].wa === "connected") kvSet(u, "wbs_wa", { number: sess[u].me, last: sess[u].me, ts: Date.now() }, 0); }, 20000);
async function dropWA(u, wipe) { const S = sessOf(u); if (wipe) S.dead = true; try { await S.sock?.logout(); } catch (e) {} if (wipe || !S.sock) fs.rmSync(authDir(u), { recursive: true, force: true }); if (wipe) delete sess[u]; }

// =====================================================================
//  SENDING ENGINE -> runs separately for each user (own queue, own limits, own history)
// =====================================================================
const K = { st: "wbs_state", hist: "wbs_hist", beat: "wbs_beat", status: "wbs_status", cfg: "wbs_cfg" };
const sleep = ms => new Promise(r => setTimeout(r, ms)), rnd = (a, b) => a + Math.random() * (b - a);
const sentToday = u => { const d = new Date(); d.setHours(0, 0, 0, 0); return (kvGet(u, K.hist) || []).filter(x => x.ok && x.ts >= d.getTime()).length; };
const live = (u, s) => { const c = kvGet(u, K.cfg) || {};
  if (c.min) { s.min = Math.max(5, +c.min); s.max = Math.max(s.min + 1, +c.max || 25); } if (c.cap) s.cap = +c.cap;
  if (c.batch !== undefined) s.batchN = +c.batch || 0; if (c.bmin) { s.breakMin = +c.bmin; s.breakMax = Math.max(s.breakMin, +c.bmax || s.breakMin); } return s; };
const busy = {};
const pol = u => db.pol[u] || {}, setPol = (u, patch) => { db.pol[u] = { ...pol(u), ...patch }; save(); };
const act = (user, evt, ip) => { db.act.push({ ts: Date.now(), user, evt, ip: ip || "" }); if (db.act.length > 2000) db.act.splice(0, db.act.length - 2000); save(); };
const day0 = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const warmCap = u => { const f = (kvGet(u, K.hist) || []).find(x => x.ok); return 20 + 10 * (f ? Math.floor((day0(Date.now()) - day0(f.ts)) / 864e5) : 0); };   // warm-up: 20, 30, 40... per day
const capFor = (u, base) => { const p = pol(u); let c = +base || 100; if (p.limit) c = Math.min(c, +p.limit); if (p.warmup) c = Math.min(c, warmCap(u)); return c; };
const health = u => { const h = (kvGet(u, K.hist) || []).slice(-50), n = h.length, f = h.filter(x => !x.ok).length, pct = n ? Math.round(f * 100 / n) : 0;
  return n < 10 ? { level: "new", label: "Not enough data yet", pct, n } : pct < 10 ? { level: "safe", label: "Safe", pct, n } : pct < 25 ? { level: "caution", label: "Caution", pct, n } : { level: "risky", label: "Risky: reduce sending", pct, n }; };
const FEM = new Set("sonam priya anita pooja neha kajal riya kavita sunita geeta seema rekha sapna manisha ritu nisha swati anjali shweta komal divya payal simran jyoti sakshi pallavi ankita sneha megha rani sita laxmi lakshmi radha mamta sarita suman shilpa preeti deepa asha usha meena sangeeta rupali tina pinky khushboo sana fatima ayesha".split(" "));
const MALE_A = new Set("ravi hari krishna rama surya raja harsha sagar mohi rishi vijay ajay sanjay abhay jai".split(" "));
const genderOf = x => { const g = pol(x.user).gender; if (g) return g; const n = String(x.name || "").trim().split(/\s+/)[0].toLowerCase();
  return FEM.has(n) ? "f" : MALE_A.has(n) ? "m" : /(a|i|ee)$/.test(n) && n.length > 3 ? "f" : "m"; };
const upl = u => path.join(DATA, "uploads", Buffer.from(u).toString("hex"));
async function step(u) {
  if (busy[u]) return; busy[u] = true;
  const S = sessOf(u), status = t => kvSet(u, K.status, t, 0), beat = () => kvSet(u, K.beat, Date.now(), 0);
  const finish = (s, msg, paused) => { s.running = false; s.paused = !!paused; s.done = !paused; kvSet(u, K.st, s); status(msg); };
  const countdown = async (label, secs) => { for (let t = secs; t > 0; t--) { status(`${label} ${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`); beat(); await sleep(1000); if (!(kvGet(u, K.st) || {}).running) return false; } return true; };
  try {
    let s = kvGet(u, K.st); if (!s || !s.running) return;
    const pl = pol(u); if (pl.disabled || pl.paused) return status(pl.disabled ? "This ID is disabled by admin." : "Paused by admin.");
    beat(); if (S.wa !== "connected") return status("Waiting for WhatsApp connection (scan the QR code)...");
    const item = s.queue[s.idx]; if (!item) return finish(s, "All done");
    if (sentToday(u) >= capFor(u, s.cap)) return finish(s, "Daily limit reached. Resume tomorrow.", true);
    status(`Sending ${s.idx + 1}/${s.queue.length}: ${item.phone}...`);
    let res;
    const wt = (p, ms) => Promise.race([p, sleep(ms).then(() => { throw new Error("Timed Out"); })]);   // never wait forever on WhatsApp
    try {
      let jid = item.phone + "@s.whatsapp.net";
      try { const r = await wt(S.sock.onWhatsApp(item.phone), 10000);   // number check; if it fails or times out ("bad-request") we just send directly
        if (r && r[0] && !r[0].exists) throw Object.assign(new Error("not on WhatsApp"), { skip: 1 }); if (r && r[0] && r[0].jid) jid = r[0].jid;
      } catch (e) { if (e.skip) throw e; }
      const at = kvGet(u, "wbs_attach"); let msg = { text: item.text };
      if (at && fs.existsSync(upl(u))) { const b = fs.readFileSync(upl(u)); msg = /^image\//.test(at.type) ? { image: b, caption: item.text } : /^video\//.test(at.type) ? { video: b, caption: item.text } : { document: b, mimetype: at.type, fileName: at.name, caption: item.text }; }
      if (process.env.TYPING !== "off") try { await wt(S.sock.presenceSubscribe(jid), 8000); await wt(S.sock.sendPresenceUpdate("composing", jid), 8000); await sleep(2000 + Math.random() * 2000); await wt(S.sock.sendPresenceUpdate("paused", jid), 8000); } catch (e) {}   // typing...
      const sent = await wt(S.sock.sendMessage(jid, msg), 45000); res = { ok: true, info: "sent" };
      if (sent?.key?.id) { SENT.set(sent.key.id, sent.message); if (SENT.size > 2000) SENT.delete(SENT.keys().next().value); }
    } catch (e) { const m = String(e.message);
      res = { ok: false, info: m === "bad-request" ? "rejected by WhatsApp (bad-request)" : m.slice(0, 70),
        timeout: /time.?out|connection (closed|lost|failure)|stream errored|not open/i.test(m) || [408, 428, 500, 503, 515].includes(e?.output?.statusCode),
        limited: /rate-overlimit|forbidden|too.?many/i.test(m) || [403, 429].includes(e?.output?.statusCode) }; }
    s = kvGet(u, K.st); if (!s || !s.running) return; s = live(u, s);
    if (res.limited) return finish(s, "WhatsApp is limiting this number. Campaign paused: wait a few hours before resuming.", true);
    if (res.timeout) { s.tries = (s.tries || 0) + 1;   // connection stuck: reconnect and retry the same number (max 3 times)
      if (s.tries < 3) { kvSet(u, K.st, s); status("Connection slow, reconnecting and retrying..."); if (s.tries >= 2) try { S.sock.end(new Error("Timed Out, reconnecting")); } catch (e) {} await sleep(s.tries >= 2 ? 15000 : 3000); return; } }
    s.tries = 0;
    s.results.push({ phone: item.phone, status: res.ok ? "sent" : "failed", info: res.info });
    const h = kvGet(u, K.hist) || []; h.push({ ts: Date.now(), from: S.me, key: item.key || "", camp: s.camp || "", phone: item.phone, text: item.text, ok: res.ok, info: res.info }); kvSet(u, K.hist, h.slice(-3000));
    bump(u, res.ok);
    s.idx++; kvSet(u, K.st, s);
    if (s.idx >= s.queue.length) return finish(s, "All done");
    if (sentToday(u) >= capFor(u, s.cap)) return finish(s, "Daily limit reached. Resume tomorrow.", true);
    if (s.batchN && s.idx % s.batchN === 0 && !(await countdown("Batch break, resuming in", Math.round(rnd(s.breakMin, s.breakMax) * 60)))) return;
    await countdown("Next message in", Math.ceil(rnd(s.min, s.max)));
  } finally { busy[u] = false; }
}
setInterval(() => db.users.forEach(x => step(x.user).catch(e => console.log("step error", x.user, e.message))), 1000);

// =====================================================================
//  SCHEDULED CAMPAIGNS + PTP AUTO REMINDERS -> background.js runs in a separate sandbox PER USER
// =====================================================================
const ctxs = {};
function ctxOf(u) {
  if (ctxs[u]) return ctxs[u];
  const lc = { get: (k, cb) => { const o = {}; if (typeof k === "string") o[k] = kvGet(u, k); cb && cb(o); return Promise.resolve(o); }, set: (o, cb) => { for (const k in o) kvSet(u, k, o[k]); cb && cb(); return Promise.resolve(); } };
  const noop = async () => {}, ev = { addListener() {} };
  const ctx = { console, setTimeout, Date, Math, crypto, TextEncoder, TextDecoder, URL, chrome: { storage: { local: lc, session: { get: async () => ({ wbs_sess: { user: u } }) } }, tabs: { query: async () => [], create: noop, update: noop, reload: noop, sendMessage: noop }, windows: { update: noop }, alarms: { create() {}, onAlarm: ev }, action: { onClicked: ev }, runtime: { onInstalled: ev, onStartup: ev } } };
  ctx.importScripts = f => vm.runInContext(fs.readFileSync(path.join(__dirname, "public", f), "utf8"), ctx);
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, "background.js"), "utf8"), ctx);
  return ctxs[u] = ctx;
}
setInterval(() => db.users.forEach(x => { try { vm.runInContext("tick().catch(e => console.log('tick error', e.message))", ctxOf(x.user)); } catch (e) { console.log("tick error", x.user, e.message); } }), +process.env.TICK_MS || 60000);

// =====================================================================
//  WEB
// =====================================================================
const sign = s => crypto.createHmac("sha256", SECRET).update(s).digest("hex"), fails = {};
const app = express(); app.set("trust proxy", 1); app.use(compression()); app.use(express.json({ limit: "20mb" }));
app.get("/health", (q, s) => s.send("ok"));
app.post("/api/login", (q, s) => {
  const ip = q.ip, f = fails[ip] || { n: 0, t: 0 };
  if (f.n >= 8 && Date.now() - f.t < 60000) return s.status(429).json({ error: "Too many attempts. Try again in a minute." });
  const u = getUser(String(q.body?.user || "").trim().toLowerCase());
  if (!u || hash(String(q.body?.pass || ""), u.salt) !== u.hash) { fails[ip] = { n: f.n + 1, t: Date.now() }; act(String(q.body?.user || "?"), "Login failed", ip); return s.status(401).json({ error: "Incorrect username or password" }); }
  if (pol(u.user).disabled) return s.status(403).json({ error: "This ID is disabled. Contact the admin." });
  delete fails[ip]; act(u.user, "Login", ip); const v = u.user + "." + Date.now();
  s.setHeader("Set-Cookie", "t=" + encodeURIComponent(v + "." + sign(v)) + "; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000" + (q.secure ? "; Secure" : ""));
  s.json({ ok: 1, user: u.user, name: u.name, role: u.role });
});
app.post("/api/logout", (q, s) => { s.setHeader("Set-Cookie", "t=; Path=/; Max-Age=0"); s.json({ ok: 1 }); });
app.use("/api", (q, s, n) => {   // every other /api call needs a valid login; q.user is taken ONLY from the signed cookie
  const m = /(?:^|;\s*)t=([^;]+)/.exec(q.headers.cookie || "");
  if (m) { const v = decodeURIComponent(m[1]), i = v.lastIndexOf("."), b = v.slice(0, i), u = b.slice(0, b.lastIndexOf("."));
    const o = i > 0 && sign(b) === v.slice(i + 1) && getUser(u); if (o && pol(u).disabled) { s.status(401).json({ error: "login" }); return; } if (o) { q.user = u; q.role = o.role; return n(); } }
  s.status(401).json({ error: "login" });
});
app.get("/api/me", (q, s) => { const u = getUser(q.user), p = pol(u.user), c = kvGet(u.user, K.cfg) || {};
  s.json({ user: u.user, name: u.name, role: u.role, gender: genderOf(u), health: health(u.user), today: sentToday(u.user), cap: capFor(u.user, c.cap), limit: p.limit || 0, warmup: !!p.warmup, warmCap: warmCap(u.user), paused: !!p.paused, wa: sessOf(u.user).wa }); });
app.post("/api/password", (q, s) => {
  const u = getUser(q.user), cur = String(q.body?.cur || ""), np = String(q.body?.np || "");
  if (hash(cur, u.salt) !== u.hash) return s.json({ error: "Current password is incorrect" });
  if (np.length < 6) return s.json({ error: "New password must be at least 6 characters" });
  u.salt = crypto.randomUUID(); u.hash = hash(np, u.salt); save(); s.json({ ok: 1 });
});
// ---- per-user data: a user can ONLY read/write his own keys ----
const okKey = k => /^wbs_[a-z0-9_]+$/.test(k);
app.get("/api/kv/:k", (q, s) => okKey(q.params.k) ? s.json({ v: kvGet(q.user, q.params.k) }) : s.status(400).json({}));
app.post("/api/kv/:k", (q, s) => { if (!okKey(q.params.k)) return s.status(400).json({}); kvSet(q.user, q.params.k, q.body.v); s.json({ ok: 1 }); });
app.get("/api/ver", (q, s) => s.json(ver[q.user] || {}));
// ---- my own WhatsApp link ----
app.get("/api/wa", (q, s) => { const S = sessOf(q.user); S.lastPoll = Date.now(); if (!S.on && !S.starting) connect(q.user); s.json({ wa: S.wa, qr: S.qr, me: S.me, err: S.err }); });
app.post("/api/wa/unlink", async (q, s) => { act(q.user, "Unlinked own WhatsApp"); await dropWA(q.user, false); s.json({ ok: 1 }); });
// ---- attachment (photo / PDF / video sent with every message) ----
app.post("/api/attach", express.raw({ type: () => true, limit: "16mb" }), (q, s) => {
  if (!Buffer.isBuffer(q.body) || !q.body.length) return s.status(400).json({ error: "Empty file" });
  fs.mkdirSync(path.dirname(upl(q.user)), { recursive: true }); fs.writeFileSync(upl(q.user), q.body);
  kvSet(q.user, "wbs_attach", { name: decodeURIComponent(q.headers["x-name"] || "file").slice(0, 100), type: String(q.headers["x-type"] || "application/octet-stream").slice(0, 100), size: q.body.length }); s.json({ ok: 1 });
});
app.delete("/api/attach", (q, s) => { try { fs.unlinkSync(upl(q.user)); } catch (e) {} kvSet(q.user, "wbs_attach", null); s.json({ ok: 1 }); });
// ---- admin only ----
const admin = express.Router();
admin.use((q, s, n) => q.role === "admin" ? n() : s.status(403).json({ error: "Admin only" }));
const rowOf = x => {
  const t = db.stats[x.user] || { sent: 0, failed: 0, days: {}, last: 0 }, S = sess[x.user], d0 = dk(Date.now()), m0 = d0.slice(0, 7); let month = 0;
  for (const k in t.days) if (k.startsWith(m0)) month += t.days[k];
  const linked = isLinked(x.user), conn = !!S && S.wa === "connected", w = kvGet(x.user, "wbs_wa") || {};
  return { gender: genderOf(x), health: health(x.user), cap: capFor(x.user, (kvGet(x.user, K.cfg) || {}).cap), limit: pol(x.user).limit || 0, warmup: !!pol(x.user).warmup, paused: !!pol(x.user).paused, disabled: !!pol(x.user).disabled, name: x.name, user: x.user, role: x.role, number: conn ? S.me : (linked ? w.number || "" : ""), status: conn ? "Connected" : linked ? "Linked (offline)" : "Not linked",
    sent: t.sent, failed: t.failed, total: t.sent + t.failed, today: t.days[d0] || 0, month, last: t.last || 0 };
};
admin.get("/report", (q, s) => {
  const users = db.users.map(rowOf), sum = k => users.reduce((a, r) => a + r[k], 0), days = [];
  for (let i = 6; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); const k = dk(d.getTime()); days.push({ day: d.getTime(), n: db.users.reduce((a, x) => a + (((db.stats[x.user] || {}).days || {})[k] || 0), 0) }); }
  s.json({ users, days, totals: { total: sum("total"), sent: sum("sent"), failed: sum("failed"), today: sum("today"), month: sum("month") } });
});
const cell = (v, text) => { v = String(v ?? ""); if (text && v) v = "\t" + v; else if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
admin.get("/export.csv", (q, s) => {
  const head = ["Name", "Username", "Role", "WhatsApp number", "WhatsApp status", "Messages sent", "Failed", "Total", "Sent today", "Sent this month", "Last message"];
  const lines = [head.map(h => cell(h)).join(",")].concat(db.users.map(rowOf).map(r => [cell(r.name), cell(r.user), cell(r.role), cell(r.number ? "+" + r.number : "", true), cell(r.status), r.sent, r.failed, r.total, r.today, r.month, cell(r.last ? new Date(r.last).toLocaleString("en-GB") : "")].join(",")));
  s.setHeader("Content-Type", "text/csv; charset=utf-8"); s.setHeader("Content-Disposition", `attachment; filename="wabulk-users-${dk(Date.now())}.csv"`);
  s.send("\uFEFF" + lines.join("\r\n"));
});
admin.post("/policy", (q, s) => {
  const b = q.body || {}, t = b.user, p = {}; if (!getUser(t)) return s.status(404).json({ error: "User not found" });
  if ("limit" in b) p.limit = Math.max(0, +b.limit || 0); if ("warmup" in b) p.warmup = !!b.warmup; if ("paused" in b) p.paused = !!b.paused; if ("disabled" in b) p.disabled = !!b.disabled; if ("gender" in b) p.gender = b.gender === "f" ? "f" : "m";
  if (t === q.user && p.disabled) return s.status(400).json({ error: "You cannot disable your own ID" });
  setPol(t, p); act(q.user, "Admin changed " + t + ": " + JSON.stringify(p)); s.json({ ok: 1 });
});
admin.get("/activity", (q, s) => s.json(db.act.slice(-300).reverse()));
const admins = () => db.users.filter(x => x.role === "admin").length;
admin.post("/users", (q, s) => {
  const user = String(q.body?.user || "").trim().toLowerCase(), name = String(q.body?.name || "").trim(), pw = String(q.body?.pw || "");
  if (!name) return s.json({ error: "Enter a name" });
  if (!/^[a-z0-9_.@-]{3,}$/.test(user)) return s.json({ error: "Username must be at least 3 characters (a-z, 0-9, _ . @ -)" });
  if (pw.length < 6) return s.json({ error: "Password must be at least 6 characters" });
  if (getUser(user)) return s.json({ error: "That username is already taken" });
  const salt = crypto.randomUUID(); db.users.push({ user, name, role: q.body.role === "admin" ? "admin" : "user", salt, hash: hash(pw, salt) }); save(); s.json({ ok: 1 });
});
admin.put("/users/:u", (q, s) => {
  const u = getUser(q.params.u), name = String(q.body?.name || "").trim(), role = q.body?.role === "admin" ? "admin" : "user";
  if (!u) return s.json({ error: "User not found" }); if (!name) return s.json({ error: "Enter a name" });
  if (u.role === "admin" && role !== "admin" && admins() < 2) return s.json({ error: "The last admin cannot be changed to User" });
  u.name = name; u.role = role; save(); s.json({ ok: 1 });
});
admin.post("/users/:u/password", (q, s) => {
  const u = getUser(q.params.u), pw = String(q.body?.pw || ""); if (!u) return s.json({ error: "User not found" });
  if (pw.length < 6) return s.json({ error: "Password must be at least 6 characters" });
  u.salt = crypto.randomUUID(); u.hash = hash(pw, u.salt); save(); s.json({ ok: 1 });
});
admin.post("/users/:u/unlink", async (q, s) => { if (!getUser(q.params.u)) return s.json({ error: "User not found" }); act(q.user, "Unlinked WhatsApp of " + q.params.u); await dropWA(q.params.u, false); s.json({ ok: 1 }); });
admin.delete("/users/:u", async (q, s) => {
  const u = getUser(q.params.u); if (!u) return s.json({ error: "User not found" });
  if (u.user === q.user) return s.json({ error: "You cannot delete your own ID" });
  if (u.role === "admin" && admins() < 2) return s.json({ error: "The last admin cannot be deleted" });
  await dropWA(u.user, true); db.users = db.users.filter(x => x.user !== u.user); delete db.data[u.user]; delete db.stats[u.user]; delete ver[u.user]; delete ctxs[u.user]; delete db.pol[u.user]; try { fs.unlinkSync(upl(u.user)); } catch (e) {} save(); s.json({ ok: 1 });
});
app.use("/api/admin", admin);
app.use(express.static(path.join(__dirname, "public")));
app.listen(PORT, "0.0.0.0", () => { console.log("Listening on " + PORT); (async () => { for (const x of db.users) if (isLinked(x.user)) { connect(x.user); await sleep(3000); } })(); });
