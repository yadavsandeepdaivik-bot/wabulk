process.env.TZ = process.env.TZ || "Asia/Kolkata";
const express = require("express"), fs = require("fs"), path = require("path"), vm = require("vm"), crypto = require("crypto"), QR = require("qrcode"), pino = require("pino");
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require("@whiskeysockets/baileys");
const DATA = process.env.DATA_DIR || "./data", AUTH = process.env.AUTH_DIR || path.join(DATA, "auth"), PORT = process.env.PORT || 3000;
const PASS = process.env.ADMIN_PASSWORD || "admin123", SECRET = process.env.SECRET || PASS;
fs.mkdirSync(DATA, { recursive: true });
// ---- storage: same keys the extension used (wbs_*), kept on the server ----
const FILE = path.join(DATA, "store.json"); let store = {}; try { store = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (e) {}
const ver = {}; let wt;
const kvSet = (k, v, persist = 1) => { store[k] = v; ver[k] = (ver[k] || 0) + 1; if (persist) { clearTimeout(wt); wt = setTimeout(() => fs.writeFile(FILE, JSON.stringify(store), () => {}), 1500); } };
const hash = (p, salt) => crypto.createHash("sha256").update(salt + p).digest("hex");
if (!store.wbs_users) { const salt = crypto.randomUUID(); kvSet("wbs_users", [{ user: "admin", name: "Admin", role: "admin", salt, hash: hash(PASS, salt) }]); kvSet("wbs_pwv", 2); }
// ---- WhatsApp ----
let sock, qr = "", me = "", wa = "connecting";
async function connect() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH), { version } = await fetchLatestBaileysVersion();
  sock = makeWASocket({ auth: state, version, logger: pino({ level: "silent" }), browser: ["Bulk Sender", "Chrome", "1.0"] });
  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("connection.update", async u => {
    if (u.qr) { qr = await QR.toDataURL(u.qr); wa = "qr"; }
    if (u.connection === "open") { qr = ""; wa = "connected"; me = sock.user.id.split(":")[0].split("@")[0]; kvSet("wbs_wa", { number: me, last: me, ts: Date.now() }); }
    if (u.connection === "close") { wa = "connecting"; me = "";
      if (u.lastDisconnect?.error?.output?.statusCode === DisconnectReason.loggedOut) fs.rmSync(AUTH, { recursive: true, force: true });
      setTimeout(connect, 2000); }
  });
}
setInterval(() => { if (wa === "connected") kvSet("wbs_wa", { number: me, last: me, ts: Date.now() }, 0); }, 20000);
// ---- sending engine (same logic as the extension's content.js) ----
const K = { st: "wbs_state", hist: "wbs_hist", beat: "wbs_beat", status: "wbs_status", cfg: "wbs_cfg" };
const sleep = ms => new Promise(r => setTimeout(r, ms)), rnd = (a, b) => a + Math.random() * (b - a), status = t => kvSet(K.status, t, 0), beat = () => kvSet(K.beat, Date.now(), 0);
const sentToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return (store[K.hist] || []).filter(x => x.ok && x.ts >= d.getTime()).length; };
const live = s => { const c = store[K.cfg] || {};
  if (c.min) { s.min = Math.max(5, +c.min); s.max = Math.max(s.min + 1, +c.max || 25); } if (c.cap) s.cap = +c.cap;
  if (c.batch !== undefined) s.batchN = +c.batch || 0; if (c.bmin) { s.breakMin = +c.bmin; s.breakMax = Math.max(s.breakMin, +c.bmax || s.breakMin); } return s; };
async function countdown(label, secs) { for (let t = secs; t > 0; t--) { status(`${label} ${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`); beat(); await sleep(1000); if (!(store[K.st] || {}).running) return false; } return true; }
const finish = (s, msg, paused) => { s.running = false; s.paused = !!paused; s.done = !paused; kvSet(K.st, s); status(msg); };
let busy = false;
async function step() {
  if (busy) return; busy = true;
  try {
    let s = store[K.st]; if (!s || !s.running) return;
    beat(); if (wa !== "connected") return status("Waiting for WhatsApp connection (scan the QR code)...");
    const item = s.queue[s.idx]; if (!item) return finish(s, "All done");
    status(`Sending ${s.idx + 1}/${s.queue.length}: ${item.phone}...`);
    let res;
    try { const r = await sock.onWhatsApp(item.phone);
      if (!r?.[0]?.exists) res = { ok: false, info: "not on WhatsApp" }; else { await sock.sendMessage(r[0].jid, { text: item.text }); res = { ok: true, info: "sent" }; }
    } catch (e) { res = { ok: false, info: String(e.message).slice(0, 70) }; }
    s = store[K.st]; if (!s || !s.running) return; s = live(s);
    s.results.push({ phone: item.phone, status: res.ok ? "sent" : "failed", info: res.info });
    const h = store[K.hist] || []; h.push({ ts: Date.now(), from: me, key: item.key || "", camp: s.camp || "", phone: item.phone, text: item.text, ok: res.ok, info: res.info }); kvSet(K.hist, h.slice(-3000));
    s.idx++; kvSet(K.st, s);
    if (s.idx >= s.queue.length) return finish(s, "All done");
    if (sentToday() >= s.cap) return finish(s, "Daily limit reached. Resume tomorrow.", true);
    if (s.batchN && s.idx % s.batchN === 0 && !(await countdown("Batch break, resuming in", Math.round(rnd(s.breakMin, s.breakMax) * 60)))) return;
    await countdown("Next message in", Math.ceil(rnd(s.min, s.max)));
  } finally { busy = false; }
}
setInterval(() => step().catch(e => console.log("step error", e.message)), 1000);
// ---- scheduled campaigns + PTP auto reminders: run the extension's own background.js here ----
const lc = { get: (k, cb) => { const o = {}; if (typeof k === "string") o[k] = store[k]; cb && cb(o); return Promise.resolve(o); }, set: (o, cb) => { for (const k in o) kvSet(k, o[k]); cb && cb(); return Promise.resolve(); } };
const noop = async () => {}, ev = { addListener() {} };
const ctx = { console, setTimeout, Date, Math, crypto, TextEncoder, TextDecoder, URL, chrome: { storage: { local: lc, session: { get: async () => ({}) } }, tabs: { query: async () => [], create: noop, update: noop, reload: noop, sendMessage: noop }, windows: { update: noop }, alarms: { create() {}, onAlarm: ev }, action: { onClicked: ev }, runtime: { onInstalled: ev, onStartup: ev } } };
ctx.importScripts = f => vm.runInContext(fs.readFileSync(path.join(__dirname, "public", f), "utf8"), ctx);
vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, "background.js"), "utf8"), ctx);
setInterval(() => vm.runInContext("tick().catch(e => console.log('tick error', e.message))", ctx), +process.env.TICK_MS || 60000);
// ---- web ----
const sign = s => crypto.createHmac("sha256", SECRET).update(s).digest("hex"), fails = {};
const app = express(); app.set("trust proxy", 1); app.use(express.json({ limit: "20mb" }));
app.get("/health", (q, s) => s.send("ok"));
app.post("/api/login", (q, s) => {
  const ip = q.ip, f = fails[ip] || { n: 0, t: 0 };
  if (f.n >= 8 && Date.now() - f.t < 60000) return s.status(429).json({ error: "Too many attempts. Try again in a minute." });
  const u = (store.wbs_users || []).find(x => x.user === String(q.body?.user || "").trim().toLowerCase());
  if (!u || hash(String(q.body?.pass || ""), u.salt) !== u.hash) { fails[ip] = { n: f.n + 1, t: Date.now() }; return s.status(401).json({ error: "Incorrect username or password" }); }
  delete fails[ip]; const v = u.user + "." + Date.now();
  s.setHeader("Set-Cookie", "t=" + encodeURIComponent(v + "." + sign(v)) + "; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000" + (q.secure ? "; Secure" : ""));
  s.json({ ok: 1, user: u.user, name: u.name, role: u.role });
});
app.post("/api/logout", (q, s) => { s.setHeader("Set-Cookie", "t=; Path=/; Max-Age=0"); s.json({ ok: 1 }); });
app.use("/api", (q, s, n) => {
  const m = /(?:^|;\s*)t=([^;]+)/.exec(q.headers.cookie || "");
  if (m) { const v = decodeURIComponent(m[1]), i = v.lastIndexOf("."), b = v.slice(0, i), u = b.slice(0, b.lastIndexOf("."));
    if (i > 0 && sign(b) === v.slice(i + 1) && (store.wbs_users || []).some(x => x.user === u)) { q.user = u; return n(); } }
  s.status(401).json({ error: "login" });
});
const okKey = k => /^wbs_[a-z0-9_]+$/.test(k);
app.get("/api/kv/:k", (q, s) => okKey(q.params.k) ? s.json({ v: store[q.params.k] }) : s.status(400).json({}));
app.post("/api/kv/:k", (q, s) => { if (!okKey(q.params.k)) return s.status(400).json({}); kvSet(q.params.k, q.body.v); s.json({ ok: 1 }); });
app.get("/api/ver", (q, s) => s.json(ver));
app.get("/api/wa", (q, s) => s.json({ wa, qr, me }));
app.post("/api/wa/unlink", async (q, s) => {
  const u = (store.wbs_users || []).find(x => x.user === q.user); if (!u || u.role !== "admin") return s.status(403).json({ error: "Admin only" });
  try { await sock.logout(); } catch (e) {} s.json({ ok: 1 });
});
app.use(express.static(path.join(__dirname, "public")));
app.listen(PORT, "0.0.0.0", () => { console.log("Listening on " + PORT); connect(); });
