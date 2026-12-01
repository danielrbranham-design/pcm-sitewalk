// Originals + OneDrive backup workflow. usage: node e2e_backup.js <baseUrl> <outDir>
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path"), assert = require("assert"), { execSync } = require("child_process");
const [base, OUT] = [process.argv[2], process.argv[3]];
const T = path.join(__dirname, "testset");
let n = 0; const ok = (c, m) => { assert(c, m); console.log("  ✓ " + m); n++; };
(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, acceptDownloads: true });
  const p = await ctx.newPage(); const errs = [];
  p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) errs.push(m.text()); });
  const tap = async (sel, pg) => { const el = await (pg || p).waitForSelector(sel, { state: "visible" }); await el.tap(); };
  const confirm = async () => { await p.waitForSelector('[data-v="1"]'); await p.waitForTimeout(450); await tap('[data-v="1"]'); };
  const shot = (nm) => p.screenshot({ path: `${OUT}/bk-${nm}.png` });
  const ev = (fn, a) => p.evaluate(fn, a);
  console.log("\n=== Originals + backup ===");
  await p.goto(base); await p.waitForSelector("#newProj");
  ok(!(await p.$("#openWalk")), "home screen is just Join a job / New project (walk files open from the menu)");
  ok(await ev(() => !Store.keepOriginals()), "full-size originals are OFF by default (viewing copies only)");
  await ev(() => Store.setKeepOriginals(true)); // the rest of this test covers the workflow with the setting turned on
  const ids = await ev(async () => {
    const img = await (await fetch("data/m102/plan-md.jpg")).blob(), th = await (await fetch("data/m102/thumb.jpg")).blob();
    const pr = await Store.saveProject({ id: Store.uid(), name: "TWG", short: "TWG", address: "", job: "250134", gc: "" });
    const pts = [0, 1].map((i) => ({ id: "pt" + i, label: "L1-0" + (i + 1), x: 500 + i * 800, y: 700 }));
    const s = await Store.saveSheet({ id: Store.uid(), projectId: pr.id, number: "M-101", name: "Level 1", prefix: "L1", w: 2400, h: 1600, mdW: 2400, planBlob: img, planMdBlob: img, thumbBlob: th, points: pts, heading: { mode: "travel", offset: 0 } });
    return { pid: pr.id, sid: s.id };
  });
  const sheetUrl = `${base}#/p/${ids.pid}/s/${ids.sid}`;
  // --- iPhone photo walk; end → backup prompt appears by itself
  await p.goto(sheetUrl); await tap("#startWalk"); await p.waitForSelector(".mode-opt"); await p.waitForTimeout(450); await tap('[data-m="photo"]');
  await p.waitForSelector("#here");
  await p.setInputFiles("#cam", path.join(T, "phone3.jpg")); await p.waitForFunction(() => document.querySelectorAll(".cap-thumb").length === 1);
  const wid = p.url().split("/walk/")[1];
  const o = await ev(async (w) => (await Store.rawShots(w)).map((s) => [s.originalSize, s.originalBlob && s.originalBlob.size, s.blob.size]), wid);
  const origBytes = fs.statSync(path.join(T, "phone3.jpg")).size;
  ok(o[0][0] === origBytes && o[0][1] === origBytes, `iPhone photo: untouched original kept (${origBytes} bytes) next to the viewing copy (${o[0][2]} bytes)`);
  await tap("#end"); await confirm();
  await p.waitForSelector("#bkGo", { timeout: 10000 }); await p.waitForTimeout(500); await shot("01-backup-prompt");
  ok((await p.textContent(".sheet h2")).includes("Last step: save this walk"), "ending a walk pops up “Last step: save this walk”");
  ok(await p.isChecked("#incOrig"), "“Include full-size originals” is on by default");
  ok(/without:/.test(await p.textContent(".check-row")), "shows file size with and without originals");
  // choose Later → warnings appear
  await tap(".sheet [data-close]"); await p.waitForTimeout(400);
  await p.waitForFunction(() => { const b = document.querySelector(".save-light"); return b && !b.hidden && b.classList.contains("wait") && b.textContent.trim() === "1"; }, null, { timeout: 10000 });
  ok(!(await p.$(".chip .unsaved")) && !(await p.$(".backup-warn")), "skipped saving → one amber cloud light with “1” in the header (no scattered “!” or banners)");
  await shot("02-not-backed-up");
  await p.goto(base); await p.waitForTimeout(800);
  await p.waitForFunction(() => { const b = document.querySelector(".save-light"); return b && !b.hidden && b.classList.contains("wait"); }, null, { timeout: 10000 });
  ok(true, "home screen shows the same light");
  // back up now (with originals)
  await tap(".save-light"); await p.waitForSelector(".sheet .jf-item"); await shot("02b-light-panel");
  ok((await p.textContent(".sheet")).includes("1 walk is only on this phone"), "tapping the light lists the walk that isn't saved");
  await tap(".sheet .jf-item"); await p.waitForSelector("#bkGo"); await p.waitForTimeout(450);
  const [dl] = await Promise.all([p.waitForEvent("download"), tap("#bkGo")]);
  const zp = path.join(OUT, "bk-walk.zip"); await dl.saveAs(zp);
  await p.waitForFunction(() => document.querySelector(".sheet h2") && document.querySelector(".sheet h2").textContent.includes("Saved")); await shot("03-backed-up");
  ok(/_with-originals_walk\.zip$/.test(dl.suggestedFilename()) && dl.suggestedFilename().startsWith("250134_"), "file name says job, sheet, date, with-originals: " + dl.suggestedFilename());
  const listing = execSync(`unzip -l ${zp}`).toString();
  ok(/originals\/L1-01-phone-/.test(listing) && execSync(`unzip -t ${zp}`).toString().includes("No errors"), "walk file contains originals/ and passes a standard zip check");
  execSync(`rm -rf ${OUT}/bkx && mkdir -p ${OUT}/bkx && cd ${OUT}/bkx && unzip -q ${zp}`);
  const of = fs.readdirSync(`${OUT}/bkx/originals`)[0];
  ok(Buffer.compare(fs.readFileSync(`${OUT}/bkx/originals/${of}`), fs.readFileSync(path.join(T, "phone3.jpg"))) === 0, "original inside the walk file is byte-for-byte the camera file");
  await tap(".sheet [data-close]"); await p.waitForTimeout(400);
  await p.waitForFunction(() => { const b = document.querySelector(".save-light"); return b && b.classList.contains("ok"); }, null, { timeout: 10000 });
  ok(true, "after saving, the light turns green");
  // viewer: save original
  await p.goto(`${sheetUrl}/v/${wid}/pt0`); await p.waitForSelector(".g-orig:not([hidden])");
  const [dl2] = await Promise.all([p.waitForEvent("download"), tap(".g-orig")]);
  const op = path.join(OUT, "bk-orig.jpg"); await dl2.saveAs(op);
  ok(fs.statSync(op).size === origBytes, "viewer “Save full-size original” gives the untouched file");
  // --- X4 import keeps the 72 MP original
  console.log("X4 import");
  const w2 = await ev(async (sid) => { const sheet = await Store.rawSheet(sid); const t = Date.now() - 3600e3; return (await Store.saveWalk({ id: Store.uid(), sheetId: sid, date: "2026-11-29", startedAt: t, endedAt: t + 1000, status: "done", mode: "360", taps: [{ pointId: sheet.points[0].id, t }], log: [], cursor: 0, heading: { mode: "travel", offset: 0 } })).id; }, ids.sid);
  await p.goto(`${sheetUrl}/import/${w2}`); await p.waitForSelector("#pick", { state: "attached" });
  await p.setInputFiles("#pick", [path.join(T, "big-11904x5952.jpg")]); await p.waitForSelector("#save", { timeout: 60000 });
  await tap("#save");
  await p.waitForSelector("#bkGo", { timeout: 10000 });
  ok((await p.textContent(".sheet h2")).includes("Last step"), "saving imported X4 photos also pops up the backup step");
  const bigBytes = fs.statSync(path.join(T, "big-11904x5952.jpg")).size;
  const o2 = await ev(async (w) => (await Store.rawShots(w)).map((s) => [s.originalBlob && s.originalBlob.size, s.blob.size]), w2);
  ok(o2[0][0] === bigBytes && o2[0][1] < bigBytes, `X4: 72 MP original kept (${(bigBytes / 1e6).toFixed(1)} MB) + viewing copy (${(o2[0][1] / 1e6).toFixed(1)} MB)`);
  await p.waitForTimeout(450);
  const [dl3] = await Promise.all([p.waitForEvent("download"), tap("#bkGo")]);
  const zp2 = path.join(OUT, "bk-walk-x4.zip"); await dl3.saveAs(zp2);
  ok(fs.statSync(zp2).size > bigBytes, `X4 walk file includes the original (${(fs.statSync(zp2).size / 1e6).toFixed(1)} MB)`);
  await p.waitForSelector(".sheet h2:has-text('Saved')");
  ok((await p.textContent(".sheet")).includes("delete this walk's X4 photos"), "after backup: tells you it's safe to delete the X4 photos from Photos");
  ok((await p.textContent(".sheet")).includes("Phone space freed"), "after saving with originals: says the X4 original was removed from the phone");
  const o3 = await ev(async (w) => (await Store.rawShots(w)).map((s) => [!!s.originalBlob, !!s.blob]), w2);
  ok(o3[0][0] === false && o3[0][1] === true, "X4 original auto-removed from the phone; viewing photo stays");
  const ph = await ev(async (w) => (await Store.rawShots(w)).map((s) => !!s.originalBlob), wid);
  ok(ph.every(Boolean), "iPhone-photo originals are kept (small, and the app is their only copy besides OneDrive)");
  await tap(".sheet [data-close]");
  // --- fresh phone opens the walk file: originals come along
  console.log("Open on another phone");
  const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); const p2 = await c2.newPage(); p2.on("pageerror", (e) => errs.push(e.message));
  await p2.goto(base); await p2.waitForSelector("#menuBtn"); await (await p2.$("#menuBtn")).tap(); await p2.waitForSelector("#mImport"); await p2.waitForTimeout(400); await (await p2.$("#mImport")).tap(); await p2.waitForSelector("#wfPick", { state: "attached" });
  await p2.waitForSelector("#wfPick", { state: "attached" });
  ok((await p2.textContent(".sheet")).includes("OneDrive"), "“Open a walk file” explains where to find it (OneDrive → job folder)");
  await p2.setInputFiles("#wfPick", zp2); await p2.waitForSelector(".chip", { timeout: 30000 }); await p2.waitForTimeout(600);
  const got = await p2.evaluate(async (w) => (await Store.rawShots(w)).map((s) => s.originalBlob && s.originalBlob.size), w2);
  ok(!got[0], "other phone does NOT store the 72 MP X4 original (it stays in the OneDrive file)");
  ok(await p2.evaluate(async (w) => { const x = await Store.walk(w); return Store.backedUp(x, 1) === true; }, w2), "a walk opened from a saved walk file counts as saved");
  await c2.close();
  // --- free up space
  console.log("Free up space");
  await p.goto(`${sheetUrl}?w=${w2}`); await p.waitForTimeout(600); await tap("#moreBtn"); await p.waitForTimeout(450);
  ok(!!(await p.$('[data-a="droporig"]')) && !!(await p.$('[data-a="removewalk"]')), "backed-up walk offers “remove originals” and “remove walk from this phone”");
  await tap('[data-a="droporig"]'); await confirm(); await p.waitForTimeout(400);
  const after = await ev(async (w) => (await Store.rawShots(w)).map((s) => [!!s.originalBlob, !!s.blob]), w2);
  ok(after[0][0] === false && after[0][1] === true, "remove originals: viewing photo stays, original gone from phone");
  // a walk that is NOT backed up can't be removed by accident
  const w3 = await ev(async (sid) => { const t = Date.now(); const w = await Store.saveWalk({ id: Store.uid(), sheetId: sid, date: "2026-11-28", startedAt: t, endedAt: t, status: "done", mode: "photo", taps: [], log: [], cursor: 0, heading: { mode: "travel", offset: 0 } }); const b = await (await fetch("data/m102/thumb.jpg")).blob(); await Store.replaceShots(w.id, [{ id: Store.uid(), pointId: "pt0", kind: "photo", blob: b, previewBlob: b, w: 720, h: 480, takenAt: t }]); return w.id; }, ids.sid);
  await p.goto(`${sheetUrl}?w=${w3}`); await p.waitForTimeout(600); await tap("#moreBtn"); await p.waitForTimeout(450);
  ok(!(await p.$('[data-a="removewalk"]')), "a walk that isn't backed up has no “remove from phone” option");
  await tap(".sheet [data-close]");
  // --- setting: keep originals off
  await p.goto(`${base}#/settings`); await p.waitForSelector("#keepOrig"); await tap("#keepOrig");
  ok(await ev(() => !Store.keepOriginals()), "Settings: “Keep full-size originals” can be turned off");
  await p.goto(sheetUrl); await p.waitForTimeout(500); await tap("#startWalk"); await p.waitForSelector(".mode-opt"); await p.waitForTimeout(450); await tap('[data-m="photo"]');
  await p.waitForSelector("#here"); await p.setInputFiles("#cam", path.join(T, "phone1.jpg")); await p.waitForFunction(() => document.querySelectorAll(".cap-thumb").length === 1);
  const w4 = p.url().split("/walk/")[1];
  ok(await ev(async (w) => (await Store.rawShots(w)).every((s) => !s.originalBlob), w4), "with the setting off, new photos keep only the viewing copy");
  await browser.close();
  console.log(errs.length ? "ERRORS:\n" + errs.join("\n") : `\n${n} checks passed, no page errors`);
  if (errs.length) process.exit(1);
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
