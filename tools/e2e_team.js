// Shared job setup: two people, one job folder. Fake Microsoft Graph with real files, eTags and Range downloads.
// usage: node e2e_team.js <baseUrl> <outDir>
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path"), assert = require("assert");
const [base, OUT] = [process.argv[2], process.argv[3]];
let n = 0; const ok = (c, m) => { assert(c, m); console.log("  ✓ " + m); n++; };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
const USERS = { "TOKEN-ALEX": "Alex Field", "TOKEN-JORDAN": "Jordan Lee", "TOKEN-SAM": "Sam Ortiz" };
const JOBS = "https://pcm.sharepoint.com/sites/Jobs/Shared%20Documents/Active/";

// ---- fake OneDrive
const items = new Map(); let nextId = 1, etagN = 1, fail412 = 0, rangeBytes = 0, fullDownloads = 0;
function mk(parent, name, folder, content, by) {
  const id = "I" + nextId++;
  const it = { id, name, folder, parent, children: [], content: content || null, etag: `"e${etagN++}"`, by: by || "Alex Field", at: new Date().toISOString() };
  items.set(id, it); if (parent) items.get(parent).children.push(id); return it;
}
items.set("J1", { id: "J1", name: "250134 - Riverside Medical Office", folder: true, children: [], etag: '"j1"' });
items.set("J2", { id: "J2", name: "240099 - Hospital Reno", folder: true, children: [], etag: '"j2"' });
const childNamed = (pid, name) => items.get(pid).children.map((i) => items.get(i)).find((c) => c.name.toLowerCase() === name.toLowerCase());
const resolve = (pid, p) => p.split("/").reduce((cur, nm) => (cur ? childNamed(cur.id, nm) : null), items.get(pid));
const meta = (it) => ({ id: it.id, name: it.name, eTag: it.etag, size: it.content ? it.content.length : 0, webUrl: "https://pcm.sharepoint.com/od/" + it.id,
  ...(it.folder ? { folder: {} } : { file: {}, "@microsoft.graph.downloadUrl": "https://pcm-my.sharepoint.com/dl/" + it.id }),
  createdBy: { user: { displayName: it.by } }, createdDateTime: it.at, parentReference: { driveId: "D3" } });
const json = (route, status, body) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
const sessions = new Map();
async function graph(route) {
  const req = route.request(), url = new URL(req.url()), p = decodeURIComponent(url.pathname.replace("/v1.0", "")), m = req.method();
  if (m === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
  const who = USERS[(req.headers()["authorization"] || "").replace("Bearer ", "")];
  assert(who, "graph called with a sign-in token");
  if (p === "/search/query") {
    const hit = (id) => ({ resource: { ...meta(items.get(id)), webUrl: JOBS + encodeURIComponent(items.get(id).name) } });
    return json(route, 200, { value: [{ hitsContainers: [{ hits: [hit("J2"), hit("J1")] }] }] });
  }
  if (p === "/me/drive") return json(route, 200, { id: "D1", driveType: "business" });
  const mm = /^\/drives\/(\w+)\/items\/(\w+)(.*)$/.exec(p); if (!mm) return json(route, 404, { error: { message: "unexpected " + p } });
  const [, , id, rest] = mm; const base = items.get(id); if (!base) return json(route, 404, { error: { message: "no item" } });
  if (rest === "" && m === "GET") return json(route, 200, meta(base));
  if (rest === "/children") {
    if (m === "GET") return json(route, 200, { value: base.children.map((i) => meta(items.get(i))) });
    const b = JSON.parse(req.postData()); return json(route, 201, meta(mk(id, b.name, true, null, who)));
  }
  let k;
  if ((k = /^:\/(.+):\/content$/.exec(rest)) && m === "PUT") {
    const name = k[1], h = req.headers(); const ex = childNamed(id, name);
    if (name === "project.json" && fail412 > 0) { fail412--; return json(route, 412, { error: { message: "precondition" } }); }
    if (h["if-none-match"] === "*" && ex) return json(route, 412, { error: { message: "exists" } });
    if (h["if-match"] && (!ex || ex.etag !== h["if-match"])) return json(route, 412, { error: { message: "changed" } });
    const buf = req.postDataBuffer() || Buffer.alloc(0);
    if (ex) { ex.content = buf; ex.etag = `"e${etagN++}"`; ex.by = who; return json(route, 200, meta(ex)); }
    return json(route, 201, meta(mk(id, name, false, buf, who)));
  }
  if ((k = /^:\/(.+):\/createUploadSession$/.exec(rest))) { const sid = "S" + nextId++; sessions.set(sid, { parent: id, name: k[1], chunks: [], who }); return json(route, 200, { uploadUrl: "https://pcm-my.sharepoint.com/upload/" + sid }); }
  if ((k = /^:\/(.+)$/.exec(rest)) && m === "GET") { const it = resolve(id, k[1]); return it ? json(route, 200, meta(it)) : json(route, 404, { error: { message: "itemNotFound" } }); }
  return json(route, 404, { error: { message: "unexpected " + m + " " + p } });
}
async function upload(route) {
  const req = route.request(); if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
  const s = sessions.get(new URL(req.url()).pathname.split("/").pop());
  const [, a, b, total] = /bytes (\d+)-(\d+)\/(\d+)/.exec(req.headers()["content-range"]).map(Number);
  s.chunks.push({ a, buf: req.postDataBuffer() });
  if (b + 1 < total) return json(route, 202, { nextExpectedRanges: [`${b + 1}-`] });
  const it = mk(s.parent, s.name, false, Buffer.concat(s.chunks.sort((x, y) => x.a - y.a).map((c) => c.buf)), s.who);
  return json(route, 201, meta(it));
}
async function dl(route) {
  const req = route.request(); if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
  const it = items.get(new URL(req.url()).pathname.split("/").pop()); const r = req.headers()["range"];
  if (r) { const [, a, b] = /bytes=(\d+)-(\d+)/.exec(r).map(Number); const part = it.content.subarray(a, b + 1); rangeBytes += part.length;
    return route.fulfill({ status: 206, headers: { ...CORS, "content-range": `bytes ${a}-${b}/${it.content.length}`, "content-type": "application/octet-stream" }, body: part }); }
  if (/_walk\.zip$/.test(it.name)) fullDownloads++;
  return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/octet-stream" }, body: it.content });
}
const sw = () => childNamed("J1", "SiteWalk 360");
const setupDoc = () => JSON.parse(resolve(sw().id, "_setup/project.json").content.toString());

async function person(browser, token, opts) {
  const ctx = await browser.newContext(opts.mobile ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 860 } });
  await ctx.addInitScript(([t, name, noMs]) => { window.__msTest = { token: t, user: name.split(" ")[0].toLowerCase() + "@pcm.example", name };
    if (!noMs) localStorage.setItem("sw-ms", JSON.stringify({ clientId: "11111111-2222-3333-4444-555555555555", tenantId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" })); else delete window.__msTest; }, [token, USERS[token], !!opts.noMs]);
  await ctx.route("https://graph.microsoft.com/**", graph); await ctx.route("https://pcm-my.sharepoint.com/upload/**", upload); await ctx.route("https://pcm-my.sharepoint.com/dl/**", dl);
  const p = await ctx.newPage(); p.errs = [];
  p.on("pageerror", (e) => p.errs.push(e.message)); p.on("console", (m) => { if (m.type() === "error" && !/404|412/.test(m.text())) p.errs.push(m.text()); });
  p.on("dialog", (d) => d.accept());
  p.tap = async (sel) => { const el = await p.waitForSelector(sel, { state: "visible" }); if (opts.mobile) await el.tap(); else await el.click(); };
  p.text = (sel) => p.textContent(sel);
  return p;
}
const toScreen = (p, x, y) => p.evaluate(([x, y]) => { const st = document.querySelector(".plan-stage"); const l = st.querySelector(".plan-layer"); const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px.*scale\(([\d.e-]+)\)/.exec(l.style.transform); const r = st.getBoundingClientRect(); return [r.left + +m[1] + x * +m[3], r.top + +m[2] + y * +m[3]]; }, [x, y]);
const waitText = (p, sel, s, t) => p.waitForFunction(([sel, s]) => { const e = document.querySelector(sel); return e && e.textContent.includes(s); }, [sel, s], { timeout: t || 15000 });

(async () => {
  const browser = await chromium.launch();
  const D = await person(browser, "TOKEN-ALEX", { mobile: false });
  const N = await person(browser, "TOKEN-JORDAN", { mobile: true });

  console.log("\n=== Alex sets the job up (first one) ===");
  await D.goto(base); await D.waitForSelector("#joinJob");
  ok(!!(await D.$("#joinJob")) && !!(await D.$("#newProj")), "home has “Join a job” and “New project”");
  await D.tap("#newProj"); await D.fill("#fName", "Riverside Clinic"); await D.fill("#fJob", "250134"); await D.tap("#fSave");
  await D.waitForSelector(".jf-item"); await D.tap(".jf-item:nth-child(1)"); await D.waitForSelector(".jf-check.good"); await D.tap("#jfUse");
  await waitText(D, ".sheet", "You're the first one on this job");
  ok(true, "first person on the job: “You're the first one on this job — drawings and dots are shared through this folder”");
  ok(setupDoc().project.name === "Riverside Clinic" && setupDoc().createdBy === "Alex Field", "job folder now has SiteWalk 360/_setup/project.json (created by Alex)");
  await D.tap(".sheet [data-close]"); await D.waitForTimeout(500);
  const pid = await D.evaluate(() => location.hash.split("/")[2].split("?")[0]);
  ok((await D.text(".jf-card")).includes("Team setup") && (await D.text(".jf-card")).includes("Set up by Alex Field"), "project page: ☁ Team setup · Set up by Alex Field");
  // add a drawing + 3 dots through the UI
  await D.setInputFiles("#addDwg", path.resolve(__dirname, "../docs/data/m102/plan-md.jpg"));
  await D.waitForSelector("#dwgSave"); await D.waitForTimeout(450); await D.tap("#dwgSave");
  await D.waitForSelector("#addMode"); await D.waitForTimeout(900);
  for (const [x, y] of [[600, 700], [1200, 700], [1800, 900]]) { const s = await toScreen(D, x, y); await D.mouse.click(s[0], s[1]); await D.waitForTimeout(250); }
  await D.waitForTimeout(400); await D.tap(".pill-btn.accent"); await D.waitForTimeout(3500);
  let doc = setupDoc();
  ok(doc.sheets.length === 1 && doc.sheets[0].points.length === 3 && doc.sheets[0].number === "M-101", "drawing + 3 capture points shared to the job folder automatically");
  ok(["plan", "planMd", "thumb"].every((k) => resolve(sw().id, "_setup/" + doc.sheets[0].files[k])), "the drawing images are in _setup too");
  const sid = doc.sheets[0].id, pts = doc.sheets[0].points;
  // Alex walks it (photos made in the page) and uploads
  const wid = await D.evaluate(async ([sid, pts]) => {
    const t = Date.now(), pano = await (await fetch("data/m101/2026-11-17/p01.jpg")).blob(), prev = await (await fetch("data/m101/2026-11-17/p01-prev.jpg")).blob();
    const big = new Uint8Array(6 * 1024 * 1024); for (let i = 0; i < big.length; i += 4096) big[i] = i & 255;
    const w = await Store.saveWalk({ id: Store.uid(), sheetId: sid, date: "2026-11-30", startedAt: t, endedAt: t, status: "done", mode: "360", taps: pts.map((p) => ({ pointId: p.id, t })), log: [], cursor: 3, heading: { mode: "travel", offset: 0 }, by: "Alex Field" });
    await Store.replaceShots(w.id, pts.map((p) => ({ id: Store.uid(), pointId: p.id, kind: "360", blob: pano, previewBlob: prev, takenAt: t, originalBlob: new Blob([big], { type: "image/jpeg" }), originalName: "X4.jpg", originalType: "image/jpeg", originalSize: big.length })));
    return w.id;
  }, [sid, pts]);
  // finishing a walk with the job folder set + signed in: it uploads by itself
  await D.goto(`${base}#/p/${pid}/s/${sid}?w=${wid}&backup=1`);
  for (let k = 0; k < 120 && !(sw() && sw().children.some((i) => /_walk\.zip$/.test(items.get(i).name))); k++) await D.waitForTimeout(500);
  const zipIt = sw().children.map((i) => items.get(i)).find((c) => /_walk\.zip$/.test(c.name));
  ok(zipIt && zipIt.name === "250134_M-101_2026-11-30_with-originals_walk.zip", "Alex's walk uploaded to the job folder: " + (zipIt && zipIt.name));
  const zipManifestHasFolder = zipIt.content.includes(Buffer.from('"oneDrive"'));
  ok(zipManifestHasFolder, "the walk file remembers which job folder it belongs to");

  console.log("\n=== Jordan joins the same job ===");
  await N.goto(base); await N.tap("#joinJob"); await N.fill("#jjQ", "250134"); await N.waitForTimeout(300); await N.tap("#jjGo");
  await N.waitForSelector(".jf-item"); await N.screenshot({ path: `${OUT}/team-01-find.png` });
  const firstTxt = await N.text(".jf-item:nth-child(1)");
  ok(firstTxt.includes("250134 - Riverside Medical Office") && firstTxt.includes("✓ Match"), "Join a job → search 250134 → Riverside job folder listed first");
  await N.tap(".jf-item:nth-child(1)"); await N.waitForSelector(".jf-check.good"); await N.waitForTimeout(300); await N.tap("#jfUse");
  await N.waitForSelector("#jfJoin"); await N.screenshot({ path: `${OUT}/team-02-already-set-up.png` });
  const jt = await N.text("#jfBody");
  ok(jt.includes("already set up") && jt.includes("Set up by Alex Field") && jt.includes("1 drawing") && jt.includes("3 capture points"), "“✓ This job is already set up — by Alex Field · 1 drawing · 3 capture points”");
  await N.tap("#jfJoin"); await waitText(N, ".jf-check", "Joined Riverside Clinic"); await N.tap(".sheet [data-close]"); await N.waitForTimeout(700);
  await N.screenshot({ path: `${OUT}/team-03-joined.png` });
  const nstate = await N.evaluate(async () => { const ps = (await Store.projects()).filter((p) => !p.sample); const sh = ps[0] ? await Store.sheets(ps[0].id) : []; return { n: ps.length, id: ps[0] && ps[0].id, sheets: sh.map((s) => ({ id: s.id, pts: s.points.map((p) => p.id + "@" + p.x) })), hash: location.hash }; });
  ok(nstate.n === 1 && nstate.id === pid && nstate.hash.includes(pid), "Jordan's phone has the SAME project (same ID) — no duplicate");
  ok(nstate.sheets.length === 1 && nstate.sheets[0].id === sid && nstate.sheets[0].pts.join() === pts.map((p) => p.id + "@" + p.x).join(), "same drawing and the exact same capture points");
  ok((await N.text(".jf-card")).includes("Set up by Alex Field"), "her project page shows who set it up");

  console.log("\n=== Jordan views Alex's walk from OneDrive ===");
  await N.goto(`${base}#/p/${pid}/s/${sid}`); await N.waitForSelector(".team-bar", { timeout: 15000 }); await N.screenshot({ path: `${OUT}/team-04-team-bar.png` });
  ok((await N.text(".team-bar")).includes("1 team walk in OneDrive"), "sheet shows “☁ 1 team walk in OneDrive not on this phone”");
  await N.tap("#teamBtn"); await N.waitForSelector(".jf-item"); ok((await N.text(".jf-item")).includes("Saved by Alex Field"), "list shows the date and who uploaded it");
  await N.tap(".jf-item"); await N.waitForSelector("#rwGo", { timeout: 15000 }); await N.screenshot({ path: `${OUT}/team-05-download.png` });
  ok((await N.text("#rwMsg")).includes("stay in OneDrive"), "says how much downloads for viewing and that the originals stay in OneDrive");
  await N.tap("#rwGo"); await N.waitForFunction(() => /\?w=/.test(location.hash), null, { timeout: 30000 }); await N.waitForTimeout(800);
  const nw = await N.evaluate(async (wid) => { const w = await Store.walk(wid); const s = await Store.rawShots(wid); return w && { n: s.length, orig: s.some((x) => x.originalBlob), backed: !!w.exportedAt, by: w.by }; }, wid);
  ok(nw && nw.n === 3 && !nw.orig, "walk opened on Jordan's phone: 3 photos, no originals downloaded");
  ok(rangeBytes < zipIt.content.length * 0.5 && fullDownloads === 0, `read only ${(rangeBytes / 1e6).toFixed(1)} MB of the ${(zipIt.content.length / 1e6).toFixed(1)} MB walk file`);
  ok(!(await N.$(".team-bar")), "team-walk notice is gone now that it's on her phone");

  console.log("\n=== Edits flow both ways ===");
  await N.goto(`${base}#/p/${pid}/s/${sid}/edit`); await N.waitForSelector("#addMode"); await N.waitForTimeout(900);
  await N.tap("#addMode"); const s4 = await toScreen(N, 2000, 400); await N.touchscreen.tap(s4[0], s4[1]); await N.waitForTimeout(500);
  await N.tap(".pill-btn.accent"); await N.waitForTimeout(3500);
  doc = setupDoc();
  ok(doc.sheets[0].points.length === 4 && doc.updatedBy === "Jordan Lee", "Jordan adds L1-04 → shared to the job folder (last change by Jordan)");
  await D.goto(`${base}#/p/${pid}`); await waitText(D, ".toast", "Updated from the team setup", 15000);
  ok(await D.evaluate(async (sid) => (await Store.sheet(sid)).points.length === 4, sid), "Alex opens the project → gets her new point automatically");
  // both edit at the same time: Jordan adds a sheet, Alex renames the job; and the server rejects one write once (eTag conflict)
  await N.evaluate(async (pid) => {
    const img = await (await fetch("data/m102/plan-md.jpg")).blob(), th = await (await fetch("data/m102/thumb.jpg")).blob();
    await Store.saveSheet({ id: "jordan-sheet", projectId: pid, number: "M-102", name: "Level 2", prefix: "L2", w: 2400, h: 1600, mdW: 2400, planBlob: img, planMdBlob: img, thumbBlob: th, points: [{ id: "n1", label: "L2-01", x: 500, y: 500 }], heading: { mode: "travel", offset: 0 }, editedAt: Date.now(), created: Date.now() });
    await Shared.flushNow(pid).catch(() => {}); Shared.schedule(pid, 0); await new Promise((r) => setTimeout(r, 1500));
  }, pid);
  fail412 = 1;
  await D.evaluate(async (pid) => { const p = await Store.project(pid); await Store.saveProject({ ...p, address: "100 Main St", editedAt: Date.now() }); await Shared.publish(pid); }, pid);
  doc = setupDoc();
  ok(doc.sheets.some((s) => s.id === "jordan-sheet") && doc.project.address === "100 Main St", "two people editing at once: both changes kept (her new sheet + his address)");
  ok(fail412 === 0, "a write that collided (eTag) was retried after merging, not overwritten blind");
  ok(await D.evaluate(async () => !!(await Store.sheet("jordan-sheet"))), "Alex's phone picked up Jordan's new sheet while saving");

  console.log("\n=== Moving a dot that already has photos ===");
  await D.goto(`${base}#/p/${pid}/s/${sid}/edit`); await D.waitForSelector("#addMode"); await D.waitForTimeout(900);
  const before = await D.evaluate(async (sid) => (await Store.sheet(sid)).points[0], sid);
  const sc = await toScreen(D, before.x, before.y);
  await D.mouse.move(sc[0], sc[1]); await D.mouse.down(); await D.mouse.move(sc[0] + 80, sc[1] + 50, { steps: 8 }); await D.mouse.up();
  await D.waitForSelector(".sheet h2"); const askTxt = await D.text(".sheet");
  await D.screenshot({ path: `${OUT}/team-06-move-warning.png` });
  ok(askTxt.includes(`${before.label} already has photos`) && askTxt.includes("photos from 1 walk") && askTxt.includes("Add a new capture point here instead"), `dragging ${before.label} (has photos) asks: add a new dot instead, or move it`);
  await D.tap('.sheet [data-k="cancel"]'); await D.waitForTimeout(700);
  ok(await D.evaluate(async ([sid, x]) => (await Store.sheet(sid)).points[0].x === x, [sid, before.x]), "Cancel puts the dot back where it was");
  // drag again → "Add a new dot here instead" → tap Done right away → plan shows the new dot at the end, old dot unmoved
  const nBefore = await D.evaluate(async (sid) => (await Store.sheet(sid)).points.length, sid);
  await D.mouse.move(sc[0], sc[1]); await D.mouse.down(); await D.mouse.move(sc[0] + 90, sc[1] + 60, { steps: 8 }); await D.mouse.up();
  await D.waitForSelector('.sheet [data-k="new"]'); await D.waitForTimeout(450); await D.tap('.sheet [data-k="new"]');
  await D.waitForTimeout(50); await D.tap(".pill-btn.accent"); await D.waitForFunction((b) => location.hash === b, `#/p/${pid}/s/${sid}`);
  const after = await D.evaluate(async (sid) => (await Store.sheet(sid)).points, sid);
  ok(after.length === nBefore + 1 && after[0].x === before.x && after[after.length - 1].x !== before.x, "“Add a new dot here instead” → new dot added at the end of the route, the old dot keeps its spot and photos");
  await D.waitForSelector(".tool-title .t2");
  ok((await D.text(".tool-title .t2")).includes(`${after.length} capture points`), "tapping Done right away: the plan opens with every dot saved (no stale positions)");

  console.log("\n=== Opening a walk file for a job you haven't joined ===");
  const S = await person(browser, "TOKEN-SAM", { mobile: true });
  const zp = `${OUT}/team-walk.zip`; fs.writeFileSync(zp, zipIt.content);
  await S.goto(base); await S.waitForSelector("#joinJob"); await S.waitForTimeout(300);
  await S.tap("#menuBtn"); await S.waitForSelector("#mImport"); await S.waitForTimeout(400); await S.tap("#mImport"); await S.waitForSelector("#wfPick", { state: "attached" }); await S.setInputFiles("#wfPick", zp);
  await S.waitForSelector(".sheet h2"); ok((await S.text(".sheet")).includes("This walk is for Riverside Clinic (Job # 250134)"), "Sam opens Alex's walk file → “This walk is for Riverside Clinic (Job # 250134). Join that job?”");
  await S.screenshot({ path: `${OUT}/team-07-join-from-file.png` });
  await S.tap(".sheet .btn.primary"); await S.waitForFunction(() => /\?w=/.test(location.hash), null, { timeout: 30000 }); await S.waitForTimeout(500);
  const ss = await S.evaluate(async (pid) => { const ps = (await Store.projects()).filter((p) => !p.sample); const p = await Store.project(pid); return { n: ps.length, shared: !!(p && p.shared), sheets: p ? (await Store.sheets(pid)).length : 0 }; }, pid);
  ok(ss.n === 1 && ss.shared && ss.sheets === 2, "Sam joined the team setup (both sheets) and the walk landed in it — no stray copy");
  // capture screen shows the job loud and clear
  await S.goto(`${base}#/p/${pid}/s/${sid}`); await S.waitForTimeout(600); await S.tap("#moreBtn"); await S.waitForTimeout(450); await S.tap('[data-a="start"]');
  await S.waitForSelector(".mode-opt"); await S.waitForTimeout(450); await S.tap(".mode-more summary"); await S.waitForTimeout(250); await S.tap('[data-m="360"]'); await S.waitForSelector(".job-strip");
  await S.screenshot({ path: `${OUT}/team-08-capture-job.png` });
  ok((await S.text(".job-strip")).includes("Job 250134") && (await S.text(".job-strip")).includes("Riverside Clinic"), "walk screen shows “Job 250134 · Riverside Clinic” across the top");
  await S.goto(`${base}#/p/${pid}`); await S.waitForSelector("#delProj");
  ok((await S.text("#delProj")).includes("Remove project from this phone"), "shared project: “Remove from this phone” (team setup stays in OneDrive)");

  console.log("\n=== No Microsoft (old way): same job #, different setup ===");
  const L = await person(browser, "TOKEN-SAM", { mobile: true, noMs: true });
  await L.goto(base); await L.waitForSelector("#newProj");
  await L.evaluate(() => Store.saveProject({ id: "legacy1", name: "Riverside (mine)", short: "Riverside", address: "", job: "250134", gc: "" }));
  await L.reload(); await L.waitForSelector("#menuBtn"); await (await L.$("#menuBtn")).tap(); await L.waitForSelector("#mImport"); await L.waitForTimeout(400); await (await L.$("#mImport")).tap(); await L.waitForSelector("#wfPick", { state: "attached" }); await L.setInputFiles("#wfPick", zp);
  await L.waitForSelector(".sheet h2"); const lt = await L.text(".sheet");
  ok(lt.includes("You already have Riverside (mine) (Job # 250134)") && lt.includes("different setup"), "warns: you already have a project for job 250134, this walk is from a different setup");

  const errs = [...D.errs, ...N.errs, ...S.errs, ...L.errs];
  await browser.close();
  console.log(errs.length ? "ERRORS:\n" + errs.join("\n") : `\n${n} checks passed, no page errors`);
  if (errs.length) process.exit(1);
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
