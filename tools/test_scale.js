// Drawing scale reader + scaled path placement (no browser). usage: node test_scale.js
const assert = require("assert"), path = require("path");
global.window = {}; global.document = {};
require(path.join(__dirname, "../docs/js/imageio.js")); require(path.join(__dirname, "../docs/js/video.js"));
const { findScales } = window.ImageIO, V = window.VideoWalk;
let n = 0; const ok = (c, m) => { assert(c, m); console.log("  ✓ " + m); n++; };
console.log("\n=== Drawing scale + scaled path ===");
const first = (t) => (findScales(t)[0] || {}).label;
ok(first('I-1.1 Scale: 1/8"=1’0"') === '1/8" = 1\'-0"', "reads 1/8\"=1'0\" (curly quotes, no dash)");
ok(first('SCALE: 1/4" = 1\'-0"  A-101') === '1/4" = 1\'-0"', "reads 1/4\" = 1'-0\"");
ok(first('3/16″ = 1′-0″') === '3/16" = 1\'-0"', "reads prime marks (3/16″ = 1′-0″)");
ok(first('1" = 20\'-0"') === '1" = 20\'', "reads engineering 1\" = 20'");
ok(first("SCALE 1:100 meeting 12:30") === "1:100" && findScales("meeting at 1:30").length === 0, "reads metric SCALE 1:100, ignores times");
ok(first('DETAIL 1/2"=1\'-0" PLAN 1/8"=1\'-0" PLAN 1/8"=1\'-0"') === '1/8" = 1\'-0"', "several scales on a sheet: the most common first");
ok(findScales("no scale here NTS").length === 0, "nothing found → nothing guessed");
// a walk: 20 steps north, turn right, 15 steps east. Start (1000,2000), real stop measured on the drawing; 50 px per meter.
const T0 = 1e12, L = 0.75, ppm = 50, steps = [], gyro = [];
for (let i = 1; i <= 35; i++) steps.push(T0 + i * 600);
for (let t = T0; t <= T0 + 36 * 600; t += 300) gyro.push([t, t < T0 + 20.5 * 600 ? 0 : 90]);
const A = { x: 1000, y: 2000 }, B = { x: 1000 + 15 * L * ppm, y: 2000 - 20 * L * ppm }, pos = { s: A, e: B };
const run = (st, opt) => V.plan([{ pointId: "s", t: T0 }, { pointId: "e", t: T0 + 36 * 600 }], { start: T0, end: T0 + 36 * 600 }, (id) => pos[id], 0.6, { steps: st, gyro, compass: [], ...opt });
const corner = { x: 1000, y: 2000 - 20 * L * ppm }, near = (r) => Math.min(...r.frames.map((f) => Math.hypot(f.x - corner.x, f.y - corner.y)));
const good = run(steps, { pxPerM: ppm, stride: 0.72 });
ok(good.segs[0].how === "path" && near(good) < 40, `stop well away from the start: stretched between start and stop, turns at the real corner (closest frame ${Math.round(near(good))} px away)`);
ok(Math.abs(good.segs[0].strideFit - L) < 0.03, `stride learned from the stop spot: ${good.segs[0].strideFit.toFixed(2)} m (real ${L})`);
// doubling back: N 20, E 8, S 18 → the stop is close to the start compared with how far you walked
const st2 = [], g2 = []; for (let i = 1; i <= 46; i++) st2.push(T0 + i * 600);
for (let t = T0; t <= T0 + 47 * 600; t += 300) g2.push([t, t < T0 + 20.5 * 600 ? 0 : t < T0 + 28.5 * 600 ? 90 : 180]);
const truth = []; { let x = A.x, y = A.y; for (let i = 0; i < 46; i++) { const hd = i < 20 ? 0 : i < 28 ? 90 : 180; x += L * ppm * Math.sin(hd * Math.PI / 180); y -= L * ppm * Math.cos(hd * Math.PI / 180); truth.push([x, y]); } }
const pos2 = { s: A, e: { x: truth.at(-1)[0], y: truth.at(-1)[1] } };
const run2 = (opt) => V.plan([{ pointId: "s", t: T0 }, { pointId: "e", t: T0 + 47 * 600 }], { start: T0, end: T0 + 47 * 600 }, (id) => pos2[id], 0.6, { steps: st2, gyro: g2, compass: [], ...opt });
const worst = (r) => Math.max(...r.frames.map((f) => Math.min(...truth.map((q) => Math.hypot(q[0] - f.x, q[1] - f.y))))) / ppm;
const ws = worst(run2({ pxPerM: ppm, stride: 0.72 })), wo = worst(run2({}));
ok(run2({ pxPerM: ppm, stride: 0.72 }).segs[0].how === "scaled" && ws < 1.2 && ws < wo, `walk that doubles back: ${ws.toFixed(1)} m off with the scale vs ${wo.toFixed(1)} m stretching between start and stop`);
const xs = good.frames.map((f) => f.x);
ok(Math.max(...xs) <= B.x + 5 && good.frames[good.frames.length - 1] && Math.hypot(good.frames.at(-1).x - B.x, good.frames.at(-1).y - B.y) < 60, "path ends at the stop spot");
// gyro that reads turns at half size (seen on a real iPhone walk): the compass sets the size right
{ const T1 = 2e12, g = [], c = []; let hd = 0;
  for (let i = 0; i < 120; i++) { const t = T1 + i * 300; if (i % 30 === 15) hd += 90; const true_ = hd + (i % 30 >= 15 && i % 30 < 18 ? 0 : 0); g.push([t, true_ * 0.5]); c.push([t, ((true_ + 40) % 360 + 360) % 360]); }
  const h = V.gyroHeadings(g, c), turn = h[30][1] - h[0][1];
  ok(Math.abs(turn - 90) < 12, `gyro reading turns at half size → corrected against the compass (a 90° turn reads ${turn.toFixed(0)}°)`); }
{ const h = V.devHeading(0, 60, 0), h2 = V.devHeading(90, 60, 0); ok(Math.abs(h - 0) < 1 && Math.abs(h2 - 270) < 1, "phone direction from its orientation: turning left 90° → heading 270°"); }
// doorways: hall H → door D → room R → back out (D not tapped) → next N down the hall
{ const P = { H: { x: 0, y: 0 }, D: { x: 100, y: 0 }, R: { x: 100, y: 200 }, N: { x: 400, y: 0 } }, door = (id) => id === "D";
  const taps = [{ pointId: "H", t: 0 }, { pointId: "D", t: 10000 }, { pointId: "R", t: 20000 }, { pointId: "N", t: 40000 }];
  const steps = []; for (let t = 20500; t < 40000; t += 500) steps.push(t);
  const ex = V.doorExits(taps, door, (id) => P[id], steps, []);
  const v = ex.find((t) => t.virtual);
  ok(v && v.pointId === "D" && v.t > 20000 && v.t < 40000 && ex.length === 5, `missed tapping the doorway on the way out → added automatically (at ${((v.t - 20000) / 1000).toFixed(1)} s after the room)`);
  ok(!V.doorExits([...taps.slice(0, 3), { pointId: "D", t: 30000 }, { pointId: "N", t: 40000 }], door, (id) => P[id], steps, []).some((t) => t.virtual), "tapped it on the way out → nothing added");
  ok(!V.doorExits(taps, door, (id) => P[id], steps, [{ type: "back-skip", pointId: "D", t: 25000 }]).some((t) => t.virtual), "“Left another way” → nothing added");
  const out2 = [...taps.slice(0, 3), { pointId: "D", t: 30000 }, { pointId: "N", t: 40000 }, { pointId: "H", t: 60000 }];
  ok(!V.doorExits(out2, door, (id) => P[id], steps, []).some((t) => t.virtual), "after walking back out through the doorway, later stretches aren't routed through it again");
  const fr = V.plan(ex, { start: 0, end: 41000 }, (id) => P[id], 2, { steps, gyro: [], compass: [] }).frames;
  ok(fr.filter((f) => f.kind === "360").length === 4 && !fr.some((f) => f.x > 150 && f.y > 20 && f.t > 20000 && f.t < 40000 && f.x < 380 && f.y < 180), "photos after the room go out through the door, not across the room's wall"); }
// lining the video up: the office-trailer walk (X4 0.5 s timelapse, 220 frames at 29.97 fps; X4 started ~2.4 s before the tap)
{ const g = V.syncGuess(107.688, 7.340667);
  ok(g.snapped && Math.abs(g.scale - 14.985) < 0.01 && Math.abs(g.offset - 2.4) <= 0.2, `X4 timelapse: speed snapped to ${g.scale}× (taps alone gave 14.67×) and the camera's ${g.offset} s head start found`);
  const n = V.syncGuess(200, 20); ok(n.scale === 10 && n.offset === 0, "camera started right on the tap → no shift");
  const odd = V.syncGuess(100, 6.0); ok(!odd.snapped && Math.abs(odd.scale - 100 / 6.0) < 1e-9, "not a standard speed → keeps the speed measured from the taps"); }
// room → doorway: a short straight walk that the phone's motion bent into the next room (office trailer, L1-12 → L1-11)
{ const A0 = { x: 0, y: 0 }, B0 = { x: 500, y: 0 }, T2 = 3e12, st = [], gy = [];
  for (let i = 1; i <= 8; i++) st.push(T2 + i * 600);
  for (let t = T2; t <= T2 + 5400; t += 300) gy.push([t, t < T2 + 2400 ? 60 : 150]); // sensors say: out at an angle, then sharply down
  const run = (mb) => V.plan([{ pointId: "a", t: T2 }, { pointId: "b", t: T2 + 5400 }], { start: T2, end: T2 + 5400 }, (id) => (id === "a" ? A0 : B0), 1.5, { steps: st, gyro: gy, compass: [], maxBend: mb });
  const worst = (r) => Math.max(...r.frames.map((f) => Math.abs(f.y)));
  ok(worst(run(0.25)) < 5 && worst(run(undefined)) > 125, `a shape that swings far off the line between two capture points → straight line instead (${Math.round(worst(run(undefined)))} → ${Math.round(worst(run(0.25)))} px off)`); }
console.log(`\n${n} checks passed`);
