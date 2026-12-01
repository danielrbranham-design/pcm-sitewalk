// Team sync test: two browsers against devserver.mjs (real Pages Function code + in-memory R2).
// usage: node e2e_sync.js http://localhost:8772/ <outDir>
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path"), assert = require("assert");
const [base, OUT] = [process.argv[2], process.argv[3]];
const T = path.join(__dirname, "testset"), log = JSON.parse(fs.readFileSync(path.join(T, "taplog.json")));
let n = 0; const ok = (c, m) => { assert(c, m); console.log("  ✓ " + m); n++; };
(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
  const errs = [];
  const mk = async () => { const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); const p = await c.newPage(); p.on("pageerror", (e) => errs.push(e.message)); return [c, p]; };
  console.log("\n=== Team sync ===");
  const [cA, A] = await mk();
  await A.goto(base); await A.waitForSelector("#newProj");
  await A.waitForFunction(() => window.Sync && Sync.enabled);
  ok((await A.textContent(".sync-chip")).match(/Synced|Syncing/), "sync detected: " + (await A.textContent(".sync-chip")).trim());
  const ids = await A.evaluate(async (taps) => {
    const img = await (await fetch("data/m102/plan-md.jpg")).blob(), th = await (await fetch("data/m102/thumb.jpg")).blob();
    const p = await Store.saveProject({ id: Store.uid(), name: "Sync Test Job", short: "Sync Test", address: "", job: "1", gc: "" });
    const pts = [0, 1, 2].map((i) => ({ id: "pt0" + (i + 1), label: "S-0" + (i + 1), x: 400 + i * 500, y: 800 }));
    const s = await Store.saveSheet({ id: Store.uid(), projectId: p.id, number: "M-1", name: "Sync sheet", prefix: "S", w: 2400, h: 1600, mdW: 2400, planBlob: img, planMdBlob: img, thumbBlob: th, points: pts, heading: { mode: "travel", offset: 0 } });
    const w = await Store.saveWalk({ id: Store.uid(), sheetId: s.id, date: "2026-11-17", startedAt: taps[0].t, status: "done", taps: taps.slice(0, 3), log: [], cursor: 3, heading: { mode: "travel", offset: 0 } });
    return { pid: p.id, sid: s.id, wid: w.id };
  }, log.taps);
  await A.goto(`${base}#/p/${ids.pid}/s/${ids.sid}/import/${ids.wid}`); await A.waitForSelector("#pick", { state: "attached" });
  const files = fs.readdirSync(path.join(T, "exif")).sort().slice(0, 3).map((f) => path.join(T, "exif", f));
  await A.setInputFiles("#pick", files); await A.waitForSelector("#save", { timeout: 60000 });
  ok(/3\s*placed/.test(await A.textContent(".review-sum")), "3 photos matched");
  await A.click("#save"); await A.waitForSelector(".chip");
  await A.waitForFunction(() => Sync.pending === 0 && Sync.state === "idle", null, { timeout: 30000 });
  const list = await A.evaluate(() => fetch("api/list").then((r) => r.json()));
  const rw = list.walks.find((w) => w.id === ids.wid);
  ok(list.projects.length === 1 && list.sheets.length === 1 && rw && rw.shots.length === 3 && rw.shots.every((s) => s.remote.full && s.remote.prev), "server has project, sheet, walk + 3 photos (full + preview)");
  ok(list.sheets[0].remote && list.sheets[0].remote.plan && !("planBlob" in list.sheets[0]), "drawing uploaded as files, not inlined in metadata");
  ok(rw.updatedBy === "pm@example.com", "change stamped with the Access user email");

  console.log("Offline queue resumes");
  await cA.setOffline(true);
  await A.evaluate(async (wid) => { const s = (await Store.rawShots(wid))[0]; await Store.patchShot(s.id, { align: 123 }); await Sync.flush(); }, ids.wid);
  const st = await A.evaluate(() => [Sync.pending, Sync.state]);
  ok(st[0] >= 1 && st[1] === "offline", `offline: change queued (${st[0]} waiting, state ${st[1]})`);
  await A.screenshot({ path: `${OUT}/sync-A-offline.png` });
  await cA.setOffline(false);
  await A.waitForFunction(() => Sync.pending === 0 && Sync.state === "idle", null, { timeout: 30000 });
  const l2 = await A.evaluate(() => fetch("api/list").then((r) => r.json()));
  ok(l2.walks[0].shots.some((s) => s.align === 123), "back online: queued change uploaded automatically");

  console.log("Second phone sees it");
  const [cB, B] = await mk();
  await B.goto(base); await B.waitForSelector("#newProj");
  await B.waitForSelector(`a.card[href="#/p/${ids.pid}"]`, { timeout: 15000 });
  ok(true, "project appears on a second device after pull");
  await B.goto(`${base}#/p/${ids.pid}/s/${ids.sid}`); await B.waitForTimeout(1500);
  await B.screenshot({ path: `${OUT}/sync-B-sheet.png` });
  ok((await B.textContent(".hint-card")).includes("3 of 3 capture points have photos"), "sheet shows 3 photos on device B");
  await B.goto(`${base}#/p/${ids.pid}/s/${ids.sid}/v/${ids.wid}/pt01`); await B.waitForTimeout(3500);
  await B.screenshot({ path: `${OUT}/sync-B-viewer.png` });
  const loaded = await B.evaluate(() => !!document.querySelector(".pano-preview.gone"));
  ok(loaded, "device B opens the 360 streamed from the server (api/file)");
  await browser.close();
  console.log(errs.length ? "ERRORS:\n" + errs.join("\n") : `\n${n} checks passed, no page errors`);
  if (errs.length) process.exit(1);
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
