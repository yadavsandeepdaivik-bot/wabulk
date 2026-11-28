// Login + users. All checks now happen on the SERVER (no password hashes in the browser).
// API: login/isIn/ensure/me/logout/change/listUsers/addUser/updateUser/resetPassword/deleteUser/removeWA
const AUTH = (() => {
  const j = async (m, p, b) => {
    const r = await fetch("/api/" + p, { method: m, headers: b ? { "Content-Type": "application/json" } : {}, body: b ? JSON.stringify(b) : undefined });
    return { ok: r.ok, status: r.status, d: await r.json().catch(() => ({})) };
  };
  const err = r => (r.d && r.d.error) || (r.ok ? "" : "Something went wrong");
  const ensure = async () => {};
  const me = async () => { const r = await j("GET", "me"); return r.ok ? r.d : null; };
  const isIn = async () => !!(await me());
  async function login(name, p) {
    const r = await j("POST", "login", { user: String(name).trim().toLowerCase(), pass: p });
    return r.ok ? { ok: true } : { ok: false, msg: err(r) || "Incorrect username or password" };
  }
  async function listUsers() { const r = await j("GET", "admin/report"); return r.ok ? r.d.users.map(u => ({ ...u, wa: u.number })) : []; }
  async function change(cur, np) { return err(await j("POST", "password", { cur, np })); }
  async function addUser(name, user, pw, role) { return err(await j("POST", "admin/users", { name, user, pw, role })); }
  async function updateUser(user, name, role) { return err(await j("PUT", "admin/users/" + encodeURIComponent(user), { name, role })); }
  async function resetPassword(user, pw) { return err(await j("POST", "admin/users/" + encodeURIComponent(user) + "/password", { pw })); }
  async function deleteUser(user) { return err(await j("DELETE", "admin/users/" + encodeURIComponent(user))); }
  async function removeWA(user) { return err(await j("POST", "admin/users/" + encodeURIComponent(user) + "/unlink", {})); }
  async function logout() { await fetch("/api/logout", { method: "POST" }).catch(() => {}); location.replace("login.html"); }
  async function guard(role) {
    const s = await me();
    if (!s) { location.replace("login.html"); return; }
    if (role === "admin" && s.role !== "admin") { location.replace("app.html"); return; }
    document.body.style.visibility = "visible";
  }
  const sc = document.currentScript;
  if (sc && sc.hasAttribute("data-guard")) guard(sc.getAttribute("data-guard"));
  return { ensure, me, isIn, login, change, listUsers, addUser, updateUser, resetPassword, deleteUser, removeWA, logout };
})();
