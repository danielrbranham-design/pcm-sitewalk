// Video walks: record taps on the phone → pick the 360 video → frames at dots + along the route.
// The test video's color encodes time (red = 255 * t / 20 s), so frame timing can be checked exactly.
// usage: node e2e_video.js <baseUrl> <outDir>
const { chromium } = require("playwright");
const path = require("path"), assert = require("assert");
const [base, OUT] = [process.argv[2], process.argv[3]];
const VID = path.join(__dirname, "testset", "walkvideo.webm");
let n = 0; const ok = (c, m) => { assert(c, m); console.log("  ✓ " + m); n++; };
(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, acceptDownloads: true });
  await ctx.grantPermissions(["accelerometer", "gyroscope", "magnetometer"]).catch(() => {});
  const p = await ctx.newPage(); const errs = [];
  p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) errs.push(m.text()); });
  const tap = async (sel, pg) => { const el = await (pg || p).waitForSelector(sel, { state: "visible" }); await el.tap(); };
  const ev = (fn, a) => p.evaluate(fn, a);
  console.log("\n=== Video walk ===");
  await p.goto(base); await p.waitForSelector("#newProj");
  ok(!(await p.$(".proto-banner")) && !/prototype/i.test(await p.textContent("body")) && (await p.textContent("#app")).includes("Sample projects"), "no prototype banner or wording; sample jobs still there");
  await tap("#menuBtn"); await p.waitForSelector('.menu-item[href="#/settings"]'); await tap('.menu-item[href="#/settings"]'); await p.waitForSelector("#autoUp");
  ok((await p.textContent("h1")).includes("Settings") && !!(await p.$("#keepOrig")) && !!(await p.$("#updBtn")), "menu → Settings: OneDrive, saving, originals, updates in one place");
  await p.goto(base); await p.waitForSelector("#newProj");
  const ids = await ev(async () => {
    const img = await (await fetch("data/m102/plan-md.jpg")).blob(), th = await (await fetch("data/m102/thumb.jpg")).blob();
    const pr = await Store.saveProject({ id: Store.uid(), name: "Video test", short: "Video test", address: "", job: "999", gc: "" });
    const pts = [0, 1, 2, 3].map((i) => ({ id: "v" + i, label: "L1-0" + (i + 1), x: 400 + i * 500, y: 600 + (i % 2) * 300 }));
    const s = await Store.saveSheet({ id: Store.uid(), projectId: pr.id, number: "M-101", name: "Level 1", prefix: "L1", w: 2400, h: 1600, mdW: 2400, planBlob: img, planMdBlob: img, thumbBlob: th, points: pts, heading: { mode: "travel", offset: 0 } });
    return { pid: pr.id, sid: s.id };
  });
  const sheetUrl = `${base}#/p/${ids.pid}/s/${ids.sid}`;
  // --- field part, through the UI
  await p.goto(sheetUrl); await tap("#startWalk"); await p.waitForSelector(".mode-opt"); await p.waitForTimeout(450);
  const opts = await p.$$eval(".mode-opt", (els) => els.map((e) => ({ m: e.dataset.m, rec: e.classList.contains("rec"), vis: e.checkVisibility ? e.checkVisibility() : !!e.offsetParent })));
  ok(opts[0].m === "video" && opts[0].rec && (await p.textContent('[data-m="video"]')).includes("Recommended") && opts[1].m === "photo", "walk chooser: 360 video walk first and Recommended, iPhone photos second");
  ok(opts.find((o) => o.m === "360") && !opts.find((o) => o.m === "360").vis && (await p.textContent(".mode-more summary")).includes("More options"), "X4 photo-by-photo is tucked under “More options”");
  await tap('[data-m="video"]'); await p.waitForSelector("#here"); await p.waitForTimeout(400);
  ok((await p.textContent("#here")).includes("Camera is recording"), "first step: “● Camera is recording” (press record, then tap)");
  await tap("#here"); await p.waitForTimeout(300);
  ok((await p.textContent("#here")).includes("I'm at L1-01") && (await p.textContent("#last")).includes("Recording since"), "then: “I'm at L1-01 — tap as you pass it”");
  // ~2 s of realistic walking (small bounce at 1.7 steps/s, 60 readings/s)
  await ev(async () => { const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const t0 = performance.now();
    while (performance.now() - t0 < 2100) { const t = (performance.now() - t0) / 1000; window.dispatchEvent(new DeviceMotionEvent("devicemotion", { accelerationIncludingGravity: { x: 0, y: 0, z: -(9.81 + 0.8 * Math.sin(2 * Math.PI * 1.7 * t)) }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } })); await wait(16); } });
  const nSteps = +((/(\d+) steps/.exec(await p.textContent("#sub")) || [])[1] || 0);
  ok(nSteps >= 2 && nSteps <= 5, `walk screen counts your steps (${nSteps} for ~3.5)`);
  await tap("#here"); await p.waitForTimeout(200); await tap("#here"); await p.waitForTimeout(200);
  await tap("#end"); await p.waitForSelector('[data-v="1"]');
  ok((await p.textContent(".sheet")).includes("Press STOP on the camera"), "End: “Press STOP on the camera, then tap…”");
  await p.waitForTimeout(450); await tap('[data-v="1"]'); await p.waitForSelector("#vpick", { state: "attached" });
  const wid = p.url().split("/import/")[1];
  ok((await p.textContent("h1")).includes("Import video"), "ending goes straight to “Import video”");
  const w0 = await ev(async (w) => await Store.walk(w), wid);
  ok(w0.rec && w0.rec.start && w0.rec.end > w0.rec.start && w0.taps.length === 2 && w0.steps && w0.steps.length === nSteps, "walk saved recording start/stop + 2 dot taps + the steps");
  // make the timeline known: walked 200 s, video is 20 s → timelapse ×10; dots at 20, 60, 100, 140 s
  await ev(async (w) => { const x = await Store.walk(w); const T = 1764500000000; await Store.saveWalk({ ...x, rec: { start: T, end: T + 200000 }, taps: [20, 60, 100, 140].map((s, i) => ({ pointId: "v" + i, t: T + s * 1000 })) }); }, wid);
  await p.reload(); await p.waitForSelector("#vpick", { state: "attached" });
  await p.setInputFiles("#vpick", VID);
  await p.waitForSelector("#vGo"); await p.waitForFunction(() => document.getElementById("vLoad").hidden, null, { timeout: 20000 });
  await p.screenshot({ path: `${OUT}/vid-01-line-up.png` });
  const card = await p.textContent("#imp");
  ok(/each second of video covers about 10 s of walking/.test(card), "worked out the timelapse speed by itself (×10) — no settings to enter");
  const vt = await ev(() => { const v = document.querySelector("#vPeek video"); return v && v.getBoundingClientRect().width > 200 ? v.currentTime : -1; });
  ok((await p.textContent("#vLbl")) === "L1-01" && Math.abs(vt - 2) < 0.15, `the video itself is shown on screen, at the first dot's moment (${vt.toFixed(2)} s of video)`);
  ok(/4 capture point photos \+ about \d+ along the route/.test(await p.textContent("#vEst")), "estimate: " + (await p.textContent("#vEst")));
  await tap('[data-n="5"]'); await p.waitForTimeout(300); await tap('[data-n="-1"]'); await p.waitForTimeout(300); await tap('[data-n="-1"]'); await p.waitForTimeout(300);
  ok((await p.textContent("#vOff")).includes("+3 s"), "nudge buttons shift it (+3 s)");
  await tap(".vi-dots .chip:nth-child(3)"); await p.waitForTimeout(500);
  ok((await p.textContent("#vLbl")) === "L1-03", "can check any dot (tapped L1-03)");
  await tap("#vGo");
  await p.waitForFunction(() => /\?w=/.test(location.hash), null, { timeout: 60000 }); await p.waitForTimeout(800);
  await p.screenshot({ path: `${OUT}/vid-02-plan.png` });
  // what was made
  const res = await ev(async (w) => {
    const list = await Store.rawShots(w);
    const red = async (b) => { const bm = await createImageBitmap(b); const c = new OffscreenCanvas(8, 8); const g = c.getContext("2d"); g.drawImage(bm, bm.width / 2 - 4, bm.height / 2 - 4, 8, 8, 0, 0, 8, 8); return g.getImageData(4, 4, 1, 1).data[0]; };
    const dots = list.filter((s) => s.kind === "360").sort((a, b) => a.takenAt - b.takenAt), trail = list.filter((s) => s.kind === "trail").sort((a, b) => a.takenAt - b.takenAt);
    return { nd: dots.length, nt: trail.length, w: dots[0].w, h: dots[0].h, dotRed: await Promise.all(dots.map((d) => red(d.blob))), dotPts: dots.map((d) => d.pointId),
      t0: trail[0] && { x: trail[0].x, y: trail[0].y, red: await red(trail[0].blob), at: trail[0].takenAt }, video: (await Store.walk(w)).video, backup: !!(await Store.walk(w)).exportedAt };
  }, wid);
  ok(res.nd === 4 && res.dotPts.join() === "v0,v1,v2,v3", "a 360 photo at each of the 4 dots");
  ok(res.nt >= 18 && res.nt <= 32 && res.video.still >= 8, `${res.nt} frames along the route between dots (every 3 s of walking); ${res.video.still} skipped where the camera stood still`);
  ok(res.w === 2048 && res.h === 1024, "frames are 360 (2:1) viewing copies");
  // L1-01 tapped at 20 s real, nudged +3 s → 23 s real ÷ 10 = 2.3 s of video → red ≈ 255 × 2.3 / 20 ≈ 29
  const exp = [23, 63, 103, 143].map((s) => 255 * (s / 10) / 20);
  ok(res.dotRed.every((r, i) => Math.abs(r - exp[i]) <= 6), `each dot's frame is from the right moment (red ${res.dotRed.join(", ")} vs expected ${exp.map(Math.round).join(", ")})`);
  ok(res.t0.x > 400 && res.t0.x < 900 && Math.abs(res.t0.red - 255 * ((res.t0.at - 1764500000000) / 1000 + 3) / 10 / 20) <= 6, "route frames sit between the dots on the plan and match their moment in the video");
  ok(res.video.placed && res.video.placed.time === 3, "no step data on this test walk → route frames spaced evenly between dots (after dropping still ones)");
  ok(res.video && res.video.scale === 10 && res.video.offset === 3, "walk remembers the video, speed and nudge");
  ok((await p.textContent("#hint")).includes("video frames along the route"), "plan: “+ N video frames along the route (small dots)”");
  if (await p.$(".sheet [data-close]")) { await p.waitForTimeout(450); await tap(".sheet .btn[data-close]"); await p.waitForTimeout(400); }
  await p.screenshot({ path: `${OUT}/vid-02b-view-button.png` });
  ok((await p.textContent("#viewWalk")).includes("View this walk") && (await p.getAttribute("#viewWalk", "class")).includes("primary") && !(await p.getAttribute("#startWalk", "class")).includes("primary"),
    "a walk with photos: the main button is “▶ View this walk” (New walk becomes secondary)");
  await tap("#viewWalk"); await p.waitForSelector(".v-title"); ok(p.url().endsWith(`/v/${wid}/v0`), "▶ View this walk opens the walk at its first photo");
  await p.goto(`${sheetUrl}?w=${wid}`); await p.waitForSelector("#viewWalk");
  // viewer: step through the walk frame by frame
  const trailId = await ev(async (w) => (await Store.rawShots(w)).filter((s) => s.kind === "trail").sort((a, b) => a.takenAt - b.takenAt)[0].id, wid);
  await p.goto(`${sheetUrl}/v/${wid}/t~${trailId}`); await p.waitForSelector(".v-title"); await p.waitForTimeout(800);
  await p.screenshot({ path: `${OUT}/vid-03-viewer.png` });
  const title = await p.textContent(".v-title .t1");
  ok(title.includes("L1-01 → L1-02") && /^2 \/ \d+/.test((await p.textContent(".count")).trim()), `between-dots frame: “${title.trim()}”, frame 2 of the walk`);
  const deg = async () => +(/(\d+)°/.exec(await p.textContent("#hdg span")) || [0, -1])[1];
  const fwd = Math.round((Math.atan2(500, -300) * 180 / Math.PI + 360) % 360); // L1-01 → L1-02 on the plan
  await p.waitForTimeout(800);
  const box = await (await p.$("#panoHost")).boundingBox();
  await p.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.4); await p.mouse.down(); await p.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.4, { steps: 12 }); await p.mouse.up();
  await p.waitForTimeout(600); const turned = await deg();
  await tap("#next"); await p.waitForTimeout(900);
  ok(p.url().includes("/t~") && !p.url().includes(trailId), "› steps forward to the next frame");
  const after = await deg(); const diff = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  ok(diff(turned, fwd) > 20 && diff(after, fwd) <= 3, `after looking around (${turned}°), › faces the walking direction again (${after}°, route heads ${fwd}°)`);
  // direction-locked footage (this test video): stepping across the turn at L1-02 must turn the picture itself
  ok((await ev(async (w) => (await Store.walk(w)).video.facing, wid)) === "fixed", "this video's picture doesn't turn with the walker → treated as direction-locked");
  const nBefore = await ev(async (w) => (await Store.rawShots(w)).filter((s) => s.kind === "trail" && s.x < 900).sort((a, b) => b.takenAt - a.takenAt)[0].id, wid);
  const nAfter = await ev(async (w) => (await Store.rawShots(w)).filter((s) => s.kind === "trail" && s.x > 900 && s.x < 1400).sort((a, b) => a.takenAt - b.takenAt)[0].id, wid);
  await p.goto(`${sheetUrl}/v/${wid}/t~${nBefore}`); await p.waitForSelector(".v-title"); await p.waitForTimeout(700);
  const y1 = await ev(() => window.__viewer.yaw());
  await tap("#next"); await p.waitForTimeout(700); await tap("#next"); await p.waitForTimeout(700);
  const onAfter = p.url().endsWith(nAfter); const y2 = await ev(() => window.__viewer.yaw()), h2 = await ev(() => window.__viewer.heading());
  const turn = Math.round(((y2 - y1) % 360 + 540) % 360 - 180);
  ok(onAfter && Math.abs(turn + 62) <= 4 && Math.abs(h2 - 59) <= 3, `stepping past the L1-02 corner turns the picture with the route (${turn}°, now facing ${Math.round(h2)}°)`);
  await p.goto(`${sheetUrl}/v/${wid}/t~${trailId}`); await p.waitForSelector(".v-title"); await p.waitForTimeout(500);
  await tap("#prev"); await p.waitForTimeout(500);
  ok(p.url().endsWith(`/v/${wid}/v0`), "‹ steps back onto the L1-01 dot photo");
  // which way the picture faces: measure rotation on a real 360 photo, then decide "turns with you" vs "direction locked"
  const fr = await ev(async () => {
    const bm = await createImageBitmap(await (await fetch("data/m101/2026-11-17/p01.jpg")).blob());
    const mk = (shiftDeg) => { const c = document.createElement("canvas"); c.width = 2048; c.height = 1024; const g = c.getContext("2d"); const px = shiftDeg / 360 * 2048; g.drawImage(bm, -px, 0, 2048, 1024); g.drawImage(bm, 2048 - px, 0, 2048, 1024); return c; };
    const P = VideoWalk.profile(mk(0)), R = VideoWalk.profile(mk(90)), r45 = VideoWalk.rotation(P, VideoWalk.profile(mk(45)));
    const fr3 = [{ x: 0, y: 0, kind: "trail" }, { x: 100, y: 0, kind: "360" }, { x: 100, y: 100, kind: "trail" }];
    const brg = (a, b) => ((Math.atan2(b.x - a.x, -(b.y - a.y)) * 180 / Math.PI) + 360) % 360;
    return { r45: Math.round(r45.deg), follow: VideoWalk.facing(fr3, [P, P, R], brg).facing, fixed: VideoWalk.facing(fr3, [P, P, P], brg).facing };
  });
  ok(Math.abs(fr.r45 - 45) <= 3, `measures how far the view turned between frames (45° turn → ${fr.r45}°)`);
  ok(fr.follow === "follow" && fr.fixed === "fixed", "tells footage that turns with you from direction-locked footage");
  const qs = await ev(async () => {
    const bm = await createImageBitmap(await (await fetch("data/m101/2026-11-17/p01.jpg")).blob());
    const mk = (filter) => { const c = document.createElement("canvas"); c.width = 1024; c.height = 512; const g = c.getContext("2d"); g.filter = filter; g.drawImage(bm, 0, 0, 1024, 512); return c; };
    return { sharp: VideoWalk.quality(mk("none")), blur: VideoWalk.quality(mk("blur(4px)")), dark: VideoWalk.quality(mk("brightness(0.12)")) };
  });
  ok(qs.sharp > qs.blur * 2 && qs.sharp > qs.dark * 2, `clearest-frame score prefers a sharp frame over a blurry or dark one (${Math.round(qs.sharp)} vs ${Math.round(qs.blur)} / ${Math.round(qs.dark)})`);
  // the phone's motion sensors: steps + compass shape the route between two dots
  const pr = await ev(() => {
    // walked 10 steps north then 10 steps east, from dot A to dot B (compass says so); A→B on the plan is up-and-right
    const steps = [], compass = []; for (let k = 1; k <= 20; k++) { steps.push(1000 + k * 500); compass.push([1000 + k * 500, k <= 10 ? 0 : 90]); }
    const pos = { A: { x: 100, y: 500 }, B: { x: 600, y: 0 } };
    const r = VideoWalk.plan([{ pointId: "A", t: 1000 }, { pointId: "B", t: 11500 }], { start: 0, end: 12000 }, (id) => pos[id], 1, { steps, compass });
    const at = (t) => r.frames.find((f) => f.kind === "trail" && Math.abs(f.t - t) < 1);
    // standing still: steps stop between 5.5 s and 9.5 s on a straight stretch → no frames there
    const st2 = []; for (let k = 1; k <= 8; k++) st2.push(k <= 4 ? 1000 + k * 1000 : 9500 + (k - 4) * 500);
    const r2 = VideoWalk.plan([{ pointId: "A", t: 1000 }, { pointId: "B", t: 12000 }], { start: 0, end: 13000 }, (id) => pos[id], 1, { steps: st2, compass: [] });
    const still = r2.frames.filter((f) => f.kind === "trail" && f.t > 5600 && f.t < 9400).length;
    return { how: r.segs[0].how, corner: at(6000), still, how2: r2.segs[0].how };
  });
  ok(pr.how === "path" && Math.abs(pr.corner.x - 100) <= 30 && Math.abs(pr.corner.y - 0) <= 30, `compass + steps: the route bends where you turned (corner at ${pr.corner.x},${pr.corner.y} — a straight line would put it near 350,250)`);
  ok(pr.how2 === "steps" && pr.still === 0, "steps: no frames while you stood still; spacing follows your steps");
  const sd = await ev(async () => {
    const M = VideoWalk.motion(); await M.start(); const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const t0 = performance.now();
    while (performance.now() - t0 < 3530) { const t = (performance.now() - t0) / 1000; window.dispatchEvent(new DeviceMotionEvent("devicemotion", { accelerationIncludingGravity: { x: 0, y: 0, z: -(9.81 + 1.2 * Math.sin(2 * Math.PI * 1.7 * t)) }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } })); await wait(16); }
    M.stop(); return M.steps.length;
  });
  ok(sd >= 5 && sd <= 7, `step counter: ~6 footsteps of realistic walking → ${sd} steps`);
  // a doorway dot passed twice (in, then back out): every pass is a checkpoint, nothing dropped
  const dd = await ev(() => {
    const pos = { D: { x: 0, y: 0 }, R: { x: 100, y: 0 }, E: { x: 0, y: 200 } };
    const f = VideoWalk.plan([{ pointId: "D", t: 0 }, { pointId: "R", t: 10000 }, { pointId: "D", t: 20000 }, { pointId: "E", t: 30000 }], { start: 0, end: 30000 }, (id) => pos[id], 3).frames;
    return { dots: f.filter((x) => x.kind === "360").map((x) => x.pointId + "@" + x.t / 1000).join(), inRoom: f.filter((x) => x.t > 0 && x.t < 10000).length, firstPass: f.some((x) => x.kind === "trail" && x.t === 0 && x.pass === "D") };
  });
  ok(dd.dots === "R@10,D@20,E@30" && dd.inRoom >= 2 && dd.firstPass, "doorway dot passed in and back out: both passes used as checkpoints (walk-in frames kept, the door's 360 from the last pass)");
  // timeline at a dot (sample sheet with 3 dates)
  await p.goto(`${base}#/p/cedar/s/m201/v/m201-2026-11-17/m201-pt01`); await p.waitForSelector("#tlBtn"); await p.waitForTimeout(600);
  ok((await p.textContent("#tlBtn")).includes("3"), "viewer has a Timeline button showing how many dates have a photo here (3)");
  await tap("#tlBtn"); await p.waitForSelector(".tl-item"); await p.screenshot({ path: `${OUT}/vid-04-timeline.png` });
  const tl = await p.$$eval(".tl-item", (els) => els.map((e) => e.textContent));
  ok(tl.length === 3 && tl[0].includes("viewing") && /Sep/.test(tl[2]), "timeline lists every date at this dot, newest first, with photos");
  await tap('.tl-item:nth-child(3)'); await p.waitForFunction(() => location.hash.includes("m201-2026-09-22"));
  ok(true, "tapping a date jumps to that walk's photo at the same dot");
  // logo patch under the camera (display only)
  const np = await ev(async () => {
    const src = "data/m101/2026-11-17/p01.jpg", t0 = performance.now();
    const url = await window.nadirPatch(src); const ms = Math.round(performance.now() - t0);
    const load = (u) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = u; });
    const [a, b] = [await load(src), await load(url)];
    const px = (img, x, y) => { const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext("2d"); g.drawImage(img, 0, 0); return [...g.getImageData(x, y, 1, 1).data].slice(0, 3); };
    const H = a.naturalHeight, W = a.naturalWidth, yRing = Math.round(H * (1 - 16 / 180)); // 16° above straight down: white part of the disc, outside the logo
    return { ms, blob: url.startsWith("blob:"), ring: px(b, W / 4, yRing), topA: px(a, W / 3, H / 3), topB: px(b, W / 3, H / 3), size: [b.naturalWidth, b.naturalHeight] };
  });
  ok(np.blob && np.size[0] === 4096 && np.ring.every((v) => v > 235) && np.topA.every((v, i) => Math.abs(v - np.topB[i]) < 12), `logo patch: white disc painted over the spot under the camera, rest of the 360 unchanged (took ${np.ms} ms)`);
  await p.goto(`${base}#/settings`); await p.waitForSelector("#nadirOn");
  ok(await p.isChecked("#nadirOn"), "Settings → 360 photos: “Logo patch under the camera” is on by default");
  await tap("#nadirOn"); ok(await ev(() => !Store.nadirPatch()), "…and can be turned off"); await tap("#nadirOn");
  await p.goto(`${base}#/p/cedar/s/m101/v/m101-2026-11-17/m101-pt01`); await p.waitForSelector(".pnlm-render-container canvas", { state: "attached", timeout: 20000 }); await p.waitForTimeout(800);
  ok(await ev(() => !!document.querySelector(".pano-preview.gone")), "360 viewer opens with the patch on (no errors)");
  // an in-between photo in the wrong spot: hide one, move another
  const trs = await ev(async (w) => (await Store.rawShots(w)).filter((s) => s.kind === "trail").sort((a, b) => a.takenAt - b.takenAt).map((s) => s.id), wid);
  await p.goto(`${sheetUrl}/v/${wid}/t~${trs[1]}`); await p.waitForSelector("#fixBtn"); await p.waitForTimeout(700);
  await tap("#fixBtn"); await p.waitForSelector('[data-k="hide"]'); await p.waitForTimeout(450); await tap('[data-k="hide"]'); await p.waitForTimeout(1300);
  const hid = await ev(async ([w, id]) => (await Store.rawShots(w)).find((s) => s.id === id).hidden, [wid, trs[1]]);
  ok(hid === true && p.url().includes("/v/") && !p.url().includes(trs[1]), "Fix → Hide this photo: hidden, viewer moves on to the next photo");
  await p.goto(`${sheetUrl}/v/${wid}/t~${trs[2]}`); await p.waitForSelector("#fixBtn"); await p.waitForTimeout(700);
  const before = await ev(async ([w, id]) => { const s = (await Store.rawShots(w)).find((x) => x.id === id); return [s.x, s.y]; }, [wid, trs[2]]);
  await tap("#fixBtn"); await p.waitForSelector('[data-k="move"]'); await p.waitForTimeout(450); await tap('[data-k="move"]');
  await p.waitForSelector("#fixMap .plan-stage"); await p.waitForTimeout(900);
  const fb = await (await p.$("#fixMap")).boundingBox(); await p.touchscreen.tap(fb.x + fb.width * 0.25, fb.y + fb.height * 0.3); await p.waitForTimeout(400);
  await tap("#fixSave"); await p.waitForTimeout(1300);
  const mv2 = await ev(async ([w, id]) => { const s = (await Store.rawShots(w)).find((x) => x.id === id); return [s.x, s.y, s.moved]; }, [wid, trs[2]]);
  ok(mv2[2] === true && Math.hypot(mv2[0] - before[0], mv2[1] - before[1]) > 20, `Fix → Move it on the drawing → tap the real spot → saved there (${before.join(",")} → ${mv2[0]},${mv2[1]})`);
  await p.goto(`${sheetUrl}?w=${wid}`); await p.waitForTimeout(900);
  ok((await p.textContent("#hint")).includes(`${res.nt - 1} video frames`), "drawing: the hidden photo is gone from the route");
  // walk file round trip keeps the route frames
  await p.goto(`${sheetUrl}?w=${wid}&backup=1`); await p.waitForSelector("#bkGo"); await p.waitForTimeout(450);
  const [dl] = await Promise.all([p.waitForEvent("download"), tap("#bkGo")]);
  const zp = path.join(OUT, "video-walk.zip"); await dl.saveAs(zp);
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const q = await ctx2.newPage(); q.on("pageerror", (e) => errs.push(e.message));
  await q.goto(base); await q.waitForSelector("#menuBtn"); await (await q.$("#menuBtn")).tap(); await q.waitForSelector("#mImport"); await q.waitForTimeout(400); await (await q.$("#mImport")).tap(); await q.waitForSelector("#wfPick", { state: "attached" }); await q.setInputFiles("#wfPick", zp);
  await q.waitForFunction(() => /\?w=/.test(location.hash), null, { timeout: 30000 }); await q.waitForTimeout(500);
  const r2 = await q.evaluate(async (w) => { const l = await Store.rawShots(w); const t = l.filter((s) => s.kind === "trail"); return { nd: l.filter((s) => s.kind === "360").length, nt: t.length, xy: t.every((s) => s.x != null && s.y != null), rec: !!(await Store.walk(w)).rec }; }, wid);
  ok(r2.nd === 4 && r2.nt === res.nt && r2.xy && r2.rec, "walk file → another phone: dot photos + route frames + positions all restored");
  ok(await q.evaluate(async ([w, h, m]) => { const l = await Store.rawShots(w); return l.find((s) => s.id === h).hidden === true && l.find((s) => s.id === m).moved === true; }, [wid, trs[1], trs[2]]), "…including a hidden and a moved photo");
  await browser.close();
  console.log(errs.length ? "ERRORS:\n" + errs.join("\n") : `\n${n} checks passed, no page errors`);
  if (errs.length) process.exit(1);
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
