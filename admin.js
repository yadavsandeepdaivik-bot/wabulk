const $ = id => document.getElementById(id);
const esc = x => String(x).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const store = { get: k => new Promise(r => chrome.storage.local.get(k, o => r(o[k]))) };
const fmt = t => new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
$("lo").onclick = () => AUTH.logout();
$("gd").onclick = () => { location.href = "app.html"; };
async function users() {
  const list = await AUTH.listUsers(), me = await AUTH.me();
  $("ulist").innerHTML = list.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.user)}</td><td>${u.role}</td><td>${u.wa ? "+" + esc(u.wa) : '<span class="hint">Not linked yet</span>'}</td><td style="white-space:nowrap">${u.wa ? `<button class="ghost" data-act="unlink" data-u="${esc(u.user)}" style="padding:6px 10px;font-size:13px">Unlink WhatsApp</button> ` : ""}<button class="ghost" data-act="edit" data-u="${esc(u.user)}" style="padding:6px 10px;font-size:13px">Edit</button> <button class="ghost" data-act="pw" data-u="${esc(u.user)}" style="padding:6px 10px;font-size:13px">Reset password</button> ${me && me.user === u.user ? "" : `<button class="ghost" data-act="del" data-u="${esc(u.user)}" style="padding:6px 10px;font-size:13px">Delete</button>`}</td></tr>`).join("");
}
$("ulist").onclick = async e => {
  const b = e.target.closest("button"); if (!b) return; if (b.dataset.act == "edit") return startEdit(b.dataset.u); let err = "";
  if (b.dataset.act == "unlink") { if (!confirm("Unlink the WhatsApp number from '" + b.dataset.u + "'? This ID can then connect to any number (and will lock to the next one it sends from).")) return; err = await AUTH.removeWA(b.dataset.u); }
  else if (b.dataset.act == "pw") { const p = prompt("New password for '" + b.dataset.u + "' (at least 6 characters):"); if (!p) return; err = await AUTH.resetPassword(b.dataset.u, p); }
  else if (confirm("Delete the ID '" + b.dataset.u + "'?")) err = await AUTH.deleteUser(b.dataset.u); else return;
  $("ue").textContent = err; $("uok").textContent = err ? "" : "Done."; users();
};
let editing = null;
async function startEdit(user) {
  const u = (await AUTH.listUsers()).find(x => x.user === user); if (!u) return;
  editing = u.user; $("un").value = u.name; $("uu").value = u.user; $("uu").disabled = true; $("ur").value = u.role; $("up").value = "";
  $("uadd").textContent = "Save changes"; $("ucancel").style.display = "inline-block"; $("ue").textContent = "";
  $("uok").textContent = "'" + u.user + "' is being edited. Leave the password blank to keep the current one.";
}
function resetForm() { editing = null; $("un").value = $("uu").value = $("up").value = ""; $("uu").disabled = false; $("ur").value = "user"; $("uadd").textContent = "Create ID"; $("ucancel").style.display = "none"; $("ue").textContent = ""; }
$("ucancel").onclick = () => { resetForm(); $("uok").textContent = ""; };
async function saveEdit() {
  let err = await AUTH.updateUser(editing, $("un").value, $("ur").value);
  if (!err && $("up").value) err = await AUTH.resetPassword(editing, $("up").value);
  if (err) { $("ue").textContent = err; return; }
  const u = editing; resetForm(); $("uok").textContent = "'" + u + "' was updated."; users();
}
$("uadd").onclick = async () => {
  $("ue").textContent = $("uok").textContent = "";
  if (editing) return saveEdit();
  const err = await AUTH.addUser($("un").value, $("uu").value, $("up").value, $("ur").value);
  if (err) { $("ue").textContent = err; return; }
  $("uok").textContent = "ID created: " + $("uu").value.trim().toLowerCase(); $("un").value = $("uu").value = $("up").value = ""; users();
};
users();
$("chg").onclick = async () => {
  $("pe").textContent = $("pok").textContent = "";
  const e = await AUTH.change($("cp").value, $("np").value);
  if (e) $("pe").textContent = e; else { $("pok").textContent = "Password changed."; $("cp").value = $("np").value = ""; }
};
async function load() {
  const [h0, wa] = await Promise.all([store.get("wbs_hist"), store.get("wbs_wa")]);
  const H = h0 || [], ok = H.filter(x => x.ok);
  const d0 = new Date(); d0.setHours(0, 0, 0, 0); const day = d0.getTime(), m0 = new Date(d0.getFullYear(), d0.getMonth(), 1).getTime();
  $("a-total").textContent = H.length; $("a-sent").textContent = ok.length; $("a-fail").textContent = H.length - ok.length;
  $("a-today").textContent = ok.filter(x => x.ts >= day).length; $("a-month").textContent = ok.filter(x => x.ts >= m0).length;
  $("a-rate").textContent = H.length ? Math.round(ok.length / H.length * 100) + "%" : "0%";

  const tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
  const live = tabs.length > 0 && wa && wa.number && Date.now() - wa.ts < 90000;
  $("num").textContent = wa && wa.number ? "+" + wa.number : (wa && wa.last ? "+" + wa.last : "Not detected");
  $("dot").classList.toggle("on", !!live);
  $("conn").textContent = live ? "Connected (WhatsApp Web is open)" : (tabs.length ? "WhatsApp Web is open, but no number was detected. Please log in." : "WhatsApp Web is closed");
  $("seen").textContent = wa && !live && wa.last ? "Last seen: " + fmt(wa.ts) : "";

  const g = {};
  for (const r of H) { const k = r.from || "Unknown"; const o = g[k] || (g[k] = { s: 0, f: 0, t: 0, last: 0 });
    if (r.ok) { o.s++; if (r.ts >= day) o.t++; } else o.f++; o.last = Math.max(o.last, r.ts); }
  const keys = Object.keys(g).sort((a, b) => g[b].last - g[a].last);
  $("bynone").style.display = keys.length ? "none" : "block";
  $("bynum").innerHTML = keys.map(k => `<tr><td>${k == "Unknown" ? k : "+" + k}</td><td class="ok">${g[k].s}</td><td class="bad">${g[k].f}</td><td>${g[k].t}</td><td>${fmt(g[k].last)}</td></tr>`).join("");

  const days = [...Array(7)].map((_, i) => { const d = new Date(d0); d.setDate(d.getDate() - (6 - i)); return d; });
  const cnt = days.map(d => ok.filter(x => x.ts >= d.getTime() && x.ts < d.getTime() + 864e5).length), mx = Math.max(1, ...cnt);
  $("chart").innerHTML = days.map((d, i) => `<div><i style="height:${cnt[i] / mx * 90}px"></i>${cnt[i]}<br>${d.toLocaleDateString(undefined, { weekday: "short" })}</div>`).join("");
}
load(); chrome.storage.onChanged.addListener(load); setInterval(load, 15000);
