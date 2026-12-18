// Direct OneDrive upload, against a fake Microsoft Graph (sign-in is stubbed with window.__msTest).
// usage: node e2e_onedrive.js <baseUrl> <outDir>
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path"), assert = require("assert"), { execSync } = require("child_process");
const [base, OUT] = [process.argv[2], process.argv[3]];
let n = 0; const ok = (c, m) => { assert(c, m); console.log("  ✓ " + m); n++; };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
// ---- fake Graph state
const items = new Map([["R", { id: "R", name: "root", children: [] }], ["F9", { id: "F9", name: "Riverside Walks", children: [] }],
  ["J1", { id: "J1", name: "250134 - Riverside Medical Office", children: [] }], ["J2", { id: "J2", name: "240099 - Hospital Reno", children: [] }]]);
const JOBS = "https://pcm.sharepoint.com/sites/Jobs/Shared%20Documents/Active/";
let nextId = 1; const uploads = new Map(); let failOnce = true, puts = 0; const searches = [];
const files = []; // {drive, parent, name, bytes}
function json(route, status, body) { return route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) }); }
async function graph(route) {
  const req = route.request(), url = new URL(req.url()), p = decodeURIComponent(url.pathname.replace("/v1.0", "")), m = req.method();
  if (m === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
  assert(req.headers()["authorization"] === "Bearer TEST-TOKEN", "graph called with the sign-in token");
  if (p === "/me/drive") return json(route, 200, { id: "D1", driveType: "business", quota: { remaining: 9e11 } });
  if (p === "/me/drive/root") return json(route, 200, { id: "R" });
  let mm;
  if ((mm = /^\/drives\/(\w+)\/items\/(\w+)\/children$/.exec(p))) {
    const parent = items.get(mm[2]);
    if (m === "GET") return json(route, 200, { value: parent.children.map((id) => ({ id, name: items.get(id).name, folder: {}, webUrl: "https://pcm.sharepoint.com/od/" + id })) });
    const body = JSON.parse(req.postData()); const id = "N" + nextId++;
    items.set(id, { id, name: body.name, children: [] }); parent.children.push(id);
    return json(route, 201, { id, name: body.name, folder: {}, webUrl: "https://pcm.sharepoint.com/od/" + id });
  }
  if ((mm = /^\/drives\/(\w+)\/items\/(\w+):\/(.+):\/createUploadSession$/.exec(p))) {
    const sid = "S" + nextId++; uploads.set(sid, { drive: mm[1], parent: mm[2], name: mm[3], chunks: [] });
    return json(route, 200, { uploadUrl: "https://pcm-my.sharepoint.com/upload/" + sid });
  }
  if (p === "/search/query") {
    const q = JSON.parse(req.postData()).requests[0].query.queryString; searches.push(q);
    const hit = (id, name) => ({ resource: { id, name, folder: {}, webUrl: JOBS + encodeURIComponent(name), parentReference: { driveId: "D3" } } });
    return json(route, 200, { value: [{ hitsContainers: [{ hits: [hit("J2", "240099 - Hospital Reno"), hit("J1", "250134 - Riverside Medical Office"), { resource: { id: "X", name: "Riverside schedule.xlsx", webUrl: JOBS + "x.xlsx", parentReference: { driveId: "D3" } } }] }] }] });
  }
  if ((mm = /^\/shares\/u!([\w-]+)\/driveItem$/.exec(p))) {
    const link = Buffer.from(mm[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString();
    if (!link.includes("sharepoint.com")) return json(route, 404, { error: { message: "not found" } });
    return json(route, 200, { id: "F9", name: "Riverside Walks", folder: {}, webUrl: "https://pcm.sharepoint.com/Riverside", parentReference: { driveId: "D2" } });
  }
  return json(route, 404, { error: { message: "unexpected " + m + " " + p } });
}
async function upload(route) {
  const req = route.request(); if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
  const sid = new URL(req.url()).pathname.split("/").pop(), u = uploads.get(sid);
  puts++;
  if (failOnce && puts === 2) { failOnce = false; return route.fulfill({ status: 503, headers: CORS, body: "busy" }); }
  const [, a, b, total] = /bytes (\d+)-(\d+)\/(\d+)/.exec(req.headers()["content-range"]).map(Number);
  const buf = req.postDataBuffer(); assert(buf.length === b - a + 1, "chunk length matches Content-Range");
  u.chunks.push({ a, buf });
  if (b + 1 < total) return json(route, 202, { nextExpectedRanges: [`${b + 1}-`] });
  const bytes = Buffer.concat(u.chunks.sort((x, y) => x.a - y.a).map((c) => c.buf));
  files.push({ drive: u.drive, parent: u.parent, name: u.name, bytes, chunks: u.chunks.length });
  return json(route, 201, { id: "FILE" + nextId++, name: u.name, webUrl: "https://pcm.sharepoint.com/od/file/" + u.name });
}
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => { window.__msTest = { token: "TEST-TOKEN", user: "afield@pcm.example" }; try { if (!localStorage.getItem("test-auto")) localStorage.setItem("sw-auto-upload", "0"); if (!localStorage.getItem("test-no-ms")) localStorage.setItem("sw-ms", JSON.stringify({ clientId: "11111111-2222-3333-4444-555555555555", tenantId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" })); } catch (e) {} });
  await ctx.route("https://graph.microsoft.com/**", graph);
  await ctx.route("https://pcm-my.sharepoint.com/upload/**", upload);
  const p = await ctx.newPage(); const errs = [];
  p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => { if (m.type() === "error" && !/404|503/.test(m.text())) errs.push(m.text()); });
  const tap = async (sel) => { const el = await p.waitForSelector(sel, { state: "visible" }); await el.tap(); };
  console.log("\n=== OneDrive upload ===");
  await p.goto(base); await p.waitForSelector("#newProj");
  const ids = await p.evaluate(async () => {
    const img = await (await fetch("data/m102/plan-md.jpg")).blob(), th = await (await fetch("data/m102/thumb.jpg")).blob();
    const pr = await Store.saveProject({ id: Store.uid(), name: "Riverside", short: "Riverside", address: "", job: "250134", gc: "" });
    const s = await Store.saveSheet({ id: Store.uid(), projectId: pr.id, number: "M-101", name: "Level 1", prefix: "L1", w: 2400, h: 1600, mdW: 2400, planBlob: img, planMdBlob: img, thumbBlob: th, points: [{ id: "pt0", label: "L1-01", x: 600, y: 700 }], heading: { mode: "travel", offset: 0 } });
    const t = Date.now();
    const w = await Store.saveWalk({ id: Store.uid(), sheetId: s.id, date: "2026-11-30", startedAt: t, endedAt: t, status: "done", mode: "360", taps: [{ pointId: "pt0", t }], log: [], cursor: 1, heading: { mode: "travel", offset: 0 } });
    const big = new Uint8Array(25 * 1024 * 1024); for (let i = 0; i < big.length; i += 4096) big[i] = i & 255; // a 25 MB "X4 original"
    const pano = await (await fetch("data/m101/2026-11-17/p01.jpg")).blob(), prev = await (await fetch("data/m101/2026-11-17/p01-prev.jpg")).blob();
    await Store.replaceShots(w.id, [{ id: Store.uid(), pointId: "pt0", kind: "360", blob: pano, previewBlob: prev, takenAt: t, originalBlob: new Blob([big], { type: "image/jpeg" }), originalName: "IMG_X4.jpg", originalType: "image/jpeg", originalSize: big.length }]);
    return { pid: pr.id, sid: s.id, wid: w.id };
  });
  console.log("New project setup → job folder (required)");
  await p.goto(base); await tap("#newProj"); await p.waitForSelector("#fName");
  await p.fill("#fName", "Riverside Clinic"); await p.waitForTimeout(450); await tap("#fSave");
  await p.waitForTimeout(400);
  ok(!!(await p.$("#fName")) , "job # is required — can't create the project without it");
  await p.fill("#fJob", "250134"); await tap("#fSave");
  await p.waitForSelector(".jf-item", { timeout: 10000 }); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/od-00-pick-job-folder.png` });
  ok((await p.textContent(".sheet h2")).includes("Pick the job folder"), "creating a project goes straight to “Pick the job folder”");
  ok(searches.some((q) => q.includes("250134") && q.includes("Riverside Clinic") && q.includes("IsContainer:true")), "searched OneDrive/Teams for the job # and name (folders only)");
  const listTxt = await p.$$eval(".jf-item", (els) => els.map((e) => e.textContent));
  ok(listTxt.length === 2 && listTxt[0].includes("250134 - Riverside Medical Office") && listTxt[0].includes("✓ Match") && listTxt[1].includes("Hospital Reno"), "matching job folder listed first with ✓ Match (files filtered out)");
  ok(listTxt[0].includes("Jobs › Active › 250134"), "shows where the folder lives (Jobs › Active › …)");
  await tap('.jf-item:nth-child(2)'); await p.waitForSelector(".jf-check.warn"); await p.screenshot({ path: `${OUT}/od-00b-sniff-warn.png` });
  ok((await p.textContent(".jf-check")).includes("doesn't look like Riverside Clinic (250134)") && (await p.textContent(".jf-check")).includes("Job # 250134 isn't in the folder name"), "wrong folder → sniff test warns and says why");
  await tap("#jfBack"); await p.waitForSelector(".jf-item"); await tap('.jf-item:nth-child(1)'); await p.waitForSelector(".jf-check.good");
  ok((await p.textContent(".jf-check")).includes("Looks right"), "right folder → “✓ Looks right”");
  await tap("#jfUse"); await p.waitForFunction(() => document.querySelector(".jf-check.good b") && document.querySelector(".jf-check.good b").textContent.includes("Job folder set"));
  ok(items.get("J1").children.some((id) => items.get(id).name === "SiteWalk 360"), "created “SiteWalk 360” inside the job folder");
  await tap(".sheet [data-close]"); await p.waitForTimeout(600); await p.screenshot({ path: `${OUT}/od-00c-project.png` });
  ok((await p.textContent(".jf-card")).includes("250134 - Riverside Medical Office") && (await p.textContent(".jf-card")).includes("✓ Matches job"), "project page shows the job folder with ✓ Matches job");
  console.log("Walks blocked until the job folder is set");
  await p.goto(`${base}#/p/${ids.pid}`); await p.waitForTimeout(600);
  ok((await p.textContent(".jf-card")).includes("Job folder required"), "project without a folder shows “Job folder required”");
  await p.goto(`${base}#/p/${ids.pid}/s/${ids.sid}`); await p.waitForTimeout(600); await tap("#moreBtn"); await p.waitForTimeout(450); await tap('[data-a="start"]');
  await p.waitForSelector(".jf-item"); await p.waitForTimeout(300);
  ok(!(await p.$(".mode-opt")) && (await p.textContent(".sheet h2")).includes("Pick the job folder"), "Start walk is blocked: asks for the job folder first");
  await tap('.jf-item:nth-child(2)'); await p.waitForSelector(".jf-check.warn"); await tap("#jfUse");
  await p.waitForFunction(() => document.querySelector(".jf-check.good b") && document.querySelector(".jf-check.good b").textContent.includes("Job folder set"));
  ok(await p.evaluate(async (id) => (await Store.project(id)).oneDrive.checked === false, ids.pid), "“Use it anyway” is allowed but recorded as confirmed by hand");
  await tap(".sheet [data-close]"); await p.waitForTimeout(500);
  await p.goto(`${base}#/p/${ids.pid}`); await p.waitForTimeout(500);
  ok((await p.textContent(".jf-card")).includes("⚠ Confirmed by hand"), "project page flags it: ⚠ Confirmed by hand");
  // switch to the right folder for the upload test
  await tap("#jfPick"); await p.waitForSelector(".jf-item"); await tap('.jf-item:nth-child(1)'); await p.waitForSelector(".jf-check.good"); await tap("#jfUse");
  await p.waitForFunction(() => document.querySelector(".jf-check.good b") && document.querySelector(".jf-check.good b").textContent.includes("Job folder set")); await tap(".sheet [data-close]");
  console.log("Upload into the job folder");
  await p.goto(`${base}#/p/${ids.pid}/s/${ids.sid}?w=${ids.wid}&backup=1`);
  await p.waitForSelector("#bkUp"); await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/od-01-dialog.png` });
  ok((await p.textContent("#bkUp")).includes("Save to OneDrive"), "save dialog's main button is “Save to OneDrive”");
  ok((await p.textContent(".dest-row")).includes("250134 - Riverside Medical Office › SiteWalk 360"), "shows where it goes: <job folder> › SiteWalk 360");
  ok((await p.textContent(".sheet")).includes("Signed in as afield@pcm.example"), "shows the signed-in work account");
  ok(!!(await p.$("#bkGo")), "“Save to Files instead” is still there as a fallback");
  await tap("#bkUp");
  await p.waitForFunction(() => document.querySelector(".sheet h2") && document.querySelector(".sheet h2").textContent.includes("Saved"), null, { timeout: 60000 });
  await p.screenshot({ path: `${OUT}/od-02-done.png` });
  const f = files[0];
  ok(f && f.drive === "D3" && items.get(f.parent).name === "SiteWalk 360" && items.get("J1").children.includes(f.parent), "uploaded into 250134 - Riverside Medical Office › SiteWalk 360");
  ok(f.chunks >= 3 && f.bytes.length > 25e6, `uploaded ${(f.bytes.length / 1e6).toFixed(1)} MB in ${f.chunks} pieces (10 MB each)`);
  ok(puts > f.chunks, "a piece that failed (server busy) was retried automatically");
  fs.writeFileSync(`${OUT}/od-uploaded.zip`, f.bytes);
  ok(execSync(`unzip -t ${OUT}/od-uploaded.zip`).toString().includes("No errors") && /originals\/L1-01-360\.jpg/.test(execSync(`unzip -l ${OUT}/od-uploaded.zip`).toString()), "file in OneDrive is a valid walk file with the full-size original inside");
  ok(/^250134_M-101_2026-11-30_with-originals_walk\.zip$/.test(f.name), "named " + f.name);
  ok((await p.textContent(".sheet")).includes("Saved") && !!(await p.$('.sheet a[href^="https://pcm.sharepoint.com/od/file/"]')), "done screen: “Uploaded … Open in OneDrive” link");
  const st = await p.evaluate(async (w) => { const x = await Store.walk(w); const s = await Store.rawShots(w); return [!!x.exportedAt, !!s[0].originalBlob]; }, ids.wid);
  ok(st[0] && !st[1], "walk marked backed up; X4 original cleared from the phone afterwards");
  await tap(".sheet [data-close]");
  console.log("Teams / SharePoint folder");
  await p.goto(`${base}#/p/${ids.pid}`); await tap("#jfPick"); await p.waitForSelector(".jf-item");
  await tap(".jf-paste summary"); await p.fill("#jfLink", "https://pcm.sharepoint.com/:f:/s/Riverside/EaBcD?e=xyz"); await p.waitForTimeout(300); await tap("#jfLinkGo");
  await p.waitForSelector(".jf-check"); ok((await p.textContent(".jf-check")).includes("Riverside Walks"), "pasted folder link is resolved and sniff-tested");
  await tap("#jfUse"); await p.waitForFunction(() => document.querySelector(".jf-check.good b") && document.querySelector(".jf-check.good b").textContent.includes("Job folder set")); await tap(".sheet [data-close]");
  await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/od-03-project-folder.png` });
  ok((await p.textContent(".jf-card")).includes("Riverside Walks"), "project now uses the pasted folder");
  await p.goto(`${base}#/p/${ids.pid}/s/${ids.sid}?w=${ids.wid}&backup=1`); await p.waitForSelector("#bkUp");
  ok((await p.textContent(".dest-row")).includes("Riverside Walks › SiteWalk 360"), "backup dialog now targets that folder's SiteWalk 360");
  await p.waitForTimeout(450); await tap("#bkUp");
  await p.waitForFunction(() => document.querySelector(".sheet h2") && document.querySelector(".sheet h2").textContent.includes("Saved"), null, { timeout: 60000 });
  ok(files[1] && files[1].drive === "D2" && items.get("F9").children.includes(files[1].parent), "second upload went into Riverside Walks › SiteWalk 360 (drive D2)");
  await p.goto(`${base}#/p/${ids.pid}`); await tap("#jfPick"); await p.waitForSelector(".jf-item");
  await tap(".jf-paste summary"); await p.fill("#jfLink", "https://example.com/not-a-folder"); await p.waitForTimeout(300); await tap("#jfLinkGo"); await p.waitForTimeout(800);
  ok((await p.textContent("#jfBody")).includes("Couldn't use that link"), "a bad link gets a clear message");
  await tap(".sheet > .btn[data-close]");
  console.log("Test without OneDrive (waiting on IT)");
  const t2 = await p.evaluate(async () => {
    const img = await (await fetch("data/m102/plan-md.jpg")).blob(), th = await (await fetch("data/m102/thumb.jpg")).blob();
    const pr = await Store.saveProject({ id: Store.uid(), name: "Office test", short: "Office test", address: "", job: "999", gc: "" });
    const s = await Store.saveSheet({ id: Store.uid(), projectId: pr.id, number: "A-1", name: "Office", prefix: "OF", w: 2400, h: 1600, mdW: 2400, planBlob: img, planMdBlob: img, thumbBlob: th, points: [{ id: "q0", label: "OF-01", x: 600, y: 700 }], heading: { mode: "travel", offset: 0 } });
    return { pid: pr.id, sid: s.id };
  });
  await p.goto(`${base}#/p/${t2.pid}/s/${t2.sid}`); await p.waitForTimeout(600); await tap("#moreBtn"); await p.waitForTimeout(450); await tap('[data-a="start"]');
  await p.waitForSelector("#jfSkip"); await p.waitForTimeout(300); await tap("#jfSkip");
  await p.waitForSelector(".mode-opt"); ok(true, "“Skip for now — test without OneDrive” → goes straight to the walk-mode chooser");
  await tap('[data-m="photo"]'); await p.waitForSelector(".job-strip"); ok(true, "photo walk starts with no job folder");
  const w2 = await p.evaluate(async (sid) => { const t = Date.now(); const w = await Store.saveWalk({ id: Store.uid(), sheetId: sid, date: "2026-11-30", startedAt: t, endedAt: t, status: "done", mode: "photo", taps: [], log: [], cursor: 0 }); const ph = await (await fetch("data/m102/thumb.jpg")).blob(); await Store.replaceShots(w.id, [{ id: Store.uid(), pointId: "q0", kind: "photo", blob: ph, previewBlob: ph, takenAt: t }]); return w.id; }, t2.sid);
  await p.goto(`${base}#/p/${t2.pid}/s/${t2.sid}?w=${w2}&backup=1`); await p.waitForSelector("#bkGo"); await p.waitForTimeout(400);
  ok(!(await p.$("#bkUp")) && !(await p.$("#bkFolder")) && (await p.textContent("#bkGo")).includes("Save walk file"), "backup for a test project = Save walk file (no OneDrive step)");
  await tap(".sheet [data-close]");
  await p.goto(`${base}#/p/${t2.pid}`); await p.waitForTimeout(500);
  ok((await p.textContent(".jf-card")).includes("Testing without OneDrive") && !!(await p.$("#jfPick")), "project page: “Testing without OneDrive” with Pick the job folder to switch later");
  console.log("Finished walks upload by themselves");
  await p.evaluate(() => { localStorage.setItem("test-auto", "1"); localStorage.setItem("sw-auto-upload", "1"); });
  const nFiles = files.length;
  const mkWalk = (date) => p.evaluate(async ([sid, date]) => { const t = Date.now(); const w = await Store.saveWalk({ id: Store.uid(), sheetId: sid, date, startedAt: t, endedAt: t, status: "done", mode: "photo", taps: [{ pointId: "pt0", t }], log: [], cursor: 1 });
    const ph = await (await fetch("data/m102/thumb.jpg")).blob(); await Store.replaceShots(w.id, [{ id: Store.uid(), pointId: "pt0", kind: "photo", blob: ph, previewBlob: ph, takenAt: t }]); return w.id; }, [ids.sid, date]);
  const wA = await mkWalk("2026-12-01");
  await p.goto(`${base}#/p/${ids.pid}/s/${ids.sid}?w=${wA}&backup=1`);
  for (let k = 0; k < 60 && !(await p.evaluate(async (w) => !!(await Store.walk(w)).exportedAt, wA)); k++) await p.waitForTimeout(500);
  ok(!(await p.$("#bkUp")) && files.length === nFiles + 1 && /2026-12-01_walk\.zip$/.test(files[files.length - 1].name), "walk finished → uploaded to the job folder by itself (no backup screen): " + files[files.length - 1].name);
  ok(await p.evaluate(async (w) => !!(await Store.walk(w)).exportedAt, wA), "…and marked backed up");
  await p.screenshot({ path: `${OUT}/od-04-auto.png` });
  const wB = await mkWalk("2026-12-02");
  await p.goto(`${base}#/`); await p.reload(); await p.waitForSelector("#newProj");
  for (let k = 0; k < 60 && !(await p.evaluate(async (w) => !!(await Store.walk(w)).exportedAt, wB)); k++) await p.waitForTimeout(500);
  ok(files.length === nFiles + 2, "a walk that wasn't backed up yet uploads when the app opens");
  await p.evaluate(() => localStorage.setItem("sw-auto-upload", "0"));
  console.log("About screen");
  await p.goto(`${base}#/settings`); await p.waitForSelector("#msTest");
  ok((await p.textContent("#app")).includes("Signed in to Microsoft as afield@pcm.example"), "Settings shows the Microsoft account");
  await tap("#msTest"); await p.waitForFunction(() => document.getElementById("msTestMsg").textContent.includes("Connected"));
  ok(true, "Test connection → “Connected to your OneDrive”");
  // not set up yet → shows setup fields with the redirect URI
  await p.evaluate(() => { localStorage.setItem("test-no-ms", "1"); localStorage.removeItem("sw-ms"); }); await p.goto(`${base}#/settings`); await p.reload(); await p.waitForSelector("#msClient");
  ok((await p.textContent("#app")).includes("Redirect URI to register"), "not set up: About asks for the two IDs and shows the redirect URI");
  await p.goto(`${base}#/p/${ids.pid}/s/${ids.sid}?w=${ids.wid}&backup=1`); await p.waitForSelector("#bkGo");
  ok(!(await p.$("#bkUp")) && (await p.textContent("#bkGo")).includes("Save walk file"), "without Microsoft set up, it falls back to Save walk file");
  await browser.close();
  console.log(errs.length ? "ERRORS:\n" + errs.join("\n") : `\n${n} checks passed, no page errors`);
  if (errs.length) process.exit(1);
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
