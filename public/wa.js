// WhatsApp connection pill + QR popup (top right)
(() => {
  const el = (h, c) => { const d = document.createElement("div"); d.style.cssText = c; d.innerHTML = h; document.body.appendChild(d); return d; };
  const pill = el("WhatsApp...", "position:fixed;top:10px;right:14px;z-index:9999;font:13px system-ui;background:#fff;color:#13211e;border:1px solid #c5ccc5;border-radius:99px;padding:6px 12px;cursor:pointer;box-shadow:0 1px 6px #0002");
  const m = el('<div style="background:#fff;color:#13211e;border-radius:12px;padding:20px;text-align:center;max-width:330px;font:15px system-ui"><b id="wat"></b><div id="waq"></div><button id="wax">Close</button> <button id="waun" style="display:none">Unlink WhatsApp</button></div>', "position:fixed;inset:0;background:#0007;z-index:10000;display:none;align-items:center;justify-content:center");
  m.querySelectorAll("button").forEach(b => b.style.cssText = "margin-top:12px;padding:8px 16px;border:1px solid #c5ccc5;border-radius:8px;background:#fff;color:#13211e;font:inherit;cursor:pointer");
  let d = {};
  pill.onclick = () => { m.style.display = "flex"; draw(); }; m.querySelector("#wax").onclick = () => m.style.display = "none";
  m.querySelector("#waun").onclick = async () => { if (confirm("Unlink your WhatsApp number? You will need to scan a new QR code.")) { await fetch("/api/wa/unlink", { method: "POST" }); poll(); } };
  function draw() { m.querySelector("#wat").textContent = d.err ? d.err : d.wa === "connected" ? "Connected: +" + d.me : d.wa === "qr" ? "Scan: WhatsApp > Linked devices > Link a device" : "Connecting...";
    m.querySelector("#waq").innerHTML = d.qr ? '<img src="' + d.qr + '" width="260">' : ""; m.querySelector("#waun").style.display = d.wa === "connected" ? "inline-block" : "none"; }
  async function poll() { try { const r = await fetch("/api/wa"); if (!r.ok) return; d = await r.json();
    pill.textContent = d.wa === "connected" ? "\u25CF WhatsApp +" + d.me : d.wa === "qr" ? "\u25CB Scan QR to connect" : "\u25CB WhatsApp connecting...";
    if (d.wa === "qr" && !sessionStorage.qrshown) { sessionStorage.qrshown = 1; pill.click(); } if (d.wa === "connected") sessionStorage.removeItem("qrshown"); draw(); } catch (e) {} }
  poll(); setInterval(poll, 3000);
})();
