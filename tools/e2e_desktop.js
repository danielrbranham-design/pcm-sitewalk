// Computer (mouse + keyboard) viewing: where most walks get reviewed. usage: node e2e_desktop.js <baseUrl> <outDir>
const { chromium } = require("playwright");
const assert = require("assert");
const [base, OUT] = [process.argv[2], process.argv[3]];
let n = 0; const ok = (c, m) => { assert(c, m); console.log("  ✓ " + m); n++; };
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); const errs = [];
  p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  console.log("\n=== Computer viewing 1440x900 ===");
  await p.goto(base + "#/p/cedar/s/m201"); await p.waitForSelector(".plan-stage"); await p.waitForTimeout(1500);
  const box = await p.$eval(".plan-stage", (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
  let hand = false;
  for (let y = box[1] + 20; y < box[1] + box[3] - 20 && !hand; y += 8) for (let x = box[0] + 20; x < box[0] + box[2] - 20 && !hand; x += 8) { await p.mouse.move(x, y); hand = (await p.$eval(".plan-stage", (e) => e.style.cursor)) === "pointer"; }
  ok(hand, "mouse over a capture point → pointing-hand cursor");
  await p.mouse.move(box[0] + 3, box[1] + 3); ok((await p.$eval(".plan-stage", (e) => e.style.cursor)) === "", "empty spot → back to the grab hand");
  await p.click("#moreBtn"); await p.waitForSelector(".menu-item"); await p.waitForTimeout(500); await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  ok(!(await p.$(".scrim")), "Esc closes the ⋯ menu");
  await p.goto(base + "#/p/cedar/s/m201/v/m201-2026-11-17/m201-pt01"); await p.waitForSelector(".v-title"); await p.waitForTimeout(2000);
  const t0 = await p.textContent(".v-title"); await p.keyboard.press("ArrowRight"); await p.waitForTimeout(1500); const t1 = await p.textContent(".v-title");
  ok(t0 !== t1 && p.url().includes("/v/"), `→ key steps to the next photo (${t0.trim().split("\n")[0]} → ${t1.trim().split("\n")[0]})`);
  await p.keyboard.press("ArrowLeft"); await p.waitForTimeout(1500); ok((await p.textContent(".v-title")) === t0, "← key steps back");
  const y0 = await p.evaluate(() => window.__viewer.yaw()); await p.mouse.move(720, 450); await p.mouse.down(); await p.mouse.move(420, 450, { steps: 10 }); await p.mouse.up(); await p.waitForTimeout(300);
  ok(Math.abs((await p.evaluate(() => window.__viewer.yaw())) - y0) > 5, "drag with the mouse to look around the 360");
  await p.click("#tlBtn"); await p.waitForSelector(".tl-item"); await p.waitForTimeout(600);
  const sz = await p.$eval(".tl-img", (e) => { const s = getComputedStyle(e); return [s.backgroundSize, e.getBoundingClientRect().width / e.getBoundingClientRect().height]; });
  ok(sz[0].startsWith("400%") && Math.abs(sz[1] - 16 / 9) < 0.05, "timeline shows each date as a normal view (a slice of the 360), not the whole warped panorama");
  await p.keyboard.press("Escape"); await p.waitForTimeout(400); ok(!(await p.$(".tl-overlay")) && p.url().includes("/v/"), "Esc closes the timeline (stays in the viewer)");
  await p.keyboard.press("Escape"); await p.waitForTimeout(900); ok(!p.url().includes("/v/"), "Esc again closes the viewer");
  // share this view
  await p.goto(base + "#/p/cedar/s/m101/v/m101-2026-11-17/m101-pt05"); await p.waitForSelector(".pnlm-render-container canvas", { state: "attached" }); await p.waitForTimeout(2500);
  const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#shareView")]);
  const fp = OUT + "/desk-shareview.jpg"; await dl.saveAs(fp);
  const fsz = require("fs").statSync(fp).size;
  ok(/^26-114_M-101_2026-11-17_\d{4}\.jpg$/.test(dl.suggestedFilename()) && fsz > 50000, `Share this view → a picture named ${dl.suggestedFilename()} (${Math.round(fsz / 1024)} KB)`);
  await p.goto(base + "#/p/cedar/s/m101/compare"); await p.waitForTimeout(2500); await p.screenshot({ path: OUT + "/desk-compare.png" });
  ok((await p.$$("#paneA .pano, #paneB .pano")).length === 2, "compare: two 360s side by side");
  // phone: leave the app and come back on a 360 (iPhone reports odd sizes meanwhile; the picture may be thrown away)
  const ph = await (await b.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true })).newPage();
  ph.on("pageerror", (e) => errs.push(e.message));
  await ph.goto(base + "#/p/cedar/s/m101/v/m101-2026-11-17/m101-pt05"); await ph.waitForSelector(".pnlm-render-container canvas", { state: "attached" }); await ph.waitForTimeout(2500);
  const yawA = await ph.evaluate(() => window.__viewer.yaw());
  const vis = (st) => ph.evaluate((s) => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => s }); document.dispatchEvent(new Event("visibilitychange")); }, st);
  await vis("hidden"); await ph.setViewportSize({ width: 393, height: 2000 }); await ph.waitForTimeout(500); await ph.setViewportSize({ width: 393, height: 852 }); await ph.waitForTimeout(1300);
  await vis("visible"); await ph.waitForTimeout(3000);
  const back = await ph.evaluate(() => ({ ok: !!document.querySelector(".v-title") && !!document.querySelector("#mm .plan-stage") && !!document.querySelector(".pnlm-render-container canvas"), yaw: window.__viewer.yaw() }));
  ok(back.ok && Math.abs(back.yaw - yawA) < 2, `phone: back to the app on a 360 → rebuilt at the same spot and direction (${Math.round(yawA)}° → ${Math.round(back.yaw)}°)`);
  await b.close();
  console.log(errs.length ? "ERRORS:\n" + errs.join("\n") : `\n${n} checks passed, no page errors`);
  if (errs.length) process.exit(1);
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
