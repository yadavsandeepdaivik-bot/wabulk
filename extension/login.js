const $ = id => document.getElementById(id);
(async () => {
  await AUTH.ensure();
  if (await AUTH.isIn()) { location.replace("app.html"); return; }
  const go = async () => {
    $("go").disabled = true; $("err").textContent = "";
    const r = await AUTH.login($("u").value, $("p").value);
    if (r.ok) location.replace("app.html"); else { $("err").textContent = r.msg; $("go").disabled = false; $("p").value = ""; $("p").focus(); }
  };
  $("go").onclick = go;
  document.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
})();
