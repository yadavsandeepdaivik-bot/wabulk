// Tiny web server (no dependencies) that serves the download page and the extension zip.
const http = require("http"), fs = require("fs"), path = require("path");
const pkg = require("./package.json");
const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, "public");
const ZIP = path.join(PUB, "whatsapp-bulk-sender.zip");
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon" };
const HEAD = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY" };

function page() {
  let kb = ""; try { kb = Math.round(fs.statSync(ZIP).size / 1024) + " KB"; } catch (e) {}
  return fs.readFileSync(path.join(PUB, "index.html"), "utf8").replace(/{{VERSION}}/g, pkg.version).replace(/{{SIZE}}/g, kb);
}
function send(res, code, type, body, extra) { res.writeHead(code, { "Content-Type": type, ...HEAD, ...extra }); res.end(body); }

http.createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "text/plain", "Method not allowed");
  const url = decodeURIComponent((req.url || "/").split("?")[0]);
  if (url === "/health") return send(res, 200, "text/plain", "ok");
  if (url === "/" || url === "/index.html") return send(res, 200, TYPES[".html"], page(), { "Cache-Control": "no-cache" });
  if (url === "/download" || url === "/whatsapp-bulk-sender.zip") {
    return fs.readFile(ZIP, (err, data) => err
      ? send(res, 404, "text/plain", "Download file not found")
      : send(res, 200, "application/zip", data, { "Content-Disposition": `attachment; filename="whatsapp-bulk-sender-v${pkg.version}.zip"`, "Cache-Control": "no-cache" }));
  }
  const file = path.join(PUB, path.normalize(url));
  if (!file.startsWith(PUB + path.sep) || path.extname(file) === ".zip") return send(res, 404, "text/plain", "Not found");
  fs.readFile(file, (err, data) => err ? send(res, 404, "text/plain", "Not found") : send(res, 200, TYPES[path.extname(file)] || "application/octet-stream", data, { "Cache-Control": "public, max-age=3600" }));
}).listen(PORT, "0.0.0.0", () => console.log("Listening on " + PORT));
