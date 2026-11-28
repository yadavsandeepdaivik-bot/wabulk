// Top hero banner: user's logo/photo + name + status chips. Photo is stored per user (key wbs_avatar).
(() => {
  const c = document.querySelector(".content"); if (!c) return;
  const $ = id => document.getElementById(id), esc = s => String(s).replace(/[&<>"]/g, x => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[x]));
  const hero = document.createElement("div"); hero.className = "hero";
  hero.innerHTML = '<label class="av" title="Click to change your photo"><span class="av-i" id="av-i"></span><i class="av-c">&#128247;</i><input type="file" accept="image/*" hidden id="av-f"></label>' +
    '<div class="hero-t"><small id="hg"></small><h2 id="hn">&nbsp;</h2><div class="hero-b"><span class="badge" id="hr"></span><span class="badge soft hide" id="ht"></span><span class="badge live hide" id="hs"></span></div></div>' +
    '';
  c.insertBefore(hero, c.firstChild);
  const slot = document.createElement("div"), side = document.querySelector("aside"); slot.id = "wa-slot";
  if (side && !matchMedia("(max-width:900px)").matches) { slot.className = "wa-side"; const w = $("who"); w ? side.insertBefore(slot, w) : side.appendChild(slot); }
  else { slot.className = "hero-r"; document.body.appendChild(slot); }
  const h = new Date().getHours(); $("hg").textContent = (h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening") + "  \u00B7  " + new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
  let name = "";
  const paint = photo => {
    const av = $("av-i"), ini = (name.trim().split(/\s+/).map(w => w[0]).join("").slice(0, 2) || "?").toUpperCase();
    let hue = 0; for (const ch of name) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
    if (photo) { av.style.background = "url(" + photo + ") center/cover"; av.textContent = ""; }
    else { av.style.background = "linear-gradient(135deg,hsl(" + hue + " 70% 52%),hsl(" + (hue + 40) % 360 + " 70% 40%))"; av.textContent = ini; }
  };
  paint(null);
  AUTH.me().then(m => { if (!m) return; name = m.name; $("hn").textContent = m.name; $("hr").textContent = m.role == "admin" ? "\u{1F451} Admin" : "\u{1F464} User"; paint(window.__photo || null); });
  fetch("/api/kv/wbs_avatar").then(r => r.json()).then(d => { if (d && d.v) { window.__photo = d.v; paint(d.v); } }).catch(() => {});
  $("av-f").onchange = e => {
    const f = e.target.files[0]; if (!f) return; const img = new Image(), u = URL.createObjectURL(f);
    img.onload = () => { const s = 192, k = document.createElement("canvas"); k.width = k.height = s; const x = k.getContext("2d"), m = Math.min(img.width, img.height);
      x.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, s, s); const d = k.toDataURL("image/jpeg", .85); URL.revokeObjectURL(u);
      window.__photo = d; paint(d); fetch("/api/kv/wbs_avatar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ v: d }) }).catch(() => {}); };
    img.src = u; e.target.value = "";
  };
  // live chips (only on the user dashboard)
  const get = k => fetch("/api/kv/" + k).then(r => r.json()).then(d => d.v).catch(() => null);
  const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
  async function hist() { const a = await get("wbs_hist"); if (!Array.isArray(a)) return; const n = a.filter(x => x.ok && x.ts >= dayStart()).length; $("ht").textContent = "\u{1F4E4} " + n + " sent today"; $("ht").classList.remove("hide"); }
  async function state() { const s = await get("wbs_state"), el = $("hs"); if (s && s.running && s.queue) { el.textContent = "\u26A1 Sending " + s.idx + "/" + s.queue.length; el.classList.remove("hide"); } else el.classList.add("hide"); }
  hist(); state(); setInterval(state, 4000); setInterval(hist, 20000);
})();
