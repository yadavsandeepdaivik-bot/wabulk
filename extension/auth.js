// Login + users. API: login/isIn/ensure/me/logout/change/listUsers/addUser/resetPassword/deleteUser
const AUTH = (() => {
  const get = k => new Promise(r => chrome.storage.local.get(k, o => r(o[k])));
  const set = (k, v) => new Promise(r => chrome.storage.local.set({ [k]: v }, r));
  const hash = async (p, salt) => {
    const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + p));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
  };
  // Pehli baar: admin / admin123 (hash ke roop mein). Purana single-admin account (wbs_auth) ho to wahi migrate hota hai.
  async function ensure() {
    let u = await get("wbs_users");
    if (!u) {
      const old = await get("wbs_auth"), salt = old ? old.salt : crypto.randomUUID();
      u = [{ user: "admin", name: "Admin", role: "admin", salt, hash: old ? old.hash : await hash("admin123", salt) }];
      await set("wbs_users", u);
    }
    // ek baar: agar admin ka password abhi bhi purana default (admin@123) hai to admin123 kar do. Badla hua password nahi chhuta.
    if (!(await get("wbs_pwv"))) {
      const ad = u.find(x => x.user === "admin");
      if (ad && ad.hash === (await hash("admin@123", ad.salt))) { ad.salt = crypto.randomUUID(); ad.hash = await hash("admin123", ad.salt); await set("wbs_users", u); }
      await set("wbs_pwv", 2);
    }
    return u;
  }
  const me = async () => { const s = (await chrome.storage.session.get("wbs_sess")).wbs_sess; return s && typeof s === "object" ? s : null; };
  const isIn = async () => !!(await me());
  async function login(name, p) {
    const lock = (await get("wbs_lock")) || { n: 0, until: 0 };
    if (Date.now() < lock.until) return { ok: false, msg: "Too many failed attempts. Try again in " + Math.ceil((lock.until - Date.now()) / 1000) + " sec." };
    const u = (await ensure()).find(x => x.user === String(name).trim().toLowerCase());
    if (u && (await hash(p, u.salt)) === u.hash) {
      await set("wbs_lock", { n: 0, until: 0 }); await set("wbs_lastuser", u.user);
      await chrome.storage.session.set({ wbs_sess: { user: u.user, name: u.name, role: u.role, ts: Date.now() } });
      return { ok: true };
    }
    const n = lock.n + 1; await set("wbs_lock", { n: n >= 5 ? 0 : n, until: n >= 5 ? Date.now() + 30000 : 0 });
    return { ok: false, msg: "Incorrect username or password" };
  }
  async function listUsers() { return (await ensure()).map(({ name, user, role, wa }) => ({ name, user, role, wa: wa || "" })); }
  async function setPw(l, u, pw) { u.salt = crypto.randomUUID(); u.hash = await hash(pw, u.salt); await set("wbs_users", l); }
  async function change(cur, np) {
    const s = await me(), l = await ensure(), u = s && l.find(x => x.user === s.user);
    if (!u) return "Please log in";
    if ((await hash(cur, u.salt)) !== u.hash) return "Current password is incorrect";
    if (np.length < 6) return "New password must be at least 6 characters";
    await setPw(l, u, np); return "";
  }
  // sab functions error string return karte hain ("" = ho gaya)
  async function addUser(name, user, pw, role) {
    user = String(user || "").trim().toLowerCase(); name = String(name || "").trim();
    if (!name) return "Enter a name";
    if (!/^[a-z0-9_.@-]{3,}$/.test(user)) return "Username must be at least 3 characters (a-z, 0-9, _ . @ -)";
    if (String(pw || "").length < 6) return "Password must be at least 6 characters";
    const l = await ensure(); if (l.some(x => x.user === user)) return "That username is already taken";
    const salt = crypto.randomUUID(); l.push({ user, name, role: role === "admin" ? "admin" : "user", salt, hash: await hash(pw, salt) });
    await set("wbs_users", l); return "";
  }
  async function updateUser(user, name, role) {
    name = String(name || "").trim(); if (!name) return "Enter a name";
    role = role === "admin" ? "admin" : "user";
    const l = await ensure(), u = l.find(x => x.user === user); if (!u) return "User not found";
    if (u.role === "admin" && role !== "admin" && l.filter(x => x.role === "admin").length < 2) return "The last admin cannot be changed to User";
    u.name = name; u.role = role; await set("wbs_users", l);
    const s = await me(); if (s && s.user === user) await chrome.storage.session.set({ wbs_sess: { ...s, name, role } });
    return "";
  }
  async function resetPassword(user, pw) {
    if (String(pw || "").length < 6) return "Password must be at least 6 characters";
    const l = await ensure(), u = l.find(x => x.user === user); if (!u) return "User not found";
    await setPw(l, u, pw); return "";
  }
  async function deleteUser(user) {
    const s = await me(), l = await ensure();
    if (s && s.user === user) return "You cannot delete your own ID";
    const u = l.find(x => x.user === user); if (!u) return "User not found";
    if (u.role === "admin" && l.filter(x => x.role === "admin").length < 2) return "The last admin cannot be deleted";
    await set("wbs_users", l.filter(x => x.user !== user)); return "";
  }
  // WhatsApp lock: har ID pehli baar jis number se send karta hai usi se lock ho jata hai (content.js lagata hai). Sirf admin hata sakta hai.
  async function removeWA(user) {
    const l = await ensure(), u = l.find(x => x.user === user); if (!u) return "User not found";
    delete u.wa; delete u.waAt; await set("wbs_users", l); return "";
  }
  async function logout() { await chrome.storage.session.remove("wbs_sess"); location.replace("login.html"); }
  async function guard(role) {
    await ensure(); const s = await me();
    if (!s) { location.replace("login.html"); return; }
    if (role === "admin" && s.role !== "admin") { location.replace("app.html"); return; }
    document.body.style.visibility = "visible";
  }
  const sc = document.currentScript;
  if (sc && sc.hasAttribute("data-guard")) guard(sc.getAttribute("data-guard"));
  return { ensure, me, isIn, login, change, listUsers, addUser, updateUser, resetPassword, deleteUser, removeWA, logout };
})();
