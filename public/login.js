const $ = id => document.getElementById(id);
(async () => {
  await AUTH.ensure();
  if (await AUTH.isIn()) { location.replace("app.html"); return; }
  let busy = false; const sleep = ms => new Promise(r => setTimeout(r, ms));
  const go = async () => {
    if (busy) return; busy = true;
    const b = $("go"), t0 = Date.now(); b.classList.add("loading"); $("err").textContent = "";
    const r = await AUTH.login($("u").value, $("p").value);
    await sleep(Math.max(0, 650 - (Date.now() - t0)));          // spinner stays at least a moment so it looks smooth
    if (r.ok) { $("ld").classList.add("on"); await sleep(900); location.replace("app.html"); return; }
    b.classList.remove("loading"); $("err").textContent = r.msg; busy = false; $("p").value = "";
    const c = document.querySelector(".lg-form .card"); c.classList.remove("shake"); void c.offsetWidth; c.classList.add("shake"); $("p").focus();
  };
  $("go").onclick = go;
  document.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
})();
