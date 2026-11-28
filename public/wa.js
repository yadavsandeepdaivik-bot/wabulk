// WhatsApp status card (inside the top banner) + QR / manage popup
(() => {
  const slot = document.getElementById("wa-slot");
  const card = document.createElement("div"); card.className = "wac" + (slot ? "" : " float");
  card.innerHTML = '<span class="wac-ic"><i class="wac-dot"></i></span><div class="wac-t"><b>WhatsApp</b><small>Checking...</small></div><span class="wac-b">...</span>';
  (slot || document.body).appendChild(card);
  const m = document.createElement("div"); m.className = "wam";
  m.innerHTML = '<div class="wam-box"><button class="wam-x" id="wax" aria-label="Close">&times;</button><div class="wam-h" id="wah"></div><div class="wam-s" id="was"></div><div id="waq"></div><div id="wasteps"></div><button class="ghost" id="waun" style="display:none">Unlink WhatsApp</button></div>';
  document.body.appendChild(m);
  const q = id => m.querySelector("#" + id), tx = (sel, t) => { card.querySelector(sel).textContent = t; };
  let d = {};
  const open = () => { m.classList.add("on"); draw(); }, close = () => m.classList.remove("on");
  card.onclick = open; q("wax").onclick = close; m.onclick = e => { if (e.target === m) close(); }; document.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  q("waun").onclick = async () => { if (confirm("Unlink your WhatsApp number? You will need to scan a new QR code.")) { await fetch("/api/wa/unlink", { method: "POST" }); poll(); } };
  const state = () => d.err ? "err" : d.wa === "connected" ? "ok" : d.wa === "qr" ? "qr" : "wait";
  function draw() {
    const s = state(); q("wah").className = "wam-h " + s;
    q("wah").innerHTML = s === "ok" ? "&#10003;" : s === "qr" ? "&#9638;" : s === "err" ? "!" : '<i class="spin"></i>';
    q("was").innerHTML = s === "ok" ? "<b>WhatsApp connected</b><br><span>+" + d.me + "</span>" : s === "qr" ? "<b>Scan to connect WhatsApp</b>" : s === "err" ? "<b>" + d.err + "</b>" : "<b>Connecting to WhatsApp...</b><br><span>Please wait a moment</span>";
    q("waq").innerHTML = s === "qr" && d.qr ? '<div class="qrbox"><img src="' + d.qr + '" width="240" height="240" alt="QR"></div>' : "";
    q("wasteps").innerHTML = s === "qr" ? '<ol class="steps"><li>Open <b>WhatsApp</b> on your phone</li><li>Tap <b>Linked devices</b></li><li>Tap <b>Link a device</b> and scan this code</li></ol>' : s === "ok" ? '<div class="hint" style="text-align:center">Messages will be sent from this number.</div>' : "";
    q("waun").style.display = s === "ok" ? "inline-block" : "none";
  }
  function paintCard() {
    const s = state(); card.dataset.s = s;
    if (s === "ok") { tx(".wac-t small", "+" + d.me); tx(".wac-t b", "WhatsApp connected"); tx(".wac-b", "Manage"); }
    else if (s === "qr") { tx(".wac-t b", "WhatsApp not connected"); tx(".wac-t small", "Scan the QR code to link"); tx(".wac-b", "Scan QR"); }
    else if (s === "err") { tx(".wac-t b", "WhatsApp problem"); tx(".wac-t small", d.err); tx(".wac-b", "Details"); }
    else { tx(".wac-t b", "WhatsApp"); tx(".wac-t small", "Connecting..."); tx(".wac-b", "Open"); }
  }
  async function poll() {
    try { const r = await fetch("/api/wa"); if (!r.ok) return; d = await r.json(); paintCard();
      if (d.wa === "qr" && !sessionStorage.qrshown) { sessionStorage.qrshown = 1; open(); } if (d.wa === "connected") sessionStorage.removeItem("qrshown"); draw(); } catch (e) {}
  }
  poll(); setInterval(poll, 3000);
})();
