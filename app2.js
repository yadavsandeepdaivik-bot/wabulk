// Campaigns + PTP reminders + user greeting (loaded after app.js)
const guardStart = async () => {
  const st = await store.get(K.st);
  if (st && st.running) { alert("Another campaign is already running. Stop it first."); return false; }
  if ((await WL.sentToday()) >= cfg.cap) { alert("You have reached today's limit (" + cfg.cap + ")."); return false; }
  return true;
};

// ---------- campaigns ----------
$("gosave").onclick = async () => {
  const name = $("cname").value.trim() || "Campaign " + new Date().toLocaleDateString(), at = $("cat").value ? new Date($("cat").value).getTime() : 0;
  if (at && at < Date.now()) return alert("Pick a schedule time in the future");
  const cs = await WL.getCamps(); cs.push({ id: "c" + Date.now(), name, created: Date.now(), queue: cur.q, status: at ? "scheduled" : "draft", at });
  await WL.putCamps(cs); $("cname").value = $("cat").value = ""; setTab("camp");
};
async function renderCamps() {
  const [cs, H, S] = await Promise.all([WL.getCamps(), store.get(K.hist), store.get(K.st)]), hist = H || [];
  $("cempty").classList.toggle("hide", cs.length > 0);
  $("cbody").innerHTML = cs.slice().reverse().map(c => {
    const h = hist.filter(x => x.camp === c.id), ok = h.filter(x => x.ok).length;
    const acts = [(c.status == "draft" || c.status == "scheduled") && `<button class="ghost" data-act="run" data-id="${c.id}">Run now</button>`,
      (c.status == "draft" || c.status == "scheduled") && `<button class="ghost" data-act="edit" data-id="${c.id}">Edit</button>`,
      (c.status == "paused" && S && S.camp == c.id) && `<button data-act="resume" data-id="${c.id}">Resume</button>`,
      `<button class="ghost" data-act="dup" data-id="${c.id}">Copy</button>`, `<button class="ghost" data-act="del" data-id="${c.id}">Delete</button>`].filter(Boolean).join(" ");
    return `<tr><td><b>${esc(c.name)}</b><br><small>${fmt(c.created)}</small></td><td>${c.queue.length}</td><td class="ok">${ok}</td><td class="bad">${h.length - ok}</td><td>${c.status}${c.status == "scheduled" && c.at ? "<br><small>" + fmt(c.at) + "</small>" : ""}</td><td style="white-space:nowrap">${acts}</td></tr>`;
  }).join("");
}
$("cbody").onclick = async e => {
  const b = e.target.closest("button"); if (!b) return;
  const cs = await WL.getCamps(), c = cs.find(x => x.id == b.dataset.id); if (!c) return;
  if (b.dataset.act == "run") {
    if (!(await guardStart())) return;
    const q = await WL.filterQueue(c.queue, cfg); if (!q.length) return alert("All of these numbers have already been messaged (duplicate skip is on).");
    if (confirm("Send " + q.length + " messages? Keep the WhatsApp Web tab open and visible.")) await WL.startRun(q, { camp: c.id }, cfg);
  } else if (b.dataset.act == "edit") {
    const nm = prompt("Campaign name:", c.name); if (nm === null) return;
    const loc = c.at ? new Date(c.at - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16).replace("T", " ") : "";
    const t = prompt("When should it run? Format: YYYY-MM-DD HH:MM (leave blank for no schedule, then use Run now)", loc); if (t === null) return;
    let at = 0; if (t.trim()) { at = new Date(t.trim().replace(" ", "T")).getTime(); if (!at || at < Date.now()) return alert("That time is invalid or already in the past. Use this format: 2026-11-30 10:30"); }
    c.name = nm.trim() || c.name; c.at = at; c.status = at ? "scheduled" : "draft"; await WL.putCamps(cs);
  } else if (b.dataset.act == "resume") $("resume").onclick();
  else if (b.dataset.act == "dup") { cs.push({ ...c, id: "c" + Date.now(), name: c.name + " (copy)", created: Date.now(), status: "draft", at: 0 }); await WL.putCamps(cs); }
  else if (b.dataset.act == "del") {
    const S = await store.get(K.st); if (S && S.running && S.camp == c.id) return alert("Stop the running campaign first.");
    if (confirm("Delete '" + c.name + "'?")) await WL.putCamps(cs.filter(x => x.id != c.id));
  }
  renderCamps();
};

// ---------- PTP reminders ----------
const PD = { rows: [], headers: [], file: "", phoneCol: "", dateCol: "", days: 1, mode: "manual", time: "10:00", auto: false, lastRun: "",
  body: "Hello {{ name }}, your payment is due on {{ ptp_date }}. Please make the payment on time. Thank you." };
const OLD_PTP_BODY = "Hello {{ name }}, aapka payment {{ ptp_date }} ko due hai. Kripya time par payment kar dein. Dhanyavaad.";
let ptp = { ...PD };
const savePtp = () => store.set(K.ptp, ptp);
$("pdrop").onclick = () => $("pfile").click();
$("pdrop").ondragover = e => { e.preventDefault(); $("pdrop").classList.add("on"); };
$("pdrop").ondragleave = () => $("pdrop").classList.remove("on");
$("pdrop").ondrop = e => { e.preventDefault(); $("pdrop").classList.remove("on"); loadPtpFile(e.dataTransfer.files[0]); };
$("pfile").onchange = e => loadPtpFile(e.target.files[0]);
async function loadPtpFile(f) {
  if (!f) return;
  try { const t = await WL.readTable(f); ptp.rows = t.rows; ptp.headers = t.headers; ptp.file = f.name;
    ptp.phoneCol = t.headers.find(h => /phone|mobile|number|whatsapp|contact/i.test(h)) || t.headers[0];
    ptp.dateCol = t.headers.find(h => /ptp|promise|due|date/i.test(h)) || t.headers[Math.min(1, t.headers.length - 1)];
    await savePtp(); renderPtp();
  } catch (e) { alert(e.message); }
}
["p-phone", "p-date", "p-days", "p-mode", "p-time", "p-body"].forEach(id => $(id).oninput = async () => {
  ptp.phoneCol = $("p-phone").value; ptp.dateCol = $("p-date").value; ptp.days = Math.max(0, +$("p-days").value || 0);
  ptp.mode = $("p-mode").value; ptp.auto = ptp.mode == "auto"; ptp.time = $("p-time").value || "10:00"; ptp.body = $("p-body").value;
  await savePtp(); renderPtp(true);
});
async function renderPtp(keepForm) {
  const has = ptp.rows.length > 0;
  $("pmap").classList.toggle("hide", !has); ["ps2", "ps3"].forEach(i => $(i).classList.toggle("off", !has));
  if (has) { $("pdtxt").textContent = ptp.file; $("pdsub").textContent = ptp.rows.length + " rows connected"; }
  if (!keepForm) {
    const opts = ptp.headers.map(h => `<option>${esc(h)}</option>`).join(""); $("p-phone").innerHTML = $("p-date").innerHTML = opts;
    $("p-phone").value = ptp.phoneCol; $("p-date").value = ptp.dateCol; $("p-days").value = ptp.days; $("p-mode").value = ptp.mode; $("p-time").value = ptp.time; $("p-body").value = ptp.body;
    $("pchips").innerHTML = ["ptp_date", ...ptp.headers].map(h => `<span class="chip">+ ${esc(h)}</span>`).join("");
    document.querySelectorAll("#pchips .chip").forEach((c, i) => c.onclick = () => { const t = $("p-body"), p = t.selectionStart, n = ["ptp_date", ...ptp.headers][i];
      t.value = t.value.slice(0, p) + "{{ " + n + " }}" + t.value.slice(t.selectionEnd); t.focus(); t.oninput(); });
  }
  $("p-timewrap").classList.toggle("hide", ptp.mode != "auto");
  if (!has) return;
  const hist = (await store.get(K.hist)) || [], done = new Set(hist.filter(x => x.ok && x.key).map(x => x.key));
  const { target, items } = WL.ptpItems({ ...ptp, cc: cfg.cc }, done, new Date(), WL.blockSet(cfg.block, cfg.cc));
  const pend = items.filter(x => !x.done);
  $("p-sub").textContent = "Customers with PTP date " + target + " (" + ptp.days + " day(s) from today)";
  $("pbody").innerHTML = items.slice(0, 200).map(x => `<tr><td>${esc(x.name)}</td><td>${x.phone}</td><td>${x.ptpDate}</td><td class="${x.done ? "ok" : ""}">${x.done ? "Reminder sent" : "Pending"}</td></tr>`).join("");
  $("pnone").textContent = items.length ? "" : "No rows match this date. Is the date column correct? (dd-mm-yyyy or yyyy-mm-dd)";
  $("pprev").classList.toggle("hide", !items.length); $("pprev").textContent = "Preview:\n" + (items[0] ? items[0].text : "");
  $("psend").textContent = "Send " + pend.length + " pending reminders now"; $("psend").disabled = !pend.length;
  $("p-auto").innerHTML = ptp.auto ? `<b>Auto is ON:</b> every day at ${esc(ptp.time)}, reminders go out ${ptp.days} day(s) before the PTP date.<br><small>Chrome must be open and WhatsApp Web logged in. ${ptp.lastRun ? "Last auto run: " + ptp.lastRun : ""}</small>` : "<b>Manual mode:</b> click the button below to send.";
  const up = []; for (let d = 0; d <= 7; d++) { const dt = new Date(); dt.setDate(dt.getDate() + d); const k = WL.dayKey(dt);
    const n = ptp.rows.filter(r => { const x = WL.parseDate(r[ptp.dateCol]); return x && WL.dayKey(x) == k; }).length; if (n) up.push(WL.fmtDate(dt) + ": " + n); }
  $("p-up").textContent = up.length ? "PTP dates in the next 7 days: " + up.join("  |  ") : "";
  ptp._pend = pend.map(({ key, phone, text }) => ({ key, phone, text })); ptp._target = target;
}
$("psend").onclick = async () => {
  if (!ptp._pend || !ptp._pend.length || !(await guardStart())) return;
  if (confirm("Send " + ptp._pend.length + " PTP reminders? Keep the WhatsApp Web tab open and visible.")) await WL.startRun(ptp._pend, { name: "PTP reminder " + ptp._target }, cfg);
};

// ---------- hooks ----------
function extraRefresh() { WL.syncCamp(); if (view == "ptp") renderPtp(true); if (view == "msg" && tabn == "camp") renderCamps(); }
async function extraInit() {
  ptp = { ...PD, ...((await store.get(K.ptp)) || {}) };
  if (ptp.body === OLD_PTP_BODY) { ptp.body = PD.body; savePtp(); }
  renderPtp();
  const me = await AUTH.me(); if (!me) return;
  $("welcome").textContent = "Welcome back, " + me.name; $("who").textContent = me.name + " \u00B7 " + (me.role == "admin" ? "Admin" : "User");
  if (me.role != "admin") $("nvadmin").classList.add("hide");
}
$("nvadmin").onclick = () => location.href = "admin.html";
