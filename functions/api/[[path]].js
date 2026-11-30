// Cloudflare Pages Function — optional team sync backend for PCM SiteWalk 360.
// Bindings: R2 bucket "BUCKET". Put the whole site behind Cloudflare Access (company emails);
// Access adds the signed-in email as Cf-Access-Authenticated-User-Email.
// Routes:  GET api/health | GET api/list | PUT api/meta/{project|sheet|walk}/{id} | PUT/GET api/file/{key}
const KINDS = new Set(["project", "sheet", "walk"]);
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;
const SAFE_KEY = /^(sheets|walks)\/[A-Za-z0-9_-]{1,80}\/[A-Za-z0-9_.-]{1,120}$/;
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^.*?\/api\//, "");
  const user = request.headers.get("Cf-Access-Authenticated-User-Email");
  if (env.REQUIRE_ACCESS === "1" && !user) return json({ ok: false, error: "Sign-in required" }, 401);
  if (path === "health") return json({ ok: !!env.BUCKET, user: user || null });
  if (!env.BUCKET) return json({ ok: false, error: "No R2 bucket bound" }, 503);
  const B = env.BUCKET;

  if (path === "list" && request.method === "GET") {
    const out = { projects: [], sheets: [], walks: [] };
    let cursor;
    const keys = [];
    do {
      const l = await B.list({ prefix: "meta/", cursor });
      keys.push(...l.objects.map((o) => o.key));
      cursor = l.truncated ? l.cursor : undefined;
    } while (cursor);
    const objs = await Promise.all(keys.map((k) => B.get(k).then((o) => (o ? o.json() : null)).catch(() => null)));
    keys.forEach((k, i) => { const kind = k.split("/")[1]; if (objs[i]) out[kind + "s"].push(objs[i]); });
    return json(out);
  }
  const m = /^meta\/([a-z]+)\/(.+)$/.exec(path);
  if (m && request.method === "PUT") {
    const [, kind, id] = m;
    if (!KINDS.has(kind) || !SAFE_ID.test(id)) return json({ error: "bad id" }, 400);
    const body = await request.text();
    if (body.length > 2e6) return json({ error: "too large" }, 413);
    let rec; try { rec = JSON.parse(body); } catch (e) { return json({ error: "bad json" }, 400); }
    if (rec.id !== id) return json({ error: "id mismatch" }, 400);
    const key = `meta/${kind}/${id}.json`;
    const cur = await B.get(key);
    if (cur) { const c = await cur.json(); if ((c.updatedAt || 0) > (rec.updatedAt || 0)) return json({ ok: true, kept: "newer" }); }
    rec.updatedBy = user || rec.updatedBy || null;
    await B.put(key, JSON.stringify(rec), { httpMetadata: { contentType: "application/json" } });
    return json({ ok: true });
  }
  const f = /^file\/(.+)$/.exec(path);
  if (f) {
    const key = f[1];
    if (!SAFE_KEY.test(key)) return json({ error: "bad key" }, 400);
    if (request.method === "PUT") {
      const len = +request.headers.get("content-length") || 0;
      if (len > 40e6) return json({ error: "too large" }, 413);
      await B.put("files/" + key, request.body, { httpMetadata: { contentType: request.headers.get("content-type") || "image/jpeg" } });
      return json({ ok: true, key });
    }
    if (request.method === "GET") {
      const o = await B.get("files/" + key);
      if (!o) return new Response("Not found", { status: 404 });
      return new Response(o.body, { headers: { "content-type": (o.httpMetadata && o.httpMetadata.contentType) || "image/jpeg", "cache-control": "private, max-age=31536000, immutable", etag: o.httpEtag } });
    }
  }
  return json({ error: "not found" }, 404);
}
