// Dev/test server: serves docs/ like GitHub Pages does.
// Tests run without the real Microsoft app IDs (the OneDrive tests supply fake ones); --real-ms keeps them.
// usage: node devserver.mjs [port] [--real-ms]
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = +process.argv[2] || 8770, realMs = process.argv.includes("--real-ms");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".webm": "video/webm", ".mp4": "video/mp4", ".wasm": "application/wasm", ".mjs": "text/javascript" };
http.createServer((req, res) => {
  let p = path.join(ROOT, "docs", decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!p.startsWith(path.join(ROOT, "docs"))) { res.writeHead(403); return res.end(); }
  if (p.endsWith("/")) p += "index.html";
  fs.readFile(p, (e, d) => {
    if (e) { res.writeHead(404); return res.end("not found"); }
    if (p.endsWith(path.sep + "docs" + path.sep + "config.js") && !realMs) d = Buffer.from(d.toString().replace(/(msClientId|msTenantId): "[^"]*"/g, '$1: ""'));
    res.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" }); res.end(d);
  });
}).listen(port, () => console.log(`http://localhost:${port}`));
process.on("SIGTERM", () => process.exit(0));
