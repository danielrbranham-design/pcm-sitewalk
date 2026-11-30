// Dev/test server: serves docs/ and (unless --no-api) runs functions/api/[[path]].js with an in-memory R2 mock.
// usage: node devserver.mjs [port] [--no-api] [--real-ms] [--user someone@pcm.com]
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = +process.argv[2] || 8770, noApi = process.argv.includes("--no-api"), realMs = process.argv.includes("--real-ms");
const ui = process.argv.indexOf("--user"), user = ui > 0 ? process.argv[ui + 1] : "pm@example.com";
const src = fs.readFileSync(path.join(ROOT, "functions/api/[[path]].js"), "utf8");
const fn = await import("data:text/javascript," + encodeURIComponent(src));
const store = new Map();
const BUCKET = {
  async put(k, body, o) { const b = body instanceof ReadableStream || (body && body.getReader) ? Buffer.from(await new Response(body).arrayBuffer()) : Buffer.from(typeof body === "string" ? body : body); store.set(k, { b, ct: o && o.httpMetadata && o.httpMetadata.contentType }); },
  async get(k) { const o = store.get(k); if (!o) return null; return { body: o.b, httpMetadata: { contentType: o.ct }, httpEtag: '"' + o.b.length + '"', json: async () => JSON.parse(o.b.toString()) }; },
  async list({ prefix }) { return { objects: [...store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }; }
};
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml" };
http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname.startsWith("/api/")) {
    if (noApi) { res.writeHead(404); return res.end("not found"); }
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks);
    const headers = new Headers(req.headers); headers.set("Cf-Access-Authenticated-User-Email", user);
    const r = await fn.onRequest({ request: new Request("http://x" + req.url, { method: req.method, headers, body }), env: { BUCKET } });
    res.writeHead(r.status, Object.fromEntries(r.headers));
    return res.end(Buffer.from(await r.arrayBuffer()));
  }
  let p = path.join(ROOT, "docs", decodeURIComponent(url.pathname));
  if (p.endsWith("/")) p += "index.html";
  fs.readFile(p, (e, d) => { if (e) { res.writeHead(404); return res.end("not found"); }
    // tests run without the real Microsoft app IDs (the OneDrive tests supply fake ones); --real-ms keeps them
    if (p.endsWith(path.sep + "docs" + path.sep + "config.js") && !realMs) d = Buffer.from(d.toString().replace(/(msClientId|msTenantId): "[^"]*"/g, '$1: ""'));
    res.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" }); res.end(d); });
}).listen(port, () => console.log(`http://localhost:${port} ${noApi ? "(local-only)" : "(with sync API, user " + user + ")"}`));
process.on("SIGTERM", () => process.exit(0));
