// Shared helpers `WL` (dashboard page + background dono use karte hain).
// NOTE: pehla lib.js overwrite ho gaya tha; ye app.js / app2.js / background.js ke use ke hisaab se dobara bana hai.
const WL = (() => {
  const K = { st: "wbs_state", hist: "wbs_hist", beat: "wbs_beat", status: "wbs_status", cfg: "wbs_cfg", tpl: "wbs_tpls", camps: "wbs_camps", ptp: "wbs_ptp", wa: "wbs_wa" };
  const S = { get: k => new Promise(r => chrome.storage.local.get(k, o => r(o[k]))), set: (k, v) => new Promise(r => chrome.storage.local.set({ [k]: v }, r)) };
  const DEF = { min: 10, max: 25, cap: 100, batch: 20, bmin: 2, bmax: 5, cc: "91", dup: true, spin: true, block: "" };
  const getCfg = async () => ({ ...DEF, ...((await S.get(K.cfg)) || {}) });
  const num = v => /^-?\d+\.\d+$/.test(v) ? String(Math.round(+v)) : v;   // 19413.600000000002 -> 19414
  const PH = /\{\{\s*([^{}]+?)\s*\}\}/g;
  const norm = (v, cc) => { let d = String(v || "").replace(/\D/g, ""); if (d.length === 10) d = (cc || "91") + d; return d; };
  const spin = s => s.replace(/\{([^{}]*\|[^{}]*)\}/g, (m, a) => { const o = a.split("|"); return o[Math.floor(Math.random() * o.length)]; });
  const blockSet = (block, cc) => new Set(String(block || "").split(/[\s,;]+/).map(x => norm(x, cc)).filter(x => x.length >= 8));

  // ---------- CSV / XLSX ----------
  function parseCSV(t) {
    t = t.replace(/^\uFEFF/, ""); const out = []; let row = [], f = "", q = false;
    for (let i = 0; i < t.length; i++) { const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); f = ""; out.push(row); row = []; } else f += c; }
    if (f !== "" || row.length) { row.push(f); out.push(row); }
    return out.filter(r => r.some(x => x.trim() !== ""));
  }
  async function unzip(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf); let e = u8.length - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error("This is not a valid .xlsx file");
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const files = {};
    for (let i = 0; i < n; i++) {
      const nl = dv.getUint16(p + 28, true), name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
      files[name] = { method: dv.getUint16(p + 10, true), csz: dv.getUint32(p + 20, true), lho: dv.getUint32(p + 42, true) };
      p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    }
    const read = async name => {
      const f = files[name]; if (!f) return null;
      const s = f.lho + 30 + dv.getUint16(f.lho + 26, true) + dv.getUint16(f.lho + 28, true), data = u8.subarray(s, s + f.csz);
      if (f.method === 0) return new TextDecoder().decode(data);
      return await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
    };
    return { read, names: Object.keys(files) };
  }
  const dec = s => s.replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  async function parseXLSX(buf) {
    const { read, names } = await unzip(buf), ss = [], dateXf = new Set();
    const sx = await read("xl/sharedStrings.xml");
    if (sx) for (const si of sx.match(/<si>[\s\S]*?<\/si>|<si\s[^>]*>[\s\S]*?<\/si>/g) || []) ss.push(dec([...si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(m => m[1]).join("")));
    const sty = await read("xl/styles.xml");
    if (sty) {
      const custom = {}; for (const m of sty.matchAll(/<numFmt\s+numFmtId="(\d+)"\s+formatCode="([^"]*)"/g)) custom[m[1]] = m[2];
      const cx = (sty.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/) || [])[1] || "";
      [...cx.matchAll(/<xf\s([^>]*?)\/?>/g)].forEach((m, i) => {
        const id = +((m[1].match(/numFmtId="(\d+)"/) || [])[1] || 0), code = (custom[id] || "").replace(/\[[^\]]*\]|"[^"]*"/g, "");
        if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || (code && /[dmy]/i.test(code))) dateXf.add(i);
      });
    }
    const sheet = names.includes("xl/worksheets/sheet1.xml") ? "xl/worksheets/sheet1.xml" : names.filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
    if (!sheet) throw new Error("No sheet found in the Excel file");
    const xml = await read(sheet), grid = [];
    for (const m of xml.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const at = m[1], body = m[2] || "", ref = at.match(/\br="([A-Z]+)(\d+)"/); if (!ref) continue;
      const col = ref[1].split("").reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1, row = +ref[2] - 1;
      const t = (at.match(/\bt="(\w+)"/) || [])[1], s = (at.match(/\bs="(\d+)"/) || [])[1], vm = body.match(/<v>([\s\S]*?)<\/v>/);
      let v = "";
      if (t === "s") v = ss[+(vm && vm[1])] ?? "";
      else if (t === "inlineStr") v = dec([...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(""));
      else if (vm) {
        v = dec(vm[1]);
        if (!t || t === "n") {
          if (/^\d+(\.\d+)?E\+?\d+$/i.test(v)) v = Number(v).toFixed(0);
          if (s !== undefined && dateXf.has(+s) && !isNaN(+v)) { const d = new Date(Math.round((+v - 25569) * 864e5)); v = d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0"); }
        }
      }
      (grid[row] || (grid[row] = []))[col] = v;
    }
    return Array.from(grid, r => Array.from(r || [], x => x ?? ""));
  }
  async function readTable(f) {
    const n = f.name.toLowerCase(); let m;
    if (n.endsWith(".xlsx")) m = await parseXLSX(await f.arrayBuffer());
    else if (n.endsWith(".xls")) throw new Error("This is an old .xls file. In Excel use Save As to make an .xlsx or CSV file.");
    else m = parseCSV(await f.text());
    m = m.filter(r => r.some(x => String(x).trim() !== ""));
    if (m.length < 2) throw new Error("The file needs a header row and at least 1 data row");
    const headers = m[0].map((x, i) => String(x).trim() || ("col" + (i + 1)));
    return { headers, rows: m.slice(1).map(r => Object.fromEntries(headers.map((k, i) => [k, String(r[i] ?? "")]))) };
  }

  // ---------- dates ----------
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const mk = (y, m, d) => { if (m < 1 || m > 12 || d < 1 || d > 31) return null; const x = new Date(y, m - 1, d); return x.getMonth() === m - 1 ? x : null; };
  // dd/mm/yyyy (India), yyyy-mm-dd, d-Mon-yy, Excel serial -> local Date (midnight) ya null
  function parseDate(v) {
    v = String(v ?? "").trim(); if (!v) return null; let m;
    if (/^\d{5}(\.\d+)?$/.test(v) && +v > 20000 && +v < 80000) { const d = new Date(Math.round((+v - 25569) * 864e5)); return mk(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); }
    if ((m = v.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/))) return mk(+m[1], +m[2], +m[3]);
    if ((m = v.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/))) { let y = +m[3]; if (y < 100) y += 2000; return mk(y, +m[2], +m[1]); }
    if ((m = v.match(/^(\d{1,2})[-\s\/]([A-Za-z]{3})[a-z]*[-\s,\/]*(\d{2,4})/))) { let y = +m[3]; if (y < 100) y += 2000; const mo = MON[m[2].toLowerCase()]; return mo ? mk(y, mo, +m[1]) : null; }
    return null;
  }
  const p2 = n => String(n).padStart(2, "0");
  const dayKey = d => d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
  const fmtDMY = d => p2(d.getDate()) + "-" + p2(d.getMonth() + 1) + "-" + d.getFullYear();
  const fmtDate = d => d.toLocaleDateString(undefined, { day: "numeric", month: "short" });

  // PTP file -> kal (ya N din baad) ki PTP wale customers + unka reminder text
  function ptpItems(p, done, now, block) {
    const days = Math.max(0, +p.days || 0), t = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days), tk = dayKey(t);
    const hs = p.headers || Object.keys((p.rows || [])[0] || {});
    const nameCol = hs.find(h => /name/i.test(h)) || hs.find(h => h !== p.phoneCol && h !== p.dateCol) || "";
    const items = [], seen = new Set();
    for (const row of p.rows || []) {
      const d = parseDate(row[p.dateCol]); if (!d || dayKey(d) !== tk) continue;
      const phone = norm(row[p.phoneCol], p.cc); if (phone.length < 8 || (block && block.has(phone))) continue;
      const key = phone + "|" + tk; if (seen.has(key)) continue; seen.add(key);
      const r2 = { ...row, ptp_date: fmtDMY(d) };
      items.push({ key, phone, name: row[nameCol] || "", ptpDate: fmtDMY(d), done: !!(done && done.has(key)),
        text: spin(String(p.body || "").replace(PH, (m, c) => num(String(r2[c] ?? "").trim()))) });
    }
    return { target: fmtDMY(t), items };
  }

  // ---------- queue / campaigns / engine ----------
  const sentToday = async () => { const d = new Date(); d.setHours(0, 0, 0, 0); return ((await S.get(K.hist)) || []).filter(x => x.ok && x.ts >= d.getTime()).length; };
  async function filterQueue(q, cfg) {
    const sent = new Set(((await S.get(K.hist)) || []).filter(h => h.ok).map(h => h.phone)), block = blockSet(cfg.block, cfg.cc), seen = new Set();
    return q.filter(x => { if (!x.phone || block.has(x.phone) || seen.has(x.phone) || (cfg.dup && sent.has(x.phone))) return false; seen.add(x.phone); return true; });
  }
  const getCamps = async () => (await S.get(K.camps)) || [];
  const putCamps = l => S.set(K.camps, l.slice(-100));
  async function setCampStatus(id, status) {
    const cs = await getCamps(), c = cs.find(x => x.id === id);
    if (c && c.status !== status) { c.status = status; await putCamps(cs); }
  }
  // engine ki state se campaign ka status milao (sirf badalne par write hota hai)
  async function syncCamp() {
    const s = await S.get(K.st); if (!s || !s.camp) return;
    const st = s.running ? "running" : (s.done || s.idx >= (s.queue || []).length) ? "done" : s.paused ? "paused" : null;
    if (st) await setCampStatus(s.camp, st);
  }
  async function openWA() {
    const tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
    if (tabs.length) { const t = tabs[0];
      try { await chrome.tabs.sendMessage(t.id, { type: "run" }); } catch (e) { await chrome.tabs.reload(t.id); }
      await chrome.tabs.update(t.id, { active: true }); await chrome.windows.update(t.windowId, { focused: true });
    } else chrome.tabs.create({ url: "https://web.whatsapp.com/" });
  }
  async function startRun(q, meta, cfg) {
    meta = meta || {}; cfg = cfg || (await getCfg());
    await syncCamp();   // purane campaign ka status pehle save karo
    const sess = (await chrome.storage.session.get("wbs_sess")).wbs_sess, owner = (sess && sess.user) || (await S.get("wbs_lastuser")) || "";
    await S.set(K.st, { running: true, owner, queue: q, idx: 0, results: [], navigated: null, min: cfg.min, max: cfg.max, cap: cfg.cap, batchN: cfg.batch, breakMin: cfg.bmin, breakMax: cfg.bmax, camp: meta.camp || "", name: meta.name || "" });
    if (meta.camp) await setCampStatus(meta.camp, "running");
    await S.set(K.beat, Date.now()); await S.set(K.status, "Starting..."); await openWA();
  }
  return { K, S, DEF, getCfg, norm, blockSet, parseCSV, parseXLSX, readTable, parseDate, dayKey, fmtDate, ptpItems, sentToday, filterQueue, getCamps, putCamps, setCampStatus, syncCamp, openWA, startRun };
})();
