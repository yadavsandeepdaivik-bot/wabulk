(() => {
  if (window.__wbs) return;
  window.__wbs = 1;
  const KEY = "wbs_state", HIST = "wbs_hist", BKEY = "wbs_beat", SKEY = "wbs_status";
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const store = {
    get: k => new Promise(r => chrome.storage.local.get(k, o => r(o[k]))),
    set: (k, v) => new Promise(r => chrome.storage.local.set({ [k]: v }, r)),
  };
  const getSt = async () => (await store.get(KEY)) || { running: false, queue: [], idx: 0, results: [] };
  const putSt = s => store.set(KEY, s);
  const sentToday = async () => {
    const d = new Date(); d.setHours(0, 0, 0, 0);
    return ((await store.get(HIST)) || []).filter(x => x.ok && x.ts >= d.getTime()).length;
  };
  const logHist = async e => { const h = (await store.get(HIST)) || []; h.push(e); await store.set(HIST, h.slice(-3000)); };

  // chhota status pill (dashboard alag tab mein hai)
  const host = document.createElement("div");
  host.style.cssText = "all:initial;position:fixed;z-index:2147483647;left:14px;bottom:14px;";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>
  #p{display:none;background:#128c7e;color:#fff;font:13px system-ui,sans-serif;border-radius:999px;padding:8px 14px;box-shadow:0 2px 10px #0005;align-items:center;gap:10px}
  #p.on{display:flex}button{border:0;background:#fff;color:#c0392b;border-radius:99px;padding:3px 10px;font-weight:600;cursor:pointer}</style>
  <div id="p"><span id="t">&#128640; Bulk Sender</span><button id="s">Stop</button></div>`;
  document.documentElement.appendChild(host);
  const pill = root.getElementById("p");
  root.getElementById("s").onclick = async () => { const s = await getSt(); s.running = false; s.paused = true; await putSt(s); setStatus("Stopped"); };
  const setStatus = t => { store.set(SKEY, t); root.getElementById("t").textContent = "\u{1F680} " + t; };
  chrome.storage.onChanged.addListener(c => { if (c[KEY]) pill.classList.toggle("on", !!(c[KEY].newValue && c[KEY].newValue.running)); });

  function waNumber() {
    for (const k of ["last-wid-md", "last-wid"]) {
      try {
        const v = localStorage.getItem(k); if (!v) continue;
        let t = v; try { t = String(JSON.parse(v)); } catch (e) {}
        const m = t.match(/(\d{6,})/); if (m) return m[1];
      } catch (e) {}
    }
    return null;
  }
  async function pingWA() {
    const prev = (await store.get("wbs_wa")) || {}, n = waNumber();
    await store.set("wbs_wa", { number: n, last: n || prev.last || null, ts: Date.now() });
  }
  pingWA(); setInterval(pingWA, 20000);

  // ID <-> WhatsApp lock: ek ID ek hi WhatsApp number se chalti hai, jab tak admin lock na hataye
  async function lockCheck(owner) {
    if (!owner) return { ok: true };
    const users = (await store.get("wbs_users")) || [], u = users.find(x => x.user === owner);
    if (!u) return { ok: true };
    const n = waNumber();
    if (!n) return { ok: false, msg: "WhatsApp number could not be detected, so sending is blocked by the ID lock. Log in to WhatsApp Web and try again." };
    if (!u.wa) { u.wa = n; u.waAt = Date.now(); await store.set("wbs_users", users); return { ok: true }; }
    if (u.wa !== n) return { ok: false, msg: "ID '" + owner + "' is locked to +" + u.wa + ", but WhatsApp Web is logged in as +" + n + ". Log in with the correct number, or ask the admin to unlink this ID in Admin > Users." };
    return { ok: true };
  }

  const composeBox = () => document.querySelector('footer div[contenteditable="true"]');
  let busy = false;

  async function gotoChat(s) {
    s.navigated = s.idx; await putSt(s);
    const it = s.queue[s.idx];
    location.href = "https://web.whatsapp.com/send?phone=" + it.phone + "&text=" + encodeURIComponent(it.text);
  }
  async function finish(s, msg) { s.running = false; s.paused = false; s.done = true; await putSt(s); setStatus(msg); }

  async function sendCurrent(item, owner) {
    let deadline = Date.now() + 60000, box = null;
    while (Date.now() < deadline) {
      store.set(BKEY, Date.now());
      box = composeBox(); if (box) break;
      const dlg = document.querySelector('[role="dialog"],[data-animate-modal-popup="true"]');
      if (dlg && dlg.innerText.trim()) return { ok: false, info: dlg.innerText.trim().replace(/\s+/g, " ").slice(0, 70) };
      if (document.querySelector("canvas[aria-label]")) { deadline = Date.now() + 60000; setStatus("Log in to WhatsApp Web (scan the QR code)..."); }
      await sleep(500);
    }
    if (!box) return { ok: false, info: "chat did not open (timeout)" };
    const lk = await lockCheck(owner); if (!lk.ok) return { ok: false, info: lk.msg, lock: true };
    await sleep(rnd(1500, 3000));
    box = composeBox() || box;
    if (!box.innerText.trim()) { box.focus(); document.execCommand("insertText", false, item.text); await sleep(600); }
    const ic = document.querySelector('footer [data-icon="send"]');
    if (ic) (ic.closest("button") || ic.closest('[role="button"]') || ic).click();
    else box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
    for (let i = 0; i < 16; i++) {
      await sleep(500);
      const b = composeBox();
      if (!b || !b.innerText.trim()) return { ok: true, info: "sent" };
    }
    return { ok: false, info: "send not confirmed" };
  }

  async function countdown(label, secs) {
    for (let t = secs; t > 0; t--) {
      const m = Math.floor(t / 60), sec = String(t % 60).padStart(2, "0");
      setStatus(`${label} ${m}:${sec}`);
      store.set(BKEY, Date.now());
      await sleep(1000);
      const s = await getSt(); if (!s.running) return false;
    }
    return true;
  }

  // Settings mein badlav chalte campaign par bhi turant lagu (har message ke baad naya cfg padhta hai)
  async function live(s) {
    const c = (await store.get("wbs_cfg")) || {};
    if (c.min) { s.min = Math.max(5, +c.min); s.max = Math.max(s.min + 1, +c.max || 25); }
    if (c.cap) s.cap = +c.cap;
    if (c.batch !== undefined) s.batchN = +c.batch || 0;
    if (c.bmin) { s.breakMin = +c.bmin; s.breakMax = Math.max(s.breakMin, +c.bmax || s.breakMin); }
    return s;
  }

  async function runLoop() {
    if (busy) return; busy = true;
    try {
      let s = await getSt();
      if (!s.running) return;
      pill.classList.add("on");
      const item = s.queue[s.idx];
      if (!item) return finish(s, "All done");
      if (s.navigated !== s.idx) return gotoChat(s);
      setStatus(`Sending ${s.idx + 1}/${s.queue.length}: ${item.phone}...`);
      const res = await sendCurrent(item, s.owner);
      s = await getSt(); if (!s.running) return;
      if (res.lock) { s.running = false; s.paused = true; await putSt(s); setStatus("Locked: wrong WhatsApp number"); alert(res.info); return; }
      s = await live(s);
      s.results.push({ phone: item.phone, status: res.ok ? "sent" : "failed", info: res.info });
      await logHist({ ts: Date.now(), from: waNumber() || "", key: item.key || "", camp: s.camp || "", phone: item.phone, text: item.text, ok: res.ok, info: res.info });
      s.idx++; await putSt(s);
      if (s.idx >= s.queue.length) return finish(s, "All done");
      if ((await sentToday()) >= s.cap) { s.running = false; s.paused = true; await putSt(s); return setStatus("Daily limit reached. Resume tomorrow."); }
      if (s.batchN && s.idx % s.batchN === 0) {
        if (!(await countdown("Batch break, resuming in", Math.round(rnd(s.breakMin, s.breakMax) * 60)))) return;
      }
      if (!(await countdown("Next message in", Math.ceil(rnd(s.min, s.max))))) return;
      s = await getSt(); if (!s.running) return;
      await gotoChat(s);
    } finally { busy = false; }
  }

  chrome.runtime.onMessage.addListener(m => { if (m.type === "run") runLoop(); });
  (async () => {
    const s = await getSt();
    if (!s.running) return;
    const beat = (await store.get(BKEY)) || 0;
    if (Date.now() - beat > 120000) { s.running = false; s.paused = true; await putSt(s); setStatus("The previous campaign was paused. Resume it from the dashboard."); return; }
    runLoop();
  })();
})();
