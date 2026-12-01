// End-to-end test of the Capture Points workflow in headless Chromium.
// usage: node e2e.js <baseUrl> <outDir> <width> <height>
//   Needs tools/testset (python3 make_testset.py) and a server (node devserver.mjs 8771 --no-api).
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path"), assert = require("assert");
const [base, OUT, Wd, Ht] = [process.argv[2], process.argv[3], +process.argv[4] || 390, +process.argv[5] || 844];
const T = path.join(__dirname, "testset"), log = JSON.parse(fs.readFileSync(path.join(T, "taplog.json")));
const mobile = Wd < 800, tag = mobile ? "m" : "d";
let n = 0; const ok = (c, m) => { assert(c, m); console.log("  ✓ " + m); n++; };
(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
  const ctx = await browser.newContext({ viewport: { width: Wd, height: Ht }, hasTouch: mobile, isMobile: mobile, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push("PAGEERROR " + e.message));
  p.on("console", (m) => { if (m.type() === "error" && !/404|ERR_INTERNET_DISCONNECTED|ERR_FAILED/.test(m.text())) errs.push(m.text()); });
  const shot = (name) => p.screenshot({ path: `${OUT}/${tag}-${name}.png` });
  const tap = async (sel) => { const el = await p.waitForSelector(sel, { state: "visible" }); if (mobile) await el.tap(); else await el.click(); };
  const tapXY = async (x, y) => { if (mobile) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y); };
  const ev = (fn, arg) => p.evaluate(fn, arg);
  const toScreen = (x, y) => ev(([x, y]) => { const st = document.querySelector(".plan-stage"); const l = st.querySelector(".plan-layer"); const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px.*scale\(([\d.e-]+)\)/.exec(l.style.transform); const r = st.getBoundingClientRect(); return [r.left + +m[1] + x * +m[3], r.top + +m[2] + y * +m[3]]; }, [x, y]);

  console.log(`\n=== E2E ${Wd}x${Ht} ===`);
  await p.goto(base); await p.waitForSelector("#newProj"); await shot("01-home");

  console.log("Project + drawing (2-page PDF)");
  await tap("#newProj");
  await p.fill("#fName", "Test Clinic"); await p.fill("#fJob", "26-999");
  await tap("#fSave"); await p.waitForSelector("#addDwg", { state: "attached" });
  await p.setInputFiles("#addDwg", path.join(T, "drawings.pdf"));
  await p.waitForSelector("#dwgSave", { timeout: 60000 }); await shot("02-add-drawing");
  const rows = await p.$$(".pg-row"); ok(rows.length === 2, "PDF split into 2 sheets");
  await p.fill('[data-k="number"][data-i="0"]', "M-101"); await p.fill('[data-k="name"][data-i="0"]', "Level 1 HVAC"); await p.fill('[data-k="prefix"][data-i="0"]', "L1");
  ok((await p.$$('select[data-k="scale"]')).length === 2, "each PDF page asks for its scale (read off the drawing when printed on it)");
  await p.selectOption('[data-k="scale"][data-i="0"]', { label: '1/8" = 1\'-0"' });
  await tap("#dwgSave"); await p.waitForTimeout(800);
  ok((await p.$$(".row-card")).length === 2, "project shows 2 sheets");
  const scl = await ev(async () => { const s = (await Store._all("sheets")).find((x) => x.number === "M-101"); return s && [s.pxPerIn, s.scale && s.scale.pxPerM, s.w]; });
  ok(scl && Math.abs(scl[0] - scl[2] / 24) < 1 && Math.abs(scl[1] - scl[0] / 2.4384) < 0.5, `scale saved: ${scl && scl[0].toFixed(0)} px per paper inch, 1/8" = 1'-0" → ${scl && scl[1].toFixed(1)} px per meter`); await shot("03-project");
  const sheetHref = await p.$eval(".row-card", (a) => a.getAttribute("href"));
  const [pid, sid] = [sheetHref.split("/")[2], sheetHref.split("/")[4]];

  console.log("Points editor: add 25, drag, reorder");
  await p.goto(base + sheetHref + "/edit"); await p.waitForSelector("#addMode"); await p.waitForTimeout(800);
  const sheetWH = await ev((id) => Store.rawSheet(id).then((s) => [s.w, s.h]), sid);
  for (let i = 0; i < 25; i++) {
    const col = i % 5, row = Math.floor(i / 5);
    const [sx, sy] = await toScreen(sheetWH[0] * (0.12 + col * 0.17), sheetWH[1] * (0.15 + row * 0.15));
    await tapXY(sx, sy); await p.waitForTimeout(60);
  }
  await p.waitForTimeout(500);
  let raw = await ev((id) => Store.rawSheet(id), sid);
  console.log("    points:", raw.points.length);
  ok(raw.points.length === 25 && raw.points[0].label === "L1-01" && raw.points[24].label === "L1-25", "25 points auto-labelled L1-01…L1-25");
  await shot("04-editor");
  // drag L1-25 (currently selected, last tapped)
  const last = raw.points[24];
  const scr = await ev(([x, y]) => { const st = document.querySelector(".plan-stage"); const l = st.querySelector(".plan-layer"); const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px.*scale\(([\d.]+)\)/.exec(l.style.transform); const r = st.getBoundingClientRect(); return [r.left + +m[1] + x * +m[3], r.top + +m[2] + y * +m[3]]; }, [last.x, last.y]);
  await tap("#addMode"); // turn off add mode
  if (!mobile) { await p.mouse.move(scr[0], scr[1]); await p.mouse.down(); await p.mouse.move(scr[0] + 60, scr[1] + 40, { steps: 8 }); await p.mouse.up(); }
  else { const cdp = await ctx.newCDPSession(p); const tp = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    await tp("touchStart", scr[0], scr[1]); for (let k = 1; k <= 8; k++) await tp("touchMove", scr[0] + k * 7.5, scr[1] + k * 5); await tp("touchEnd"); }
  await p.waitForTimeout(700);
  raw = await ev((id) => Store.rawSheet(id), sid);
  ok(raw.points[24].x > last.x + 20, `drag moved L1-25 (${last.x} → ${raw.points[24].x})`);
  await tap("#pUp"); await p.waitForTimeout(600);
  raw = await ev((id) => Store.rawSheet(id), sid);
  ok(raw.points[23].label === "L1-25" && raw.points[24].label === "L1-24", "“Earlier” reorders walk order");
  await tap("#pDn"); await p.waitForTimeout(600);
  raw = await ev((id) => Store.rawSheet(id), sid);
  ok(raw.points[24].label === "L1-25", "“Later” restores order");

  console.log("Field capture: taps, skip, back, out-of-order, offline, reload");
  await p.goto(base + sheetHref); await p.waitForSelector("#startWalk"); await shot("05-sheet-empty");
  await tap("#startWalk"); await p.waitForSelector(".mode-opt"); await p.waitForTimeout(450); await tap(".mode-more summary"); await p.waitForTimeout(250); await tap('[data-m="360"]'); await p.waitForSelector("#here"); await p.waitForTimeout(800);
  await ctx.setOffline(true);
  ok((await p.textContent("#here")).includes("I'm at L1-01"), "big button shows L1-01");
  await tap("#here"); await p.waitForTimeout(150); await tap("#here"); await p.waitForTimeout(150);
  ok((await p.textContent("#here")).includes("L1-03"), "advanced to L1-03 after two taps (offline)");
  await tap("#skip"); await p.waitForTimeout(150);
  ok((await p.textContent("#here")).includes("L1-04"), "skip → L1-04");
  await tap("#back"); await p.waitForTimeout(150);
  ok((await p.textContent("#here")).includes("L1-03"), "back → L1-03");
  await tap("#here"); await p.waitForTimeout(200); await shot("06-capture");
  const wid = p.url().split("/walk/")[1];
  await p.reload(); await p.waitForSelector("#here"); await p.waitForTimeout(500);
  ok((await p.textContent("#here")).includes("L1-04") && (await p.textContent("#sub")).includes("3 of 25"), "reload mid-walk (offline) resumes at L1-04 with 3 logged");
  await ctx.setOffline(false);
  // out-of-order via plan: tap L1-10 point on the map
  let w = await ev((id) => Store.walk(id), wid);
  ok(w.taps.length === 3 && w.log.some((l) => l.type === "skip"), "taps + skip persisted in IndexedDB");
  await tap("#zFit"); await p.waitForTimeout(600);
  const p10 = raw.points[9];
  const s10 = await ev(([x, y]) => { const st = document.querySelector(".plan-stage"); const l = st.querySelector(".plan-layer"); const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px.*scale\(([\d.]+)\)/.exec(l.style.transform); const r = st.getBoundingClientRect(); return [r.left + +m[1] + x * +m[3], r.top + +m[2] + y * +m[3]]; }, [p10.x, p10.y]);
  await tapXY(s10[0], s10[1]); await p.waitForSelector('[data-a="log"]'); await shot("07-out-of-order");
  await tap('[data-a="log"]'); await p.waitForTimeout(300);
  w = await ev((id) => Store.walk(id), wid);
  ok(w.taps[w.taps.length - 1].pointId === p10.id && (await p.textContent("#here")).includes("L1-11"), "out-of-order log of L1-10, next is L1-11");
  // replace the tap log with the synthetic field log (same times the test photos were "taken")
  await ev(async ([wid, map]) => { const w = await Store.walk(wid); const sheet = await Store.rawSheet(w.sheetId); w.taps = map.map((t) => ({ pointId: sheet.points[+t.pointId.slice(2) - 1].id, t: t.t })); w.log = w.taps.map((t) => ({ type: "tap", ...t })); w.cursor = 25; w.date = "2026-11-17"; await Store.saveWalk(w, true); }, [wid, log.taps]);
  await p.reload(); await p.waitForSelector("#end");
  await tap("#end"); await p.waitForSelector('[data-v="1"]'); await tap('[data-v="1"]');
  await p.waitForSelector("#pick", { state: "attached" }); await shot("08-import");

  console.log("Import: 25 EXIF photos (+47 s camera clock, 1 skipped point, 1 extra) + 1 non-360");
  const files = fs.readdirSync(path.join(T, "exif")).map((f) => path.join(T, "exif", f)).concat([path.join(T, "not360.jpg")]);
  await p.setInputFiles("#pick", files);
  await p.waitForSelector("#save", { timeout: 120000 }); await p.waitForTimeout(300); await shot("09-review");
  const sum = await p.textContent(".review-sum");
  ok(/24\s*placed/.test(sum), "24 placed");
  ok(/1\s*skipped capture point/.test(sum), "1 skipped capture point flagged");
  ok(/1\s*extra photo/.test(sum), "1 extra photo flagged");
  ok(!/check time/.test(sum), "no low-confidence flags");
  const offTxt = await p.textContent(".off-row .val"); const off0 = +(/(\d+) s ahead/.exec(offTxt) || [0, -99])[1];
  ok(Math.abs(off0 - 47) <= 5, "camera clock offset shown: " + offTxt.trim() + " (true 47 s)");
  ok((await p.textContent(".notice")).includes("not360.jpg"), "non-2:1 image rejected with message");
  // manual offset adjust re-runs the match
  await tap('[data-o="10"]'); await p.waitForTimeout(300);
  ok(new RegExp(`${off0 + 10} s ahead`).test(await p.textContent(".off-row .val")), "manual +10 s adjust: " + (await p.textContent(".off-row .val")).trim());
  await tap("#auto"); await p.waitForTimeout(300);
  // reassign: move the extra photo onto the skipped point, then remove it again
  await tap(".extras .rv-thumb"); await tap(`.rv-row[data-p="${raw.points[8].id}"]`); await p.waitForTimeout(200);
  ok(/25\s*placed/.test(await p.textContent(".review-sum")), "tap-to-reassign: extra moved onto L1-09 (25 placed)");
  await tap(`[data-rm="${raw.points[8].id}"]`); await p.waitForTimeout(200);
  ok(/24\s*placed/.test(await p.textContent(".review-sum")), "remove sends it back to extras");
  await tap("#save"); await p.waitForSelector(".chip", { timeout: 30000 }); await p.waitForTimeout(800); await shot("10-sheet-with-photos");
  const shots = await ev((id) => Store.rawShots(id).then((l) => l.map((s) => ({ pointId: s.pointId, name: s.name }))), wid);
  const labelOf = Object.fromEntries(raw.points.map((q) => [q.id, q.label]));
  const wrong = shots.filter((s) => log.truth[labelOf[s.pointId]] !== s.name);
  ok(shots.length === 24 && wrong.length === 0, "saved: all 24 photos on the correct points");
  const dims = await ev(async (id) => { const s = (await Store.rawShots(id))[0]; const b = await createImageBitmap(s.blob); const pv = await createImageBitmap(s.previewBlob); return [b.width, b.height, pv.width, pv.height]; }, wid);
  ok(dims.join() === "2048,1024,1024,512", "stored photo + 1024 preview (" + dims.join("x") + ")");

  console.log("No-EXIF fallback + 72 MP import");
  const w2 = await ev(async ([sid, map]) => { const sheet = await Store.rawSheet(sid); const w = await Store.saveWalk({ id: Store.uid(), sheetId: sid, date: "2026-10-01", startedAt: map[0].t - 864e5 * 47, status: "done", taps: map.map((t) => ({ pointId: sheet.points[+t.pointId.slice(2) - 1].id, t: t.t - 864e5 * 47 })), log: [], cursor: 0, heading: { mode: "travel", offset: 0 } }); return w.id; }, [sid, log.taps]);
  await p.goto(`${base}#/p/${pid}/s/${sid}/import/${w2}`); await p.waitForSelector("#pick", { state: "attached" });
  await p.setInputFiles("#pick", fs.readdirSync(path.join(T, "noexif")).map((f) => path.join(T, "noexif", f)));
  await p.waitForSelector("#save", { timeout: 120000 }); await p.waitForTimeout(300); await shot("11-review-noexif");
  ok((await p.textContent(".offset-card")).includes("no capture time"), "no-EXIF → matched by order with explanation");
  ok(/24\s*placed/.test(await p.textContent(".review-sum")) && /1\s*extra/.test(await p.textContent(".review-sum")), "order fallback places 24, 1 left over");
  await tap("#save"); await p.waitForSelector(".chip"); await p.waitForTimeout(500);
  const w3 = await ev(async (sid) => { const sheet = await Store.rawSheet(sid); const t = Date.now() - 3600e3; const w = await Store.saveWalk({ id: Store.uid(), sheetId: sid, date: "2026-09-15", startedAt: t, status: "done", taps: [{ pointId: sheet.points[0].id, t }], log: [], cursor: 0, heading: { mode: "travel", offset: 0 } }); return w.id; }, sid);
  await p.goto(`${base}#/p/${pid}/s/${sid}/import/${w3}`); await p.waitForSelector("#pick", { state: "attached" });
  const t0 = Date.now();
  await p.setInputFiles("#pick", [path.join(T, "big-11904x5952.jpg")]);
  await p.waitForSelector("#save", { timeout: 120000 });
  ok(/1\s*placed/.test(await p.textContent(".review-sum")), `72 MP (11904×5952) photo imported in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await tap("#save"); await p.waitForSelector(".chip"); await p.waitForTimeout(500);
  const bd = await ev(async (id) => { const s = (await Store.rawShots(id))[0]; const b = await createImageBitmap(s.blob); return [b.width, b.height, s.blob.size]; }, w3);
  ok(bd[0] === 4096 && bd[1] === 2048, `downscaled to ${bd[0]}×${bd[1]} (${(bd[2] / 1e6).toFixed(1)} MB)`);

  console.log("Viewer + align + compare");
  await p.goto(`${base}#/p/${pid}/s/${sid}?w=${wid}`); await p.waitForTimeout(1200);
  await p.goto(`${base}#/p/${pid}/s/${sid}/v/${wid}/${raw.points[4].id}`); await p.waitForTimeout(3500); await shot("12-viewer");
  ok((await p.textContent(".v-title")).includes("L1-05"), "viewer opens L1-05");
  await tap("#next"); await p.waitForTimeout(2500);
  ok((await p.textContent(".v-title")).includes("L1-06"), "next → L1-06");
  await tap("#alignBtn"); await p.waitForSelector(".align-card"); await shot("13-align");
  await tap('[data-al="walk"]'); await p.waitForTimeout(500);
  w = await ev((id) => Store.walk(id), wid);
  const sh = await ev((id) => Store.rawSheet(id), sid);
  ok(w.heading && typeof w.heading.offset === "number" && sh.heading.offset === w.heading.offset, `align whole walk saved (offset ${w.heading.offset.toFixed(1)}°) and remembered for the sheet`);
  await p.goto(`${base}#/p/${pid}/s/${sid}/compare?a=${w2}&b=${wid}&pt=${raw.points[2].id}`); await p.waitForTimeout(4500); await shot("14-compare");
  ok((await p.textContent(".cmp .t1")).includes("L1-03") && (await p.$$(".cmp-pane .pano")).length === 2, "compare shows the same point (L1-03) from both walks");

  console.log("Export walk file → import in a fresh browser");
  await p.goto(`${base}#/p/${pid}/s/${sid}?w=${wid}`); await p.waitForTimeout(1000);
  await tap("#moreBtn");
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 60000 }), (async () => { await tap('[data-a="export"]'); await p.waitForSelector("#bkGo"); await p.waitForTimeout(450); await tap("#bkGo"); })()]);
  const zipPath = path.join(OUT, `${tag}-walk.zip`); await dl.saveAs(zipPath);
  ok(fs.statSync(zipPath).size > 1e6, `walk file ${dl.suggestedFilename()} (${(fs.statSync(zipPath).size / 1e6).toFixed(1)} MB)`);
  const ctx2 = await browser.newContext({ viewport: { width: Wd, height: Ht }, hasTouch: mobile, isMobile: mobile });
  const p2 = await ctx2.newPage(); p2.on("pageerror", (e) => errs.push("PAGEERROR(2) " + e.message));
  await p2.goto(base); await p2.waitForSelector("#menuBtn");
  await p2.click("#menuBtn");
  await p2.click("#mImport"); await p2.waitForSelector("#wfPick", { state: "attached" }); await p2.setInputFiles("#wfPick", zipPath); await p2.waitForSelector(".chip", { timeout: 30000 }); await p2.waitForTimeout(1200);
  await p2.screenshot({ path: `${OUT}/${tag}-15-imported-walk.png` });
  const got = await p2.evaluate(async (wid) => { const w = await Store.walk(wid); const s = await Store.rawShots(wid); return [w && w.date, s.length]; }, wid);
  ok(got[0] === "2026-11-17" && got[1] === 24, "fresh browser: walk + project + drawing + 24 photos restored");
  await p2.goto(`${base}#/p/${pid}/s/${sid}/v/${wid}/${raw.points[0].id}`); await p2.waitForTimeout(3000);
  ok((await p2.textContent(".v-title")).includes("L1-01"), "imported walk opens in 360 viewer");
  await ctx2.close();

  console.log("Sample demo still works");
  await p.goto(`${base}#/p/cedar/s/m101`); await p.waitForTimeout(1500); await shot("16-sample-sheet");
  await p.goto(`${base}#/p/cedar/s/m201/compare`); await p.waitForTimeout(4000); await shot("17-sample-compare");
  ok((await p.$$(".cmp-pane .pano")).length === 2, "sample compare loads two panos");
  await p.goto(base); await p.waitForTimeout(1200); await shot("18-home-after");
  console.log(errs.length ? "\nERRORS:\n" + errs.join("\n") : `\n${n} checks passed, no page errors`);
  await browser.close();
  if (errs.length) process.exit(1);
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
