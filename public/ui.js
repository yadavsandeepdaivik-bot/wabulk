// Top hero banner: user's logo/photo + name + status chips. Photo is stored per user (key wbs_avatar).
(() => {
  const c = document.querySelector(".content"); if (!c) return;
  const $ = id => document.getElementById(id), esc = s => String(s).replace(/[&<>"]/g, x => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[x]));
  const hero = document.createElement("div"); hero.className = "hero";
  hero.innerHTML = '<div class="av" style="cursor:default"><span class="av-i" id="av-i"></span></div>' +
    '<div class="hero-t"><small id="hg"></small><h2 id="hn">&nbsp;</h2><div class="hero-b"><span class="badge" id="hr"></span><span class="badge soft hide" id="ht"></span><span class="badge live hide" id="hs"></span></div></div>' +
    '';
  c.insertBefore(hero, c.firstChild);
  const slot = document.createElement("div"), side = document.querySelector("aside"); slot.id = "wa-slot";
  if (side && !matchMedia("(max-width:900px)").matches) { slot.className = "wa-side"; const w = $("who"); w ? side.insertBefore(slot, w) : side.appendChild(slot); }
  else { slot.className = "hero-r"; document.body.appendChild(slot); }
  const h = new Date().getHours(); $("hg").textContent = (h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening") + "  \u00B7  " + new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
  // avatar is chosen automatically (boy / girl); users cannot upload their own photo
  const SK = "#f2c9a0", AV = {
    m: ['linear-gradient(135deg,#6fd0ff,#2f7fe6)', '<svg viewBox="0 0 100 100" width="100%" height="100%"><path d="M8 100C8 76 28 67 50 67s42 9 42 33z" fill="#1f6f5c"/><rect x="43" y="56" width="14" height="14" rx="5" fill="' + SK + '"/><circle cx="31" cy="44" r="4.5" fill="' + SK + '"/><circle cx="69" cy="44" r="4.5" fill="' + SK + '"/><circle cx="50" cy="42" r="19" fill="' + SK + '"/><path d="M30 41C29 23 42 16 52 17c14 1 18 12 18 24-4-8-11-12-20-12-8 0-15 4-20 12z" fill="#2b2118"/><circle cx="43" cy="44" r="2.2" fill="#2b2118"/><circle cx="57" cy="44" r="2.2" fill="#2b2118"/><path d="M43 52q7 6 14 0" stroke="#a5583a" stroke-width="2.2" fill="none" stroke-linecap="round"/></svg>'],
    a: ['linear-gradient(135deg,#2c4a72,#0d1726)', '<svg viewBox="0 0 100 100" width="100%" height="100%"><path d="M8 100C8 76 28 67 50 67s42 9 42 33z" fill="#3b5b86"/><path d="M41 67l9 15 9-15z" fill="#fff"/><path d="M47.5 71h5l2 11-4.5 6-4.5-6z" fill="#f5b82e"/><rect x="43" y="56" width="14" height="14" rx="5" fill="' + SK + '"/><circle cx="50" cy="43" r="18" fill="' + SK + '"/><path d="M32 41c0-12 8-18 18-18s18 6 18 18c-5-6-11-9-18-9s-13 3-18 9z" fill="#2b2118"/><circle cx="43" cy="46" r="2.2" fill="#2b2118"/><circle cx="57" cy="46" r="2.2" fill="#2b2118"/><path d="M43 53q7 6 14 0" stroke="#a5583a" stroke-width="2.2" fill="none" stroke-linecap="round"/><path d="M30 27L33 9l9 9 8-11 8 11 9-9 3 18z" fill="#f5b82e" stroke="#c98a00" stroke-width="1.5" stroke-linejoin="round"/><circle cx="50" cy="20" r="2.4" fill="#e0405a"/></svg>'],
    f: ['linear-gradient(135deg,#ffa8d2,#b95fdc)', '<svg viewBox="0 0 100 100" width="100%" height="100%"><path d="M27 46C23 20 40 11 50 11s27 9 23 35c2 18-2 30-6 36H33c-4-6-8-18-6-36z" fill="#3a2418"/><path d="M8 100C8 77 28 68 50 68s42 9 42 32z" fill="#8b3fa8"/><rect x="43" y="56" width="14" height="14" rx="5" fill="' + SK + '"/><circle cx="50" cy="43" r="18" fill="' + SK + '"/><path d="M31 40c1-12 10-18 20-18 11 0 18 7 18 18-6-7-14-10-22-9-6 1-12 4-16 9z" fill="#3a2418"/><circle cx="43" cy="45" r="2.2" fill="#2b2118"/><circle cx="57" cy="45" r="2.2" fill="#2b2118"/><path d="M43 52q7 6 14 0" stroke="#c2536b" stroke-width="2.2" fill="none" stroke-linecap="round"/><circle cx="31" cy="53" r="2.2" fill="#ffd166"/><circle cx="69" cy="53" r="2.2" fill="#ffd166"/></svg>']
  };
  const paint = g => { const a = AV[g] || AV.m, av = $("av-i"); av.style.background = a[0]; av.innerHTML = a[1]; av.style.overflow = "hidden"; };
  paint("m");
  AUTH.me().then(m => { if (!m) return; $("hn").textContent = m.name; $("hr").textContent = m.role == "admin" ? "\u{1F451} Admin" : "\u{1F464} User"; paint(m.role == "admin" ? "a" : m.gender); });
  // live chips (only on the user dashboard)
  const get = k => fetch("/api/kv/" + k).then(r => r.json()).then(d => d.v).catch(() => null);
  const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
  async function hist() { const a = await get("wbs_hist"); if (!Array.isArray(a)) return; const n = a.filter(x => x.ok && x.ts >= dayStart()).length; $("ht").textContent = "\u{1F4E4} " + n + " sent today"; $("ht").classList.remove("hide"); }
  async function state() { const s = await get("wbs_state"), el = $("hs"); if (s && s.running && s.queue) { el.textContent = "\u26A1 Sending " + s.idx + "/" + s.queue.length; el.classList.remove("hide"); } else el.classList.add("hide"); }
  hist(); state(); setInterval(state, 4000); setInterval(hist, 20000);
})();
