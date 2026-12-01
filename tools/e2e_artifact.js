// Simulates the claude.ai artifact runtime (window.claude.use("db"/"assets")) with an in-memory
// store shared across browser contexts, to prove projects survive the app being closed
// (a fresh context = empty IndexedDB, like the Claude app dropping page storage).
// usage: node e2e_artifact.js <baseUrl> <outDir>
const { chromium } = require("playwright");
const path = require("path"), assert = require("assert");
const [base, OUT] = [process.argv[2], process.argv[3]];
const T = path.join(__dirname, "testset");
let n = 0; const ok = (c, m) => { assert(c, m); console.log("  ✓ " + m); n++; };
const docs = new Map(), blobs = new Map();
const MOCK = `
(() => {
  const op = (...a) => window.__dbOp(...a);
  const snap = (id, d) => ({ id, exists: d != null, data: () => d == null ? undefined : JSON.parse(d), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = (p) => ({ id: p.split("/").pop(), path: p,
    async set(d) { const r = await op("set", p, JSON.stringify(d)); if (r === "denied") throw { code: "invalid_argument", message: "denied" }; },
    async get() { return snap(p.split("/").pop(), await op("get", p)); },
    async delete() { await op("del", p); } });
  const coll = (p) => ({ path: p, doc: (id) => doc(p + "/" + id), limit() { return this; },
    async get() { const rows = JSON.parse(await op("list", p)); const docs = rows.map(([id, d]) => snap(id, d)); return { docs, size: docs.length, empty: !docs.length }; } });
  const db = { doc, collection: coll };
  const assets = { async upload(blob) { const b64 = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(",")[1]); f.readAsDataURL(blob); }); const id = await window.__assetUp(b64); return { id, url: "/_blob/" + id, sizeBytes: blob.size, contentType: "image/jpeg" }; } };
  window.claude = { use: async (name) => name === "db" ? db : name === "assets" ? assets : null };
})();`;
(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
  const errs = [];
  const fresh = async () => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await c.exposeFunction("__dbOp", (o, p, body) => {
      if (o === "set") { docs.set(p, body); return "ok"; }
      if (o === "get") return docs.get(p) || null;
      if (o === "del") { docs.delete(p); return "ok"; }
      if (o === "list") return JSON.stringify([...docs.entries()].filter(([k]) => k.startsWith(p + "/") && k.split("/").length === p.split("/").length + 1).map(([k, v]) => [k.split("/").pop(), v]));
    });
    await c.exposeFunction("__assetUp", (b64) => { const id = (blobs.size + 1).toString(16).padStart(32, "0"); blobs.set(id, Buffer.from(b64, "base64")); return id; });
    await c.addInitScript(MOCK);
    await c.route("**/_blob/*", (r) => { const id = r.request().url().split("/_blob/")[1]; const b = blobs.get(id); return b ? r.fulfill({ status: 200, contentType: "image/jpeg", body: b }) : r.fulfill({ status: 404 }); });
    const p = await c.newPage(); p.on("pageerror", (e) => errs.push(e.message));
    return [c, p];
  };
  const tap = async (p, sel) => { const el = await p.waitForSelector(sel, { state: "visible" }); await el.tap(); };
  console.log("\n=== claude.ai storage (artifact mode) ===");
  const [c1, p1] = await fresh();
  await p1.goto(base); await p1.waitForSelector("#newProj");
  await p1.waitForFunction(() => window.Sync && Sync.transport === "artifact");
  ok((await p1.textContent(".sync-chip")).includes("Saved online"), "status shows “Saved online” (" + (await p1.textContent(".sync-chip")).trim() + ")");
  const ids = await p1.evaluate(async () => {
    const img = await (await fetch("data/m102/plan-md.jpg")).blob(), th = await (await fetch("data/m102/thumb.jpg")).blob();
    const pr = await Store.saveProject({ id: Store.uid(), name: "TWG", short: "TWG", address: "4200 Defender Way NW", job: "250134", gc: "" });
    const pts = [0, 1, 2].map((i) => ({ id: "pt" + i, label: "L1-0" + (i + 1), x: 400 + i * 600, y: 700 }));
    const s = await Store.saveSheet({ id: Store.uid(), projectId: pr.id, number: "M-101", name: "Level 1", prefix: "L1", w: 2400, h: 1600, mdW: 2400, planBlob: img, planMdBlob: img, thumbBlob: th, points: pts, heading: { mode: "travel", offset: 0 } });
    return { pid: pr.id, sid: s.id };
  });
  await p1.goto(`${base}#/p/${ids.pid}/s/${ids.sid}`); await tap(p1, "#startWalk"); await p1.waitForSelector(".mode-opt"); await p1.waitForTimeout(450); await tap(p1, '[data-m="photo"]');
  await p1.waitForSelector("#here");
  await p1.setInputFiles("#cam", path.join(T, "phone1.jpg")); await p1.waitForFunction(() => document.querySelectorAll(".cap-thumb").length === 1);
  await p1.waitForFunction(() => Sync.pending === 0 && Sync.state === "idle", null, { timeout: 20000 });
  ok(true, "photo taken mid-walk is saved online right away");
  console.log("Close the app mid-walk, reopen (storage wiped)");
  const [c2, p2] = await fresh();
  await p2.goto(base);
  await p2.waitForSelector(`a.card[href="#/p/${ids.pid}"]`, { timeout: 15000 });
  ok(true, "TWG project is back after reopening");
  ok((await p2.textContent("#app")).includes("Walk in progress"), "the unfinished walk shows up to resume");
  await tap(p2, ".card.resume"); await p2.waitForSelector("#here"); await p2.waitForFunction(() => document.querySelectorAll(".cap-thumb").length === 1);
  ok(true, "resumed walk still has its photo");
  await tap(p2, "#skip"); await p2.waitForTimeout(200);
  await p2.setInputFiles("#cam", path.join(T, "phone2.jpg")); await p2.waitForFunction(() => document.querySelectorAll(".cap-thumb").length === 1);
  await tap(p2, "#end"); await p2.waitForSelector('[data-v="1"]'); await p2.waitForTimeout(450); await tap(p2, '[data-v="1"]');
  await p2.waitForSelector(".chip"); await p2.waitForFunction(() => Sync.pending === 0 && Sync.state === "idle", null, { timeout: 20000 });
  console.log("Reopen again on a 'different phone'");
  const [c3, p3] = await fresh();
  await p3.goto(`${base}#/p/${ids.pid}/s/${ids.sid}`);
  await p3.waitForFunction(() => document.querySelector(".hint-card") && document.querySelector(".hint-card").textContent.includes("2 of 3 capture points have photos"), null, { timeout: 15000 });
  ok(true, "finished walk with 2 photographed points is there");
  const wid = await p3.evaluate(async (sid) => (await Store.walks(sid)).find((w) => !w.sample).id, ids.sid);
  await p3.goto(`${base}#/p/${ids.pid}/s/${ids.sid}/v/${wid}/pt0`); await p3.waitForSelector(".gallery .plan-layer img");
  await p3.waitForFunction(() => [...document.querySelectorAll(".gallery .plan-layer img")].some((i) => i.complete && i.naturalWidth > 0), null, { timeout: 10000 });
  await p3.screenshot({ path: `${OUT}/art-viewer.png` });
  ok(true, "photo loads from online storage (/_blob/…)");
  const plan = await p3.evaluate(() => [...document.querySelectorAll("img")].some((i) => i.src.includes("/_blob/") && i.naturalWidth > 0));
  ok(plan, "drawing + photos served from online storage");
  await browser.close();
  console.log(`docs stored: ${docs.size}, files stored: ${blobs.size}`);
  console.log(errs.length ? "ERRORS:\n" + errs.join("\n") : `\n${n} checks passed, no page errors`);
  if (errs.length) process.exit(1);
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
