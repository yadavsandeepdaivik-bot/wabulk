// Dashboard extras: number health, disconnect alert, attachment, saved contact lists
(() => {
  const $ = id => document.getElementById(id), E = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const card = (html, parent, at) => { const d = document.createElement("div"); d.className = "card"; d.style.marginBottom = "14px"; d.innerHTML = html; parent.insertBefore(d, parent.children[at] || null); return d; };
  const HC = { safe: "#1a7f4b", caution: "#b7791f", risky: "#b3261e", new: "#6b7a74" };
  // banner (disconnect / paused / disabled)
  const bar = document.createElement("div"); bar.style.cssText = "display:none;position:sticky;top:0;z-index:9000;background:#b3261e;color:#fff;padding:10px 16px;font:600 14px system-ui;text-align:center"; document.body.prepend(bar);
  // health card on dashboard
  const hc = card('<b>Number health</b> <span id="hl" style="font-weight:700;margin-left:8px"></span><div id="hs" class="hint" style="margin-top:6px"></div>', $("v-dash"), 1);
  async function me() { try { const r = await fetch("/api/me"); if (!r.ok) return; const d = await r.json(), h = d.health;
    $("hl").textContent = h.label + (h.n >= 10 ? " (" + h.pct + "% of last " + h.n + " failed)" : ""); $("hl").style.color = HC[h.level];
    $("hs").textContent = "Today: " + d.today + " of " + d.cap + " messages" + (d.warmup ? ". Warm-up on: today's limit is " + d.warmCap + ", it grows by 10 every day" : "") + (d.limit ? ". Admin limit: " + d.limit + " per day" : "") + ".";
    const msg = d.paused ? "Admin has paused your sending." : d.wa !== "connected" ? "WhatsApp is disconnected. Click the WhatsApp button (top right) to link it." : "";
    bar.textContent = msg; bar.style.display = msg ? "block" : "none"; } catch (e) {} }
  me(); setInterval(me, 5000);
  // attachment card (Messaging)
  const at = card('<b>Attachment (optional)</b><div class="hint">A photo, PDF or video sent with every message. Your message text becomes the caption. Max 15 MB.</div><div id="atn" style="margin:8px 0"></div><input type="file" id="atf" hidden><button class="ghost" id="atb">Choose file</button> <button class="ghost" id="atr" style="display:none">Remove</button>', $("v-msg"), 2);
  const showAt = a => { $("atn").textContent = a ? "Attached: " + a.name + " (" + Math.round(a.size / 1024) + " KB)" : "No attachment"; $("atr").style.display = a ? "inline-block" : "none"; };
  chrome.storage.local.get("wbs_attach", o => showAt(o.wbs_attach)); chrome.storage.onChanged.addListener(c => { if (c.wbs_attach) showAt(c.wbs_attach.newValue); });
  $("atb").onclick = () => $("atf").click();
  $("atf").onchange = async () => { const f = $("atf").files[0]; if (!f) return; if (f.size > 15 * 1024 * 1024) return alert("File is too big (max 15 MB).");
    const r = await fetch("/api/attach", { method: "POST", headers: { "Content-Type": "application/octet-stream", "x-name": encodeURIComponent(f.name), "x-type": f.type || "application/octet-stream" }, body: f });
    if (!r.ok) alert("Upload failed"); $("atf").value = ""; };
  $("atr").onclick = () => fetch("/api/attach", { method: "DELETE" });
  // saved contact lists (Bulk Send)
  const gc = card('<b>Saved lists</b><div class="hint">Save the list you loaded below and reuse it later without uploading again.</div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><select id="gsel"></select><button class="ghost" id="gld">Load</button><button class="ghost" id="gdel">Delete</button></div><div style="display:flex;gap:8px;margin-top:8px"><input id="gnm" placeholder="List name, e.g. Customers" style="flex:1"><button id="gsv">Save current list</button></div>', $("t-bulk"), 1);
  let G = {}; const fill = () => { $("gsel").innerHTML = Object.keys(G).map(k => `<option value="${E(k)}">${E(k)} (${G[k].rows.length})</option>`).join("") || "<option value=''>No saved lists</option>"; };
  chrome.storage.local.get("wbs_groups", o => { G = o.wbs_groups || {}; fill(); });
  const save = () => chrome.storage.local.set({ wbs_groups: G });
  $("gsv").onclick = () => { const n = $("gnm").value.trim(); if (!n) return alert("Type a name for the list."); if (!rows.length) return alert("Load or paste a list first."); G[n] = { headers, rows }; save(); fill(); $("gsel").value = n; $("gnm").value = ""; };
  $("gld").onclick = () => { const g = G[$("gsel").value]; if (g) setData(g.headers, g.rows, $("gsel").value); };
  $("gdel").onclick = () => { const k = $("gsel").value; if (k && confirm("Delete the list '" + k + "'?")) { delete G[k]; save(); fill(); } };
})();
