// Path walk (test mode): no capture points — tap start, record, walk, stop, tap end; frames land on the walked path.
// usage: node e2e_path.js <baseUrl> <outDir>
const { chromium } = require("playwright");
const path = require("path"), assert = require("assert");
const [base, OUT] = [process.argv[2], process.argv[3]];
let n = 0; const ok = (c, m) => { assert(c, m); console.log("  ✓ " + m); n++; };
(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.grantPermissions(["accelerometer", "gyroscope", "magnetometer"]).catch(() => {});
  const p = await ctx.newPage(); const errs = [];
  p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) errs.push(m.text()); });
  const tap = async (sel) => { const el = await p.waitForSelector(sel, { state: "visible" }); await el.tap(); };
  const ev = (fn, a) => p.evaluate(fn, a);
  const toScreen = (x, y) => ev(([x, y]) => { const st = document.querySelector(".plan-stage"); const l = st.querySelector(".plan-layer"); const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px.*scale\(([\d.e-]+)\)/.exec(l.style.transform); const r = st.getBoundingClientRect(); return [r.left + +m[1] + x * +m[3], r.top + +m[2] + y * +m[3]]; }, [x, y]);
  console.log("\n=== Path walk ===");
  await p.goto(base); await p.waitForSelector("#newProj");
  const ids = await ev(async () => { const img = await (await fetch("data/m102/plan-md.jpg")).blob();
    await Store.saveProject({ id: "pw", name: "Path test", short: "Path test", job: "999", address: "", gc: "" });
    await Store.saveSheet({ id: "ps", projectId: "pw", number: "M-101", name: "Level 1", prefix: "L1", w: 2400, h: 1600, mdW: 2400, planBlob: img, planMdBlob: img, thumbBlob: img, points: [], heading: { mode: "travel", offset: 0 } }); return { pid: "pw", sid: "ps" }; });
  const sheetUrl = `${base}#/p/${ids.pid}/s/${ids.sid}`;
  await p.goto(sheetUrl); await p.waitForSelector("#hint a.btn"); await p.waitForTimeout(600);
  ok((await p.textContent("#hint")).includes("Add capture points") && !(await p.$("#startWalk")), "a drawing with no capture points: the one main action is “Add capture points”");
  await tap("#moreBtn"); await p.waitForSelector('[data-a="start"]'); await p.waitForTimeout(450); await tap('[data-a="start"]');
  await p.waitForSelector('[data-m="video"]'); await p.waitForTimeout(450); await tap('[data-m="video"]'); await p.waitForSelector('[data-k="add"]'); await p.waitForTimeout(450);
  ok((await p.textContent(".sheet h2")).includes("Add capture points first"), "360 walk with no capture points → says so, with an “Add capture points” button (not silently nothing)");
  await tap('[data-k="cancel"]'); await p.waitForTimeout(400);
  await tap("#moreBtn"); await p.waitForSelector('[data-a="start"]'); await p.waitForTimeout(450); await tap('[data-a="start"]'); await p.waitForSelector('[data-m="path"]'); await p.waitForTimeout(450);
  ok((await p.textContent('[data-m="path"]')).includes("No capture points"), "walk chooser has “Path walk (Test)”");
  await tap('[data-m="path"]'); await p.waitForSelector('[data-k="scale"]'); await p.waitForTimeout(450);
  ok((await p.textContent(".sheet h2")).includes("Set the drawing scale first"), "no scale on this drawing → asks to set it first");
  await tap('[data-k="scale"]'); await p.waitForSelector("#scMeasure"); await p.waitForTimeout(450);
  ok((await p.textContent(".sheet")).includes("came from a picture"), "picture drawing: offers measuring two points");
  await tap("#scMeasure"); await p.waitForTimeout(400);
  for (const [x, y] of [[400, 800], [1600, 800]]) { const q = await toScreen(x, y); await p.touchscreen.tap(q[0], q[1]); await p.waitForTimeout(400); }
  await p.waitForSelector("#mDist"); await p.fill("#mDist", "60'-0\""); await tap("#mSave"); await p.waitForTimeout(700);
  const sc = await ev(async () => (await Store.sheet("ps")).scale);
  ok(sc && Math.abs(sc.pxPerM - 1200 / (60 * 0.3048)) < 1, `measured: A–B 60'-0" → ${sc && sc.pxPerM.toFixed(1)} px per meter saved on the drawing`);
  await tap("#moreBtn"); await p.waitForSelector('[data-a="scale"]'); ok((await p.textContent('[data-a="scale"]')).includes("Measured: 60'-0\""), "⋯ → Drawing scale shows it"); await p.waitForTimeout(450); await tap(".scrim .btn[data-close]"); await p.waitForTimeout(400);
  await tap("#moreBtn"); await p.waitForSelector('[data-a="start"]'); await p.waitForTimeout(450); await tap('[data-a="start"]'); await p.waitForSelector('[data-m="path"]'); await p.waitForTimeout(450);
  await tap('[data-m="path"]'); await p.waitForSelector("#main"); await p.waitForTimeout(900);
  ok((await p.textContent("#main")).includes("Tap your start spot"), "first: tap your start spot on the drawing");
  let s = await toScreen(400, 1200); await p.touchscreen.tap(s[0], s[1]); await p.waitForTimeout(400);
  ok((await p.textContent("#main")).includes("Start walk"), "then: ● Start walk (press record on the X4 at the same time)");
  await tap("#main"); await p.waitForTimeout(300);
  // walk: 6 steps, a 90° right turn (gyro, phone flat), 6 steps
  await ev(async () => { const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const push = (z, alpha) => window.dispatchEvent(new DeviceMotionEvent("devicemotion", { accelerationIncludingGravity: { x: 0, y: 0, z }, rotationRate: { alpha: alpha || 0, beta: 0, gamma: 0 }, interval: 0.016 }));
    const step = async () => { for (let i = 0; i < 4; i++) push(-13.5); await wait(40); for (let i = 0; i < 6; i++) push(-8.6); await wait(330); };
    for (let k = 0; k < 6; k++) await step();
    for (let i = 0; i < 50; i++) { push(-9.81, -90); await wait(20); } // ≈1 s at 90°/s, clockwise seen from above
    for (let k = 0; k < 6; k++) await step(); });
  // hand-held walking: small, steady bounces (±0.7 m/s² at 1.7 steps/s, a little noise) for 10 s, phone tilted 50°
  const hh = await ev(async () => {
    const M = VideoWalk.motion(); await M.start(); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const tilt = 50 * Math.PI / 180, t0 = performance.now(); let k = 0;
    while (performance.now() - t0 < 10000) {
      const t = (performance.now() - t0) / 1000, b = 0.7 * Math.sin(2 * Math.PI * 1.7 * t) + (Math.sin(k * 12.9898) * 43758.5453 % 1) * 0.12; k++;
      const g = 9.81 + b; window.dispatchEvent(new DeviceMotionEvent("devicemotion", { accelerationIncludingGravity: { x: 0, y: -g * Math.sin(tilt), z: -g * Math.cos(tilt) }, rotationRate: { alpha: 0, beta: 0, gamma: 0 }, interval: 0.016 }));
      await wait(16);
    }
    M.stop(); return M.steps.length;
  });
  ok(hh >= 14 && hh <= 20, `hand-held walking (small bounces, phone tilted): counted ${hh} steps for ~17 real`);
  const mid = await ev(async () => { const w = (await Store.walks("ps")).find((x) => x.status === "active"); return { steps: (w.steps || []).length, yaw: (w.gyro || []).slice(-1)[0] }; });
  await tap("#main"); await p.waitForTimeout(300);
  ok((await p.textContent("#main")).includes("Tap where you stopped"), "Stop → tap where you stopped");
  s = await toScreen(1500, 300); await p.touchscreen.tap(s[0], s[1]);
  await p.waitForSelector('[data-v="1"]'); ok((await p.textContent(".sheet")).includes("press STOP on the X4"), "then: press STOP on the X4");
  await p.waitForTimeout(450); await tap('[data-v="1"]'); await p.waitForSelector("#vpick", { state: "attached" });
  const wid = p.url().split("/import/")[1];
  const w0 = await ev(async (w) => await Store.walk(w), wid);
  ok(w0.anchors.length === 2 && w0.anchors[0].start && w0.anchors[1].end && w0.rec.end > w0.rec.start, "walk saved: start spot, stop spot, recording times");
  ok(w0.steps.length >= 10 && w0.gyro.length > 5 && Math.abs(Math.abs(w0.gyro.slice(-1)[0][1]) - 90) < 25, `phone sensors recorded ${w0.steps.length} steps and a ${Math.round(w0.gyro.slice(-1)[0][1])}° turn (gyro)`);
  // known timeline for the video: 200 s walk; 100 steps north then 100 steps east (gyro), start (400,1200) → stop (1400,200)
  await ev(async (w) => { const x = await Store.walk(w), T = 1764500000000; const steps = [], gyro = [];
    for (let k = 1; k <= 200; k++) { steps.push(T + k * 990); } for (let t = 0; t <= 200000; t += 300) gyro.push([T + t, t < 99500 ? 0 : 90]);
    await Store.saveWalk({ ...x, rec: { start: T, end: T + 200000, stopAt: T + 200000 }, anchors: [{ id: "a0", x: 400, y: 1200, t: T, start: true }, { id: "a1", x: 1400, y: 200, t: T + 200000, end: true }], taps: [{ pointId: "a0", t: T }, { pointId: "a1", t: T + 200000 }], steps, gyro, compass: [] }); }, wid);
  await p.reload(); await p.waitForSelector("#vpick", { state: "attached" }); await p.setInputFiles("#vpick", path.join(__dirname, "testset", "walkvideo.webm"));
  await p.waitForSelector("#vGo"); ok((await p.textContent("#vEst")).includes("photos along your path"), "import: “About N photos along your path”");
  await p.waitForTimeout(500); await tap("#vGo"); await p.waitForFunction(() => /\?w=/.test(location.hash), null, { timeout: 60000 }); await p.waitForTimeout(900);
  const fr = await ev(async (w) => (await Store.rawShots(w)).filter((s) => s.kind === "trail").map((s) => ({ x: s.x, y: s.y, t: s.takenAt })).sort((a, b) => a.t - b.t), wid);
  const corner = fr.reduce((b, f) => (Math.hypot(f.x - 400, f.y - 200) < Math.hypot(b.x - 400, b.y - 200) ? f : b), fr[0]);
  ok(fr.length > 20 && fr.every((f) => f.x != null), `${fr.length} photos placed along the path (no capture points)`);
  ok(Math.hypot(corner.x - 400, corner.y - 200) < 120, `path bends where you turned: closest frame to the corner is at ${corner.x},${corner.y} (a straight line would pass near 900,700)`);
  if (await p.$(".scrim .btn[data-close]")) { await p.waitForTimeout(450); await tap(".scrim .btn[data-close]"); await p.waitForTimeout(400); }
  await p.screenshot({ path: `${OUT}/path-01-drawing.png` });
  ok((await p.textContent("#hint")).includes("photos along your path") && !!(await p.$("#viewWalk")), "drawing: path shown, “▶ View this walk”");
  await tap("#zFit"); await p.waitForTimeout(600); s = await toScreen(400, 700); await p.touchscreen.tap(s[0], s[1]); await p.waitForSelector(".v-title", { timeout: 10000 });
  ok(p.url().includes("/t~"), "tap anywhere on the path → the 360 from that spot");
  ok(!!(await p.$("#alignBtn")), "Align is available for path walks (face the way you walked → Whole walk)");
  await tap("#next"); await p.waitForTimeout(600); ok(p.url().includes("/t~"), "› steps along the path");
  const mf = await ev(async (w) => { const x = await Store.walk(w); return { a: (x.anchors || []).length, s: (x.steps || []).length, g: (x.gyro || []).length }; }, wid);
  await p.goto(`${base}#/p/${ids.pid}/s/${ids.sid}?w=${wid}`); await p.waitForSelector("#moreBtn"); await p.waitForTimeout(500); await tap("#moreBtn"); await p.waitForSelector('[data-a="export"]'); await p.waitForTimeout(400); await tap('[data-a="export"]');
  await p.waitForSelector("#bkGo"); await p.waitForTimeout(450);
  const [dl] = await Promise.all([p.waitForEvent("download"), tap("#bkGo")]); const zp = require("path").join(OUT, "path-walk.zip"); await dl.saveAs(zp);
  const man = JSON.parse(require("child_process").execSync(`unzip -p ${zp} walk.json`).toString());
  ok(man.walk.anchors.length === mf.a && man.walk.steps.length === mf.s && man.walk.gyro.length === mf.g, "walk file carries the path walk's start/stop spots and the phone's sensor readings");
  console.log("Capture-point walk: add a spot that isn't on the plan, mid-walk");
  await ev(async () => { const img = await (await fetch("data/m102/plan-md.jpg")).blob();
    await Store.saveSheet({ id: "cs", projectId: "pw", number: "M-102", name: "Level 2", prefix: "L2", w: 2400, h: 1600, mdW: 2400, planBlob: img, planMdBlob: img, thumbBlob: img,
      points: [{ id: "c1", label: "L2-01", x: 400, y: 400 }, { id: "c2", label: "L2-02", x: 2000, y: 400 }], heading: { mode: "travel", offset: 0 } }); });
  await p.goto(`${base}#/p/pw/s/cs`); await p.waitForTimeout(900); await tap("#startWalk"); await p.waitForSelector('[data-m="video"]'); await p.waitForTimeout(450); await tap('[data-m="video"]');
  await p.waitForSelector("#here"); await tap("#here"); await p.waitForTimeout(300); await tap("#here"); await p.waitForTimeout(400); // recording, then L2-01
  await tap("#zFit"); await p.waitForTimeout(700); const q = await toScreen(1200, 800); await p.touchscreen.tap(q[0], q[1]); await p.waitForSelector('[data-k="add"]'); await p.waitForTimeout(450);
  ok((await p.textContent(".sheet")).includes("Add a capture point here?"), "tap an empty spot during the walk → “Add a capture point here?”");
  // simulate the iPhone Safari quirk: re-saving pictures read back from storage fails once with "Error preparing Blob/File data"
  await ev(() => { const orig = IDBObjectStore.prototype.put; let failed = false;
    IDBObjectStore.prototype.put = function (v, k) { if (!failed && v && Object.values(v).some((x) => x instanceof Blob)) { failed = true; throw new DOMException("Error preparing Blob/File data to be stored in object store", "UnknownError"); } return orig.call(this, v, k); }; });
  await tap('[data-k="add"]'); await p.waitForTimeout(600);
  const add = await ev(async () => { const s = await Store.sheet("cs"); const w = (await Store.walks("cs"))[0]; return { pts: s.points.map((x) => x.label), taps: w.taps.map((t) => s.points.find((x) => x.id === t.pointId).label), here: document.getElementById("here").textContent }; });
  ok(add.pts.join() === "L2-01,L2-03,L2-02" && add.taps.join() === "L2-01,L2-03" && add.here.includes("L2-02"), `new capture point L2-03 added where you are, logged, then on to L2-02 (${add.pts.join(", ")})`);
  ok(!(await p.$$eval(".toast", (t) => t.map((x) => x.textContent).join(" "))).includes("Couldn't save"), "iPhone storage quirk (“Error preparing Blob/File data”) → saved anyway, no error");
  console.log("Doorways: in and back out of a room");
  await ev(async () => { const img = await (await fetch("data/m102/plan-md.jpg")).blob();
    await Store.saveSheet({ id: "rs", projectId: "pw", number: "M-106", name: "Level 6", prefix: "L6", w: 2400, h: 1600, mdW: 2400, planBlob: img, planMdBlob: img, thumbBlob: img,
      points: [{ id: "h1", label: "L6-01", x: 400, y: 500 }, { id: "d1", label: "L6-02", x: 900, y: 500 }, { id: "r1", label: "L6-03", x: 900, y: 1000 }, { id: "n1", label: "L6-04", x: 1800, y: 500 }], heading: { mode: "travel", offset: 0 } }); });
  await p.goto(`${base}#/p/pw/s/rs/edit`); await p.waitForSelector("#addMode"); await p.waitForTimeout(900);
  let q2 = await toScreen(900, 500); await p.touchscreen.tap(q2[0], q2[1]); await p.waitForSelector("#pDoor"); await tap("#pDoor"); await p.waitForTimeout(500);
  ok((await ev(async () => (await Store.sheet("rs")).points.find((x) => x.id === "d1").door)) === true && (await p.textContent("#pDoor")).includes("✓ Doorway"), "editor: select a capture point → Doorway (saved, button shows ✓)");
  await tap(".ed-done"); await p.waitForTimeout(900); await tap("#startWalk"); await p.waitForSelector('[data-m="video"]'); await p.waitForTimeout(450); await tap('[data-m="video"]');
  await p.waitForSelector("#here"); for (let k = 0; k < 4; k++) { await tap("#here"); await p.waitForTimeout(350); } // recording, L6-01, L6-02 (door), L6-03 (room)
  ok((await p.textContent("#here")).includes("Back out: I'm at L6-02") && (await p.textContent("#skip")).includes("Other door"), "after the room: big button says “Back out: I'm at L6-02” (Skip button → “Other door”)");
  await tap("#here"); await p.waitForTimeout(400);
  ok((await p.textContent("#here")).includes("I'm at L6-04"), "tap it on the way out → on to L6-04 (not back into the room)");
  const tl = await ev(async () => { const s = await Store.sheet("rs"); const w = (await Store.walks("rs")).find((x) => x.status === "active"); return w.taps.map((t) => s.points.find((x) => x.id === t.pointId).label).join(); });
  ok(tl === "L6-01,L6-02,L6-03,L6-02", `the doorway is logged going in and coming out (${tl})`);
  await tap("#here"); await p.waitForTimeout(400);
  ok(!(await p.textContent("#here")).includes("Back out"), "after walking back out, the next capture point doesn't bring the “Back out” reminder back");

  console.log("Marking several doorways on iPhone (Safari refuses to re-save pictures)");
  for (const legacy of [false, true]) {
    const sid = legacy ? "ls" : "ns";
    await ev(async ([sid, legacy]) => { const img = await (await fetch("data/m102/plan-md.jpg")).blob();
      const rec = { id: sid, projectId: "pw", number: legacy ? "M-108" : "M-107", name: "Doors", prefix: "L7", w: 2400, h: 1600, mdW: 2400, planBlob: img, planMdBlob: img, thumbBlob: img,
        points: [0, 1, 2].map((i) => ({ id: sid + i, label: "L7-0" + (i + 1), x: 500 + i * 600, y: 800 })), heading: { mode: "travel", offset: 0 } };
      if (legacy) await Store._put("sheets", rec); else await Store.saveSheet(rec); }, [sid, legacy]); // legacy = pictures stored inside the drawing record (before 2.15.2)
    await p.goto(`${base}#/p/pw/s/${sid}/edit`); await p.waitForSelector("#addMode"); await p.waitForTimeout(900);
    // like iPhone Safari: re-saving pictures read back from storage fails — every time for a new-format drawing, once for an older one (it gets moved over)
    await ev((legacy) => { const orig = IDBObjectStore.prototype.put; let n = 0; window.__blobPuts = 0;
      IDBObjectStore.prototype.put = function (v, k) { if (v && Object.values(v).some((x) => x instanceof Blob)) { window.__blobPuts++; if (!legacy || n++ === 0) throw new DOMException("Error preparing Blob/File data to be stored in object store", "UnknownError"); } return orig.call(this, v, k); }; }, legacy);
    for (const i of [0, 1, 2]) { const q3 = await toScreen(500 + i * 600, 800); await p.touchscreen.tap(q3[0], q3[1]); await p.waitForSelector("#pDoor"); await p.waitForTimeout(300); await tap("#pDoor"); await p.waitForTimeout(400); }
    await tap(".ed-done"); await p.waitForTimeout(1200);
    const res = await ev(async (sid) => { const s = await Store.rawSheet(sid); return { doors: s.points.filter((x) => x.door).length, pics: !!s.planBlob, puts: window.__blobPuts }; }, sid);
    const toasts = await p.$$eval(".toast", (t) => t.map((x) => x.textContent).join(" "));
    ok(res.doors === 3 && res.pics && !/Couldn't save/.test(toasts), `${legacy ? "older drawing" : "drawing"}: 3 doorways marked → all 3 saved, drawing intact (${res.puts} picture save${res.puts === 1 ? "" : "s"} attempted)`);
    await p.reload(); await p.waitForTimeout(800);
  }

  console.log("Ending a walk where nothing was captured");
  await ev(async () => { const img = await (await fetch("data/m102/plan-md.jpg")).blob();
    await Store.saveSheet({ id: "es", projectId: "pw", number: "M-105", name: "Level 5", prefix: "L5", w: 2400, h: 1600, mdW: 2400, planBlob: img, planMdBlob: img, thumbBlob: img,
      points: [{ id: "e1", label: "L5-01", x: 400, y: 400 }], heading: { mode: "travel", offset: 0 } }); });
  await p.goto(`${base}#/p/pw/s/es`); await p.waitForTimeout(900); await tap("#startWalk"); await p.waitForSelector('[data-m="video"]'); await p.waitForTimeout(450); await tap('[data-m="video"]');
  await p.waitForSelector("#end"); await p.waitForTimeout(400); await tap("#end"); await p.waitForSelector('[data-k="discard"]'); await p.waitForTimeout(450);
  ok((await p.textContent(".sheet h2")).includes("The walk never started"), "End before recording → “The walk never started” (not stuck on the walk screen)");
  await tap('[data-k="discard"]'); await p.waitForTimeout(800);
  ok((await ev(async () => (await Store.walks("es")).length)) === 0 && !p.url().includes("/walk/"), "Discard → back on the drawing, no empty walk left behind");
  await browser.close();
  console.log(errs.length ? "ERRORS:\n" + errs.join("\n") : `\n${n} checks passed, no page errors`);
  if (errs.length) process.exit(1);
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
