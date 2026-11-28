importScripts("lib.js");

chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL("app.html");
  const tabs = await chrome.tabs.query({ url });
  if (tabs.length) { chrome.tabs.update(tabs[0].id, { active: true }); chrome.windows.update(tabs[0].windowId, { focused: true }); }
  else chrome.tabs.create({ url });
});

// Har minute check: scheduled campaigns + PTP auto reminders (Chrome khula hona chahiye)
const setup = () => chrome.alarms.create("tick", { periodInMinutes: 1 });
chrome.runtime.onInstalled.addListener(setup);
chrome.runtime.onStartup.addListener(setup);
setup();
chrome.alarms.onAlarm.addListener(a => { if (a.name === "tick") tick().catch(() => {}); });

async function tick() {
  await WL.syncCamp();
  const st = await WL.S.get(WL.K.st);
  if (st && st.running) {
    const beat = (await WL.S.get(WL.K.beat)) || 0;
    if (Date.now() - beat < 10 * 60000) return;            // abhi chal raha hai
    st.running = false; st.paused = true; await WL.S.set(WL.K.st, st); await WL.syncCamp(); // WhatsApp tab band ho gaya tha
  }
  const cfg = await WL.getCfg();
  if ((await WL.sentToday()) >= cfg.cap) return;
  if (await runScheduled(cfg)) return;
  await runPtpAuto(cfg);
}

async function runScheduled(cfg) {
  const cs = await WL.getCamps(), c = cs.find(x => x.status === "scheduled" && x.at && x.at <= Date.now());
  if (!c) return false;
  const q = await WL.filterQueue(c.queue, cfg);
  if (!q.length) { await WL.setCampStatus(c.id, "done"); return false; }
  await WL.startRun(q, { camp: c.id }, cfg); return true;
}

async function runPtpAuto(cfg) {
  const p = await WL.S.get(WL.K.ptp);
  if (!p || !p.auto || !p.rows || !p.rows.length) return;
  const now = new Date(), [h, m] = String(p.time || "10:00").split(":").map(Number);
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h || 0, m || 0);
  if (now < at || p.lastRun === WL.dayKey(now)) return;
  const hist = (await WL.S.get(WL.K.hist)) || [], done = new Set(hist.filter(x => x.ok && x.key).map(x => x.key));
  const { target, items } = WL.ptpItems({ ...p, cc: cfg.cc }, done, now, WL.blockSet(cfg.block, cfg.cc));
  p.lastRun = WL.dayKey(now); await WL.S.set(WL.K.ptp, p);
  const q = items.filter(x => !x.done).map(({ key, phone, text }) => ({ key, phone, text }));
  if (!q.length) return;
  await WL.startRun(q, { name: "PTP reminder " + target + " (auto)" }, cfg);
}
