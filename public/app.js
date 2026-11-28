const $ = id => document.getElementById(id);
const esc = x => String(x).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const num = v => /^-?\d+\.\d+$/.test(v) ? String(Math.round(+v)) : v;   // 19413.600000000002 -> 19414
const PH = /\{\{\s*([^{}]+?)\s*\}\}/g;
const store = { get: k => new Promise(r => chrome.storage.local.get(k, o => r(o[k]))), set: (k, v) => new Promise(r => chrome.storage.local.set({ [k]: v }, r)) };
const K = { st: "wbs_state", hist: "wbs_hist", beat: "wbs_beat", status: "wbs_status", cfg: "wbs_cfg", tpl: "wbs_tpls", ptp: "wbs_ptp" };
const WA = "https://web.whatsapp.com/*";
const DEF = { min: 10, max: 25, cap: 100, batch: 20, bmin: 2, bmax: 5, cc: "91", dup: true, spin: true, block: "" };
let cfg = { ...DEF }, headers = [], rows = [], view = "dash", tabn = "bulk";
const fmt = t => new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const norm = v => { let d = String(v || "").replace(/\D/g, ""); if (d.length === 10) d = (cfg.cc || "91") + d; return d; };
const spin = s => cfg.spin ? s.replace(/\{([^{}]*\|[^{}]*)\}/g, (m, a) => { const o = a.split("|"); return o[Math.floor(Math.random() * o.length)]; }) : s;
const render = (body, r) => spin(body.replace(PH, (m, c) => num((r[c] ?? "").trim())));
const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const sentToday = async () => ((await store.get(K.hist)) || []).filter(x => x.ok && x.ts >= dayStart()).length;

// ---------- navigation / theme ----------
function theme(t) { localStorage.setItem("theme", t); document.documentElement.dataset.theme = t; $("th-light").classList.toggle("on", t == "light"); $("th-dark").classList.toggle("on", t == "dark"); }
$("th-light").onclick = () => theme("light"); $("th-dark").onclick = () => theme("dark");
theme(localStorage.getItem("theme") || "light");
function setView(v) {
  if (view === "set" && v !== "set" && settingsDirty) { if (autoOn && !Object.keys(validate(readForm())).length) saveSettings(true); else { if (!confirm("You have unsaved changes in Settings. Leave without saving?")) return; fillCfg(); } }
  view = v; ["dash", "msg", "ptp", "set"].forEach(x => { $("v-" + x).classList.toggle("hide", x != v); $("nv-" + x).classList.toggle("on", x == v); }); refresh(); }
function setTab(t) { tabn = t; setView("msg"); ["send", "bulk", "camp", "hist"].forEach(x => { $("t-" + x).classList.toggle("hide", x != t); $("tb-" + x).classList.toggle("on", x == t); }); refresh(); }
document.querySelectorAll("[data-v]").forEach(e => e.onclick = () => setView(e.dataset.v));
document.querySelectorAll("[data-t]").forEach(e => e.onclick = () => setTab(e.dataset.t));
document.querySelectorAll("[data-go]").forEach(e => e.onclick = () => setTab(e.dataset.go));

$("nvadmin").onclick = () => location.href = "admin.html"; $("nvlogout").onclick = () => AUTH.logout();

// ---------- settings (explicit Save) ----------
const SF = { min: "s-min", max: "s-max", cap: "s-cap", batch: "s-batch", bmin: "s-bmin", bmax: "s-bmax", cc: "s-cc", block: "s-block" };
let settingsDirty = false;
const toast = (t, bad) => { const el = $("toast"); el.textContent = t; el.classList.toggle("bad", !!bad); el.classList.add("on"); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove("on"), 3500); };
function fillForm(o) { for (const k in SF) $(SF[k]).value = o[k]; $("s-dup").checked = o.dup; $("s-spin").checked = o.spin; }
function readForm() {
  const f = {}; for (const k in SF) { const v = $(SF[k]).value.trim(); f[k] = $(SF[k]).type == "number" ? (v === "" ? NaN : +v) : v; }
  f.dup = $("s-dup").checked; f.spin = $("s-spin").checked; return f;
}
function validate(f) {
  const e = {}, int = n => Number.isInteger(n);
  if (!int(f.min) || f.min < 5) e.min = "Minimum delay must be a whole number, at least 5 seconds.";
  if (!int(f.max) || f.max < 6) e.max = "Maximum delay must be a whole number, at least 6 seconds.";
  else if (!e.min && f.max <= f.min) e.max = "Maximum delay must be greater than the minimum.";
  if (!int(f.cap) || f.cap < 1) e.cap = "Daily limit must be a whole number, at least 1.";
  if (!int(f.batch) || f.batch < 0) e.batch = "Enter 0 to turn breaks off, or a whole number.";
  else if (f.batch > 0) {
    if (!int(f.bmin) || f.bmin < 1) e.bmin = "Break minimum must be at least 1 minute.";
    if (!int(f.bmax) || f.bmax < 1) e.bmax = "Break maximum must be at least 1 minute.";
    else if (!e.bmin && f.bmax < f.bmin) e.bmax = "Break maximum must not be less than the minimum.";
  }
  if (!/^\d{1,4}$/.test(f.cc)) e.cc = "Country code must be digits only, for example 91.";
  return e;
}
const showErrors = e => { for (const k in SF) $("e-" + k).textContent = e[k] || ""; };
const isDirty = () => { const f = readForm(); return Object.keys(SF).some(k => String(f[k]) !== String(cfg[k]).trim()) || f.dup !== cfg.dup || f.spin !== cfg.spin; };
let autoOn = true, autoT;
function onForm() {
  const err = validate(readForm()), bad = Object.keys(err).length; showErrors(err); settingsDirty = isDirty();
  $("s-save").style.display = $("s-discard").style.display = autoOn ? "none" : "";
  $("s-save").disabled = $("s-discard").disabled = !settingsDirty;
  if (autoOn) {
    $("s-state").textContent = !settingsDirty ? "All changes saved" : bad ? "Not saved: fix the highlighted fields" : "Saving...";
    $("s-state").className = "hint" + (settingsDirty && bad ? " warnt" : "");
    clearTimeout(autoT); if (settingsDirty && !bad) autoT = setTimeout(() => saveSettings(true), 600);
  } else { clearTimeout(autoT); $("s-state").textContent = settingsDirty ? "Unsaved changes" : "All changes saved"; $("s-state").className = "hint" + (settingsDirty ? " warnt" : ""); }
}
function fillCfg() { fillForm(cfg); onForm(); }
Object.values(SF).concat(["s-dup", "s-spin"]).forEach(id => $(id).oninput = $(id).onchange = onForm);
async function saveSettings(silent) {
  const f = readForm(), e = validate(f); showErrors(e);
  if (Object.keys(e).length) { if (!silent) toast("Please fix the highlighted fields first.", true); return; }
  cfg = { ...cfg, ...f }; await store.set(K.cfg, cfg);
  if (silent) onForm(); else fillCfg();   // auto-save mein form dobara nahi bharte (typing/cursor na toote)
  update(); toast(silent ? "Settings auto-saved" : "Settings saved. They also apply to a campaign that is running.");
}
$("s-save").onclick = () => saveSettings(false);
store.get("wbs_autosave").then(v => { autoOn = v !== false; $("s-auto").checked = autoOn; onForm(); });
$("s-auto").onchange = async () => { autoOn = $("s-auto").checked; await store.set("wbs_autosave", autoOn); onForm(); if (autoOn && settingsDirty) saveSettings(true); };
$("s-discard").onclick = fillCfg;
$("s-reset").onclick = () => { if (!confirm("Load the default settings into the form? (With Auto-save on, they are saved right away.)")) return; fillForm(DEF); onForm(); };

// ---------- csv / numbers ----------
$("drop").onclick = () => $("file").click();
$("drop").ondragover = e => { e.preventDefault(); $("drop").classList.add("on"); };
$("drop").ondragleave = () => $("drop").classList.remove("on");
$("drop").ondrop = e => { e.preventDefault(); $("drop").classList.remove("on"); loadFile(e.dataTransfer.files[0]); };
$("file").onchange = e => loadFile(e.target.files[0]);
$("sample").onclick = () => dl("sample.csv", "name,phone,order_id\nRavi,9876543210,1001\nAnita,9123456780,1002\n");
$("pastetog").onclick = () => $("pastebox").classList.toggle("hide");
$("pasteok").onclick = () => { const lines = $("paste").value.split("\n").map(l => l.trim()).filter(Boolean);
  if (!lines.length) return; setData(["name", "phone"], lines.map(l => { const p = l.split(","); return p.length > 1 ? { name: p[0].trim(), phone: p[1] } : { name: "", phone: p[0] }; }), "Pasted numbers"); };
async function loadFile(f) { if (!f) return;
  try { const t = await WL.readTable(f); setData(t.headers, t.rows, f.name); } catch (e) { alert(e.message); } }
function setData(h, r, name) {
  headers = h; rows = r;
  $("dtxt").textContent = name; $("dsub").textContent = rows.length + " recipients, " + headers.length + " columns";
  $("pcol").innerHTML = headers.map(x => `<option>${esc(x)}</option>`).join("");
  const g = headers.find(x => /phone|mobile|number|whatsapp/i.test(x)); if (g) $("pcol").value = g;
  $("chips").innerHTML = headers.map(x => `<span class="chip">+ ${esc(x)}</span>`).join("");
  document.querySelectorAll(".chip").forEach((c, i) => c.onclick = () => { const t = $("body"), p = t.selectionStart;
    t.value = t.value.slice(0, p) + "{{ " + headers[i] + " }}" + t.value.slice(t.selectionEnd); t.focus(); update(); });
  ["s2", "s3", "s4"].forEach(i => $(i).classList.remove("off")); update();
}
function dl(name, text) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" })); a.download = name; a.click(); }

// ---------- templates ----------
async function loadTpls() { const t = (await store.get(K.tpl)) || {}; $("tplsel").innerHTML = '<option value="">-- choose --</option>' + Object.keys(t).map(k => `<option>${esc(k)}</option>`).join(""); return t; }
$("tplsel").onchange = async () => { const t = await loadTpls(); if (t[$("tplsel").value] != null) { $("body").value = t[$("tplsel").value]; update(); } };
$("tplsave").onclick = async () => { const n = prompt("Template name?"); if (!n || !$("body").value.trim()) return; const t = await loadTpls(); t[n] = $("body").value; await store.set(K.tpl, t); await loadTpls(); $("tplsel").value = n; };
$("tpldel").onclick = async () => { const n = $("tplsel").value; if (!n) return; const t = await loadTpls(); delete t[n]; await store.set(K.tpl, t); loadTpls(); };

// ---------- queue / review ----------
async function buildQueue() {
  const col = $("pcol").value, body = $("body").value;
  const block = new Set(cfg.block.split(/[\s,;]+/).map(norm).filter(x => x.length >= 8));
  const sent = new Set(((await store.get(K.hist)) || []).filter(h => h.ok).map(h => h.phone));
  const seen = new Set(), q = []; let invalid = 0, dup = 0, blocked = 0;
  for (const r of rows) { const p = norm(r[col]);
    if (p.length < 8) { invalid++; continue; } if (block.has(p)) { blocked++; continue; }
    if (seen.has(p) || (cfg.dup && sent.has(p))) { dup++; continue; }
    seen.add(p); q.push({ phone: p, text: render(body, r) }); }
  return { q, invalid, dup, blocked };
}
let cur = null;
async function update() {
  const body = $("body").value; $("cc2").textContent = body.length + " characters";
  const bad = [...new Set([...body.matchAll(PH)].map(m => m[1]).filter(c => !headers.includes(c)))];
  $("err").textContent = bad.length ? "Column not found: " + bad.join(", ") : "";
  $("prev").classList.toggle("hide", !(body && rows.length));
  $("prev").textContent = "Preview (first recipient):\n" + (rows[0] ? render(body, rows[0]) : "");
  cur = rows.length ? await buildQueue() : { q: [], invalid: 0, dup: 0, blocked: 0 };
  const sk = [cur.invalid && cur.invalid + " invalid", cur.dup && cur.dup + " duplicate/already sent", cur.blocked && cur.blocked + " blocked"].filter(Boolean).join(", ");
  $("rev").innerHTML = "Sending <b>" + cur.q.length + " messages</b> from <b>WhatsApp Web</b>." + (sk ? "<br><small>Skipped: " + sk + "</small>" : "");
  $("go").textContent = "Send " + cur.q.length + " messages"; $("go").disabled = $("gosave").disabled = !(cur.q.length && body.trim() && !bad.length);
  $("sgo").disabled = !($("sphone").value.trim() && $("smsg").value.trim());
}
["body", "pcol"].forEach(id => $(id).oninput = update); $("sphone").oninput = $("smsg").oninput = update;

// ---------- launch / control ----------
async function launch(q, name) {
  const st = await store.get(K.st);
  if (st && st.running) return alert("Another campaign is already running. Stop it first.");
  if ((await sentToday()) >= cfg.cap) return alert("You have reached today's limit (" + cfg.cap + "). You can change it in Settings.");
  if (!confirm("Send " + q.length + " messages? Keep the WhatsApp Web tab open and visible.")) return;
  await WL.startRun(q, { name }, cfg);
}
$("go").onclick = () => launch(cur.q, $("cname").value.trim() || "Campaign " + new Date().toLocaleDateString());
$("sgo").onclick = () => { const p = norm($("sphone").value); if (p.length < 8) return alert("That phone number looks invalid");
  launch([{ phone: p, text: spin($("smsg").value) }]); };
$("stop").onclick = async () => { const s = await store.get(K.st); s.running = false; s.paused = true; await store.set(K.st, s); };
$("resume").onclick = async () => { const s = await store.get(K.st); s.running = true; s.paused = false; s.navigated = null; await store.set(K.st, s); await store.set(K.beat, Date.now()); await WL.openWA(); };
$("dismiss").onclick = () => store.set(K.st, { running: false, queue: [], idx: 0, results: [] });
$("openwa").onclick = () => WL.openWA();

// ---------- run card ----------
function renderRun(s, status) {
  s = s || { queue: [], results: [] }; const on = s.queue.length > 0; $("s5").classList.toggle("hide", !(on && view == "msg"));
  if (!on) return;
  const ok = s.results.filter(r => r.status == "sent").length;
  $("stat").textContent = `Done ${s.results.length}/${s.queue.length}  |  Sent ${ok}  |  Failed ${s.results.length - ok}`;
  $("b").style.width = (s.results.length / s.queue.length * 100) + "%"; $("status").textContent = status || "";
  $("log").textContent = s.results.map(r => `${r.status == "sent" ? "OK  " : "FAIL"} ${r.phone}  ${r.info}`).join("\n"); $("log").scrollTop = 1e9;
  $("stop").classList.toggle("hide", !s.running); $("resume").classList.toggle("hide", s.running || s.idx >= s.queue.length); $("dismiss").classList.toggle("hide", s.running);
}

// ---------- history ----------
async function hist() {
  const h = ((await store.get(K.hist)) || []).slice().reverse(), f = $("hf").value, q = $("hq").value.toLowerCase();
  const list = h.filter(x => (f == "all" || (f == "sent") == x.ok) && (!q || (x.phone + " " + x.text).toLowerCase().includes(q)));
  $("hempty").classList.toggle("hide", h.length > 0);
  $("hbody").innerHTML = list.slice(0, 300).map(r => `<tr><td>${fmt(r.ts)}</td><td>${r.phone}</td><td>${esc(r.text).slice(0, 90)}</td><td class="${r.ok ? "ok" : "bad"}">${r.ok ? "Sent" : esc(r.info)}</td></tr>`).join("");
}
$("hf").onchange = $("hq").oninput = hist;
$("hexp").onclick = async () => dl("history.csv", "time,phone,status,info,message\n" + ((await store.get(K.hist)) || []).map(r =>
  [new Date(r.ts).toISOString(), r.phone, r.ok ? "sent" : "failed", '"' + r.info.replace(/"/g, '""') + '"', '"' + r.text.replace(/"/g, '""') + '"'].join(",")).join("\n"));
$("hclr").onclick = async () => { if (confirm("Delete the entire history?")) { await store.set(K.hist, []); hist(); } };
$("hretry").onclick = async () => { const h = (await store.get(K.hist)) || [], ok = new Set(h.filter(x => x.ok).map(x => x.phone)), m = new Map();
  h.filter(x => !x.ok && !ok.has(x.phone)).forEach(x => m.set(x.phone, x.text)); if (!m.size) return alert("There are no failed numbers to retry");
  launch([...m].map(([phone, text]) => ({ phone, text })), "Retry failed"); };

// ---------- dashboard ----------
async function dash() {
  const [h0, s0, status] = await Promise.all([store.get(K.hist), store.get(K.st), store.get(K.status)]);
  const H = h0 || [], S = s0 || { queue: [], results: [], idx: 0 }, ok = H.filter(x => x.ok);
  const today = ok.filter(x => x.ts >= dayStart()).length, d = new Date(), m0 = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  $("d-today").innerHTML = today + " <span>/ " + cfg.cap + "</span>"; $("d-tbar").style.width = Math.min(100, today / cfg.cap * 100) + "%"; $("d-trem").textContent = Math.max(0, cfg.cap - today) + " remaining";
  $("d-sent").textContent = ok.length; $("d-fail").textContent = H.length - ok.length; $("d-month").textContent = ok.filter(x => x.ts >= m0).length;
  const left = Math.max(0, S.queue.length - S.idx); $("d-queue").textContent = left; $("d-qc").textContent = S.running ? "campaign running" : (left ? "paused" : "empty");
  const tabs = await chrome.tabs.query({ url: WA }); $("d-wa").textContent = tabs.length ? "Open" : "Closed"; const wa = await store.get("wbs_wa"); $("d-wac").textContent = tabs.length ? (wa && wa.number ? "+" + wa.number : "tab is open") : "Click Open WhatsApp Web";
  $("d-camp").innerHTML = S.queue.length ? `<div class="item"><div><b>${S.results.length}/${S.queue.length} done</b><small>${esc(status || "")}</small></div><div>${S.running ? '<button class="red" id="dstop" style="padding:6px 12px">Stop</button>' : (left ? '<button id="dres" style="padding:6px 12px">Resume</button>' : "")}</div></div>` : '<div class="hint">No campaign yet.</div>';
  if ($("dstop")) $("dstop").onclick = () => $("stop").onclick(); if ($("dres")) $("dres").onclick = () => $("resume").onclick();
  $("d-recent").innerHTML = H.length ? H.slice(-5).reverse().map(r => `<div class="item"><div><b>${r.phone}</b><small>${esc(r.text)}</small></div><div style="text-align:right"><span class="${r.ok ? "ok" : "bad"}">${r.ok ? "Sent" : "Failed"}</span><small>${fmt(r.ts)}</small></div></div>`).join("") : '<div class="hint">No messages sent yet.</div>';
  const steps = [["Open WhatsApp Web and log in", tabs.length > 0], ["Create a campaign from a CSV or numbers", H.length > 0 || S.queue.length > 0], ["Send your first message", ok.length > 0]];
  const done = steps.filter(x => x[1]).length, nx = steps.find(x => !x[1]);
  $("stxt").textContent = "Setup: " + done + " of 3"; $("sbar").style.width = done * 33.4 + "%";
  $("snext").textContent = nx ? "Next: " + nx[0] : "All set \u2713"; $("snext").onclick = () => nx && (done == 0 ? WL.openWA() : setTab("bulk"));
}

async function refresh() {
  const [s, status] = await Promise.all([store.get(K.st), store.get(K.status)]);
  renderRun(s, status); if (view == "dash") dash(); if (view == "msg" && tabn == "hist") hist();
  if (typeof extraRefresh === "function") extraRefresh();
}
chrome.storage.onChanged.addListener(() => refresh());
(async () => { cfg = { ...DEF, ...((await store.get(K.cfg)) || {}) }; fillCfg(); await loadTpls(); if (typeof extraInit === "function") await extraInit(); setView("dash"); update(); })();
