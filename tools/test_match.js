// Unit tests: EXIF parser, matcher (47 s offset, skip, extra, no-EXIF, export-time), zip round trip.
const fs = require("fs"), path = require("path"), assert = require("assert");
const Exif = require("../docs/js/exif.js"), Match = require("../docs/js/match.js"), Zip = require("../docs/js/zip.js");
const T = path.join(__dirname, "testset"), log = JSON.parse(fs.readFileSync(path.join(T, "taplog.json")));
const load = (dir) => fs.readdirSync(path.join(T, dir)).filter((f) => f.endsWith(".jpg")).map((f) => {
  const b = fs.readFileSync(path.join(T, dir, f)); const e = Exif.parse(b);
  return { key: f, name: f, takenAt: Exif.toMs(e.dateTimeOriginal, e.offsetTime), w: e.width, h: e.height };
});
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log("  ✓ " + m); };
const label = (id) => log.points.find((p) => p.id === id).label;

console.log("EXIF");
const ex = load("exif");
ok(ex.length === 25 && ex.every((p) => p.takenAt != null), "25 photos, all with DateTimeOriginal");
ok(ex.every((p) => p.w === 2048 && p.h === 1024), "pixel size read from SOF without decoding");
const big = Exif.parse(fs.readFileSync(path.join(T, "big-11904x5952.jpg")));
ok(big.width === 11904 && big.height === 5952, "72 MP size read (11904x5952)");
ok(Exif.toMs("2026:11:17 10:00:00", "-05:00") === Date.parse("2026-11-17T15:00:00Z"), "OffsetTimeOriginal honoured");

console.log("Matching with EXIF (camera +47 s, 1 skipped point, 1 extra photo)");
const r = Match.match(log.points, log.taps, ex);
ok(r.mode === "time", "time mode");
ok(Math.abs(r.offsetSec - 47) <= 5, `offset estimated = ${r.offsetSec} s (true 47; ±5 s since shutter delay is unknown)`);
ok(r.assignments.length === 24, "24 points matched");
const wrong = r.assignments.filter((a) => log.truth[label(a.pointId)] !== a.photo);
ok(wrong.length === 0, "every match correct");
ok(r.extras.length === 1 && r.extras[0] === log.truth.EXTRA, "extra photo flagged");
ok(r.notTapped.length === 1 && r.notTapped[0] === log.skipped, "skipped point flagged");
ok(r.lowConfidence === 0, "no low-confidence matches");

console.log("Re-tap (latest wins)");
const retaps = [...log.taps, { pointId: "pt05", t: log.taps.find((t) => t.pointId === "pt05").t - 4000 }];
ok(Match.match(log.points, retaps, ex).assignments.every((a) => log.truth[label(a.pointId)] === a.photo), "earlier duplicate tap ignored");

console.log("Manual offset");
const m2 = Match.match(log.points, log.taps, ex, { offsetSec: 47 });
ok(m2.assignments.length === 24 && m2.extras.length === 1, "forced 47 s gives same result");

console.log("No-EXIF fallback");
const nx = load("noexif");
ok(nx.every((p) => p.takenAt == null), "no capture times present");
const r3 = Match.match(log.points, log.taps, nx);
ok(r3.mode === "order" && /no capture time/.test(r3.reason), "falls back to order: " + r3.reason);
ok(r3.assignments.length === 24 && r3.extras.length === 1, "24 assigned by order, 1 left over");
ok(r3.assignments.every((a) => a.flags.includes("order-check")), "order matches flagged for review (count mismatch)");

console.log("Export-time detection");
const exported = ex.map((p, i) => ({ ...p, takenAt: Date.parse("2026-11-17T18:30:00") + i * 300 }));
const r4 = Match.match(log.points, log.taps, exported);
ok(r4.mode === "order" && /export/.test(r4.reason), "bunched times → order: " + r4.reason);

console.log("Camera clock off by hours");
const shifted = ex.map((p) => ({ ...p, takenAt: p.takenAt + 3 * 3600e3 }));
const r5 = Match.match(log.points, log.taps, shifted);
ok(Math.abs(r5.offsetSec - 47 - 3 * 3600) <= 5 && r5.assignments.every((a) => log.truth[label(a.pointId)] === a.photo), "3 h + 47 s offset found, all correct");

console.log("Zip");
(async () => {
  const files = [{ name: "walk.json", data: new TextEncoder().encode('{"a":1}') }, { name: "shots/a.jpg", data: fs.readFileSync(path.join(T, "exif", ex[0].key)) }];
  const z = Zip.write(files);
  fs.writeFileSync("/tmp/claude-0/-home-user/0531b63b-528e-5cbe-826b-b047613e1179/scratchpad/t.zip", z);
  const back = await Zip.read(z);
  ok(back.size === 2 && Buffer.compare(Buffer.from(back.get("shots/a.jpg")), files[1].data) === 0, "write/read round trip");
  const { execSync } = require("child_process");
  ok(/2 files/.test(execSync("unzip -l /tmp/claude-0/-home-user/0531b63b-528e-5cbe-826b-b047613e1179/scratchpad/t.zip").toString()) && execSync("unzip -t /tmp/claude-0/-home-user/0531b63b-528e-5cbe-826b-b047613e1179/scratchpad/t.zip").toString().includes("No errors"), "standard unzip accepts it (CRC ok)");
  execSync("cd /tmp/claude-0/-home-user/0531b63b-528e-5cbe-826b-b047613e1179/scratchpad && rm -f d.zip && mkdir -p dz && echo hello-hello-hello-hello > dz/x.txt && zip -q -r d.zip dz");
  const d = await Zip.read(new Uint8Array(fs.readFileSync("/tmp/claude-0/-home-user/0531b63b-528e-5cbe-826b-b047613e1179/scratchpad/d.zip")));
  ok(new TextDecoder().decode(d.get("dz/x.txt")).startsWith("hello"), "reads deflated zip from other tools");
  console.log(`\n${pass} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
