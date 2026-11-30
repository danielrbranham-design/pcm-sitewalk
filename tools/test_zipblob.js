// Blob zip writer/reader: round trip, standard unzip compatibility, other tools' zips, a 300 MB file
const fs = require("fs"), assert = require("assert"), { execSync } = require("child_process");
const Zip = require("../docs/js/zip.js");
const S = "/tmp/claude-0/-home-user/0531b63b-528e-5cbe-826b-b047613e1179/scratchpad";
(async () => {
  const img = fs.readFileSync(__dirname + "/testset/phone1.jpg");
  const big = Buffer.alloc(300 * 1024 * 1024, 7); big[12345] = 9;
  const t0 = Date.now();
  const z = await Zip.writeBlob([{ name: "walk.json", data: new TextEncoder().encode('{"a":1}') }, { name: "photos/a.jpg", blob: new Blob([img]) }, { name: "originals/big.bin", blob: new Blob([big]) }]);
  console.log("  wrote", (z.size / 1e6).toFixed(0), "MB in", Date.now() - t0, "ms");
  fs.writeFileSync(S + "/tb.zip", Buffer.from(await z.arrayBuffer()));
  assert(execSync("unzip -t " + S + "/tb.zip").toString().includes("No errors")); console.log("  ✓ standard unzip: no errors (CRC ok)");
  const m = await Zip.readBlob(new Blob([fs.readFileSync(S + "/tb.zip")]));
  assert(m.size === 3 && Buffer.compare(Buffer.from(await m.get("photos/a.jpg").arrayBuffer()), img) === 0); console.log("  ✓ read back photo byte-identical");
  const b = Buffer.from(await m.get("originals/big.bin").arrayBuffer()); assert(b.length === big.length && b[12345] === 9); console.log("  ✓ 300 MB entry read back intact");
  assert(JSON.parse(await m.get("walk.json").text()).a === 1); console.log("  ✓ manifest readable");
  const d = await Zip.readBlob(new Blob([fs.readFileSync(S + "/d.zip")]));
  assert((await d.get("dz/x.txt").text()).startsWith("hello")); console.log("  ✓ reads compressed zips from other tools");
  console.log("zip blob: all passed");
})().catch((e) => { console.error(e); process.exit(1); });
