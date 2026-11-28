const $ = id => document.getElementById(id);
const esc = x => String(x).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = t => t ? new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "-";
$("lo").onclick = () => AUTH.logout();
$("gd").onclick = () => { location.href = "app.html"; };
$("exp").onclick = () => { location.href = "/api/admin/export.csv"; };
const btn = (act, u, t) => `<button class="ghost" data-act="${act}" data-u="${esc(u)}" style="padding:6px 10px;font-size:13px">${t}</button> `;
let meUser = "";
const HC = { safe: "#1a7f4b", caution: "#b7791f", risky: "#b3261e", new: "#6b7a74" };
const post = (url, b) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
async function load() {
  if ($("ulist").contains(document.activeElement) && document.activeElement.tagName === "INPUT") return;
  const r = await fetch("/api/admin/report"); if (!r.ok) return; const d = await r.json(), T = d.totals;
  $("a-total").textContent = T.total; $("a-sent").textContent = T.sent; $("a-fail").textContent = T.failed; $("a-today").textContent = T.today; $("a-month").textContent = T.month;
  $("a-rate").textContent = T.total ? Math.round(T.sent / T.total * 100) + "%" : "0%";
  $("ulist").innerHTML = d.users.map(u => {
    const on = u.status === "Connected", st = on ? '<span class="ok">&#9679; Connected</span>' : u.status === "Linked (offline)" ? '<span class="bad">&#9675; Offline</span>' : '<span class="hint">Not linked</span>';
    return `<tr><td>${esc(u.name)}<br><small>${esc(u.user)} &middot; ${u.role}</small>${u.disabled ? ' <b class="bad">DISABLED</b>' : u.paused ? ' <b class="bad">PAUSED</b>' : ""}</td><td>${u.number ? "+" + esc(u.number) : "-"}<br>${st}</td><td style="color:${HC[u.health.level]};font-weight:700">${esc(u.health.label)}${u.health.n >= 10 ? "<br><small>" + u.health.pct + "% failed</small>" : ""}</td><td class="ok">${u.sent}</td><td class="bad">${u.failed}</td><td>${u.today}/${u.cap}</td><td>${u.month}</td><td>${fmt(u.last)}</td>
<td style="white-space:nowrap"><input data-lim="${esc(u.user)}" type="number" min="0" value="${u.limit || ""}" placeholder="per day" style="width:80px"><br><label><input type="checkbox" data-wu="${esc(u.user)}" ${u.warmup ? "checked" : ""}> Warm-up</label><br><select data-gn="${esc(u.user)}" style="margin-top:4px"><option value="m" ${u.gender == "m" ? "selected" : ""}>Boy avatar</option><option value="f" ${u.gender == "f" ? "selected" : ""}>Girl avatar</option></select></td>
<td style="white-space:nowrap">${btn("pause", u.user, u.paused ? "Resume" : "Pause")}${btn("dis", u.user, u.disabled ? "Enable" : "Disable")}${u.number || u.status !== "Not linked" ? btn("unlink", u.user, "Unlink WhatsApp") : ""}${btn("edit", u.user, "Edit")}${btn("pw", u.user, "Reset password")}${u.user === meUser ? "" : btn("del", u.user, "Delete")}</td></tr>`; }).join("");
  const mx = Math.max(1, ...d.days.map(x => x.n));
  $("chart").innerHTML = d.days.map(x => `<div><i style="height:${x.n / mx * 90}px"></i>${x.n}<br>${new Date(x.day).toLocaleDateString(undefined, { weekday: "short" })}</div>`).join("");
  window.__users = d.users;
}
$("ulist").onclick = async e => {
  const b = e.target.closest("button"); if (!b) return; if (b.dataset.act == "edit") return startEdit(b.dataset.u); let err = "";
  if (b.dataset.act == "pause" || b.dataset.act == "dis") { const u = (window.__users || []).find(x => x.user === b.dataset.u) || {}, k = b.dataset.act == "pause" ? "paused" : "disabled", v = !u[k];
    if (k == "disabled" && v && !confirm("Disable '" + b.dataset.u + "'? They will be logged out and cannot log in.")) return;
    const r = await post("/api/admin/policy", { user: b.dataset.u, [k]: v }); if (!r.ok) alert((await r.json()).error); load(); actLoad(); return; }
  if (b.dataset.act == "unlink") { if (!confirm("Unlink the WhatsApp number from '" + b.dataset.u + "'? The user will have to scan a new QR code.")) return; err = await AUTH.removeWA(b.dataset.u); }
  else if (b.dataset.act == "pw") { const p = prompt("New password for '" + b.dataset.u + "' (at least 6 characters):"); if (!p) return; err = await AUTH.resetPassword(b.dataset.u, p); }
  else if (confirm("Delete the ID '" + b.dataset.u + "'? ALL of this user's data will be removed.")) err = await AUTH.deleteUser(b.dataset.u); else return;
  $("ue").textContent = err; $("uok").textContent = err ? "" : "Done."; load();
};
let editing = null;
function startEdit(user) {
  const u = (window.__users || []).find(x => x.user === user); if (!u) return;
  editing = u.user; $("un").value = u.name; $("uu").value = u.user; $("uu").disabled = true; $("ur").value = u.role; $("up").value = "";
  $("uadd").textContent = "Save changes"; $("ucancel").style.display = "inline-block"; $("ue").textContent = "";
  $("uok").textContent = "'" + u.user + "' is being edited. Leave the password blank to keep the current one."; $("un").scrollIntoView({ behavior: "smooth", block: "center" });
}
function resetForm() { editing = null; $("un").value = $("uu").value = $("up").value = ""; $("uu").disabled = false; $("ur").value = "user"; $("uadd").textContent = "Create ID"; $("ucancel").style.display = "none"; $("ue").textContent = ""; }
$("ucancel").onclick = () => { resetForm(); $("uok").textContent = ""; };
async function saveEdit() {
  let err = await AUTH.updateUser(editing, $("un").value, $("ur").value);
  if (!err && $("up").value) err = await AUTH.resetPassword(editing, $("up").value);
  if (err) { $("ue").textContent = err; return; }
  const u = editing; resetForm(); $("uok").textContent = "'" + u + "' was updated."; load();
}
$("uadd").onclick = async () => {
  $("ue").textContent = $("uok").textContent = "";
  if (editing) return saveEdit();
  const err = await AUTH.addUser($("un").value, $("uu").value, $("up").value, $("ur").value);
  if (err) { $("ue").textContent = err; return; }
  $("uok").textContent = "ID created: " + $("uu").value.trim().toLowerCase(); $("un").value = $("uu").value = $("up").value = ""; load();
};
$("chg").onclick = async () => {
  $("pe").textContent = $("pok").textContent = "";
  const e = await AUTH.change($("cp").value, $("np").value);
  if (e) $("pe").textContent = e; else { $("pok").textContent = "Password changed."; $("cp").value = $("np").value = ""; }
};
AUTH.me().then(m => { meUser = m ? m.user : ""; load(); }); setInterval(load, 10000);

$("ulist").onchange = async e => { const t = e.target; if (t.dataset.lim) await post("/api/admin/policy", { user: t.dataset.lim, limit: t.value }); else if (t.dataset.wu) await post("/api/admin/policy", { user: t.dataset.wu, warmup: t.checked }); else if (t.dataset.gn) await post("/api/admin/policy", { user: t.dataset.gn, gender: t.value }); load(); actLoad(); };
async function actLoad() { const r = await fetch("/api/admin/activity"); if (!r.ok) return;
  $("actb").innerHTML = (await r.json()).slice(0, 100).map(x => `<tr><td>${new Date(x.ts).toLocaleString()}</td><td>${esc(x.user)}</td><td>${esc(x.evt)}${x.ip ? ' <small class="hint">' + esc(x.ip) + "</small>" : ""}</td></tr>`).join(""); }
actLoad(); setInterval(actLoad, 20000);
