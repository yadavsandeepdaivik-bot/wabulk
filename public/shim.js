// Makes the extension UI run as a normal website: chrome.storage/tabs are served by the server.
(() => {
  const api = async (m, p, b) => {
    const r = await fetch("/api/" + p, { method: m, headers: b ? { "Content-Type": "application/json" } : {}, body: b ? JSON.stringify(b) : undefined });
    if (r.status === 401) { if (!/login\.html/.test(location.pathname)) location.replace("login.html"); return null; }
    return r.json();
  };
  const wrap = (p, cb) => { if (cb) { p.then(cb); return; } return p; };
  const local = {
    get: (k, cb) => wrap(api("GET", "kv/" + encodeURIComponent(k)).then(d => ({ [k]: d ? d.v : undefined })), cb),
    set: (o, cb) => wrap(Promise.all(Object.keys(o).map(k => api("POST", "kv/" + encodeURIComponent(k), { v: o[k] }))).then(() => {}), cb),
  };
  const ss = { get: async k => { const v = sessionStorage.getItem("x_" + k); return v ? { [k]: JSON.parse(v) } : {}; },
    set: async o => { for (const k in o) sessionStorage.setItem("x_" + k, JSON.stringify(o[k])); }, remove: async k => sessionStorage.removeItem("x_" + k) };
  const ls = [], seen = {};
  setInterval(async () => {
    if (!ls.length || document.hidden) return; const v = await api("GET", "ver"); if (!v) return;   // no polling while the tab is in the background
    for (const k in v) { if (k === "wbs_beat") continue; const first = !(k in seen), ch = seen[k] !== v[k]; seen[k] = v[k]; if (first || !ch) continue;
      const d = await api("GET", "kv/" + k); if (d) ls.forEach(f => f({ [k]: { newValue: d.v } })); }
  }, 3000);
  const C = { storage: { local, session: ss, onChanged: { addListener: f => ls.push(f) } },
    tabs: { query: async () => { const d = await api("GET", "wa"); return d && d.wa === "connected" ? [{ id: 1, windowId: 1 }] : []; }, create: async () => {}, update: async () => {}, reload: async () => {}, sendMessage: async () => { throw new Error("no tab"); } },
    windows: { update: async () => {} }, runtime: { getURL: p => p } };
  try { Object.defineProperty(window, "chrome", { value: C, configurable: true, writable: true }); } catch (e) { Object.assign(window.chrome, C); }
})();
