// Smoke test: click through every screen like a new user, on a phone-sized screen.
// Strict: ANY page error, console error, or same-origin request that fails (404/500) fails the run.
// usage: node smoke.js <baseUrl> <outDir>
const { chromium } = require("playwright");
const path = require("path"), fs = require("fs"), assert = require("assert");
const [base, OUT] = [process.argv[2], process.argv[3]];
const T = path.join(__dirname, "testset");
let n = 0; const ok = (c, m) => { assert(c, m); console.log("  ✓ " + m); n++; };
(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, acceptDownloads: true });
  await ctx.grantPermissions(["accelerometer", "gyroscope", "magnetometer"]).catch(() => {});
  const p = await ctx.newPage(); const errs = [];
  const origin = new URL(base).origin;
  p.on("pageerror", (e) => errs.push("pageerror: " + e.message));
  p.on("console", (m) => { if (m.type() === "error") errs.push("console: " + m.text()); });
  p.on("response", (r) => { if (r.url().startsWith(origin) && r.status() >= 400) errs.push(`HTTP ${r.status()} ${r.url().replace(origin, "")}`); });
  p.on("requestfailed", (r) => { if (r.url().startsWith(origin)) errs.push(`request failed ${r.url().replace(origin, "")}: ${r.failure() && r.failure().errorText}`); });
  const tap = async (sel) => { const el = await p.waitForSelector(sel, { state: "visible" }); await el.tap(); };
  const clean = (where) => { ok(!errs.length, `${where}: no errors${errs.length ? "\n" + errs.join("\n") : ""}`); };
  const close = async () => { await p.waitForTimeout(450); const c = await p.$(".scrim .btn[data-close]"); if (c) await c.tap(); await p.waitForTimeout(300); };
  const ev = (fn, a) => p.evaluate(fn, a);

  console.log("\n=== Smoke test ===");
  await p.goto(base); await p.waitForSelector("#newProj"); await p.waitForTimeout(800);
  for (const r of ["#/how", "#/about", "#/settings", "#/"]) { await p.goto(base + r); await p.waitForTimeout(700); }
  await tap("#menuBtn"); await p.waitForSelector(".menu-item"); await close();
  clean("home, how it works, about, settings, menu");
  // samples: every sample drawing, a viewer, compare, timeline
  const samples = await ev(async () => { const out = []; for (const pr of (await Store.projects()).filter((x) => x.sample)) for (const s of await Store.sheets(pr.id)) out.push([pr.id, s.id, (await Store.walks(s.id)).map((w) => w.id), s.points[0].id]); return out; });
  for (const [pid, sid, ws, pt] of samples) { await p.goto(`${base}#/p/${pid}`); await p.waitForTimeout(400); await p.goto(`${base}#/p/${pid}/s/${sid}`); await p.waitForTimeout(700); await p.goto(`${base}#/p/${pid}/s/${sid}/v/${ws[ws.length - 1]}/${pt}`); await p.waitForTimeout(900); }
  await p.goto(`${base}#/p/cedar/s/m201/compare`); await p.waitForTimeout(1500);
  await p.goto(`${base}#/p/cedar/s/m201/v/m201-2026-11-17/m201-pt01`); await tap("#tlBtn"); await p.waitForSelector(".tl-item");
  clean(`${samples.length} sample drawings, 360 viewer, compare, timeline`);
  // own project: create → add drawing → capture points
  await p.goto(base); await tap("#newProj"); await p.fill("#fName", "Smoke Test Job"); await p.fill("#fJob", "999"); await p.waitForTimeout(400); await tap("#fSave");
  await p.waitForSelector("#addDwg", { state: "attached" }); const pid = p.url().split("#/p/")[1].split("?")[0];
  await p.setInputFiles("#addDwg", path.join(__dirname, "../docs/data/m102/plan-md.jpg")); await p.waitForSelector("#dwgSave"); await p.waitForTimeout(450); await tap("#dwgSave");
  await p.waitForSelector("#addMode"); await p.waitForTimeout(900);
  const toScreen = (x, y) => ev(([x, y]) => { const st = document.querySelector(".plan-stage"); const l = st.querySelector(".plan-layer"); const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px.*scale\(([\d.e-]+)\)/.exec(l.style.transform); const r = st.getBoundingClientRect(); return [r.left + +m[1] + x * +m[3], r.top + +m[2] + y * +m[3]]; }, [x, y]);
  for (const [x, y] of [[500, 700], [1100, 700], [1700, 900]]) { const s = await toScreen(x, y); await p.touchscreen.tap(s[0], s[1]); await p.waitForTimeout(250); }
  await tap(".pill-btn.accent"); await p.waitForSelector("#startWalk"); const sid = p.url().split("/s/")[1].split("?")[0];
  ok(await ev(async (s) => (await Store.sheet(s)).points.length === 3, sid), "new job → drawing → 3 capture points saved");
  await p.waitForFunction(() => { const b = document.querySelector(".save-light"); return b && !b.hidden && b.classList.contains("none"); }, null, { timeout: 10000 });
  ok(true, "no walks yet → plain grey cloud (no “saved” check before anything has been saved)");
  clean("project, add drawing, capture point editor");
  // the three walk types
  await tap("#startWalk"); await p.waitForSelector(".mode-opt"); await tap(".mode-more summary"); await p.waitForTimeout(300); await close();
  await tap("#startWalk"); await p.waitForSelector(".mode-opt"); await p.waitForTimeout(450); await tap('[data-m="photo"]'); await p.waitForSelector("#here");
  await p.setInputFiles("#cam", path.join(T, "phone1.jpg")); await p.waitForFunction(() => document.querySelectorAll(".cap-thumb").length === 1);
  await tap("#skip"); await p.waitForTimeout(300); await p.setInputFiles("#cam", path.join(T, "phone2.jpg")); await p.waitForFunction(() => document.querySelectorAll(".cap-thumb").length === 1);
  await tap("#end"); await p.waitForSelector('[data-v="1"]'); await p.waitForTimeout(450); await tap('[data-v="1"]');
  await p.waitForSelector("#bkGo"); await close();
  ok(await p.$("#viewWalk") !== null, "iPhone photo walk → drawing with ▶ View this walk");
  await tap("#viewWalk"); await p.waitForSelector(".viewer"); await p.waitForTimeout(800);
  clean("iPhone photo walk, save prompt, gallery viewer");
  await p.goto(`${base}#/p/${pid}/s/${sid}`); await p.waitForSelector("#startWalk"); await tap("#startWalk"); await p.waitForSelector(".mode-opt"); await p.waitForTimeout(450); await tap('[data-m="video"]');
  await p.waitForSelector("#here"); await tap("#here"); await p.waitForTimeout(200); await tap("#here"); await p.waitForTimeout(200); await tap("#here"); await p.waitForTimeout(200); await tap("#here"); await p.waitForTimeout(200);
  await tap("#end"); await p.waitForSelector('[data-v="1"]'); await p.waitForTimeout(450); await tap('[data-v="1"]'); await p.waitForSelector("#vpick", { state: "attached" });
  const wid = p.url().split("/import/")[1];
  await ev(async (w) => { const x = await Store.walk(w); const T0 = 1764500000000; await Store.saveWalk({ ...x, rec: { start: T0, end: T0 + 200000 }, taps: x.taps.map((t, i) => ({ ...t, t: T0 + (30 + i * 60) * 1000 })) }); }, wid);
  await p.reload(); await p.waitForSelector("#vpick", { state: "attached" }); await p.setInputFiles("#vpick", path.join(T, "walkvideo.webm"));
  await p.waitForSelector("#vGo"); await p.waitForTimeout(800); await tap("#vGo");
  await p.waitForFunction(() => /\?w=/.test(location.hash), null, { timeout: 60000 }); await p.waitForSelector("#bkGo"); await close();
  const nv = await ev(async (w) => (await Store.rawShots(w)).length, wid);
  ok(nv > 3, `360 video walk → ${nv} photos made from the video`);
  await tap("#viewWalk"); await p.waitForSelector(".v-title"); await tap("#next"); await p.waitForTimeout(500); await tap("#next"); await p.waitForTimeout(500);
  clean("video walk, import, step through");
  // save status light → panel → save walk file
  await p.goto(`${base}#/p/${pid}/s/${sid}`); await p.waitForSelector(".save-light:not([hidden])"); await tap(".save-light"); await p.waitForSelector(".sheet .jf-item");
  await tap(".sheet .jf-item"); await p.waitForSelector("#bkGo"); await p.waitForTimeout(450);
  const [dl] = await Promise.all([p.waitForEvent("download"), tap("#bkGo")]);
  const zp = path.join(OUT, "smoke-walk.zip"); await dl.saveAs(zp); await p.waitForSelector(".sheet h2:has-text('Saved')"); await close();
  clean("save-status light, saving a walk file");
  // menus and dialogs on the drawing
  await tap("#moreBtn"); await p.waitForSelector(".menu-item"); await close();
  await p.goto(`${base}#/p/${pid}`); await p.waitForSelector("#editProj"); await tap("#editProj"); await p.waitForSelector("#fName"); await close();
  // security (2.21): strict Content-Security-Policy, no eval, PDF reader works under it, only Microsoft links
  ok(await ev(() => { const m = document.querySelector('meta[http-equiv="Content-Security-Policy"]'); return !!m && /script-src 'self';/.test(m.content) && !/unsafe-eval/.test(m.content); }), "security policy on: only the app's own scripts, no eval");
  const blocked = await ev(async () => {
    const v = []; const on = (e) => v.push(e.violatedDirective); document.addEventListener("securitypolicyviolation", on);
    setTimeout("window.__evalRan = 1", 0); // string → eval: must be refused
    const sc = document.createElement("script"); sc.textContent = "window.__inlineRan = 1"; document.body.appendChild(sc); // inline script: must be refused
    await new Promise((r) => setTimeout(r, 300)); document.removeEventListener("securitypolicyviolation", on);
    return { ran: !!(window.__evalRan || window.__inlineRan), v };
  });
  ok(!blocked.ran && blocked.v.length >= 2, `injected code can't run: eval and inline scripts refused (${blocked.v.join(", ")})`);
  errs.length = 0; // those two refusals are logged as console errors on purpose
  const pdfB64 = fs.readFileSync(path.join(T, "drawings.pdf")).toString("base64");
  const pages = await ev(async (b) => { const bin = Uint8Array.from(atob(b), (c) => c.charCodeAt(0)); const r = await ImageIO.importDrawing(new File([bin], "d.pdf", { type: "application/pdf" })); return [r.length, r[0].w, pdfjsLib.version]; }, pdfB64);
  ok(pages[0] >= 1 && pages[1] > 500 && /^6\./.test(pages[2]), `PDF drawing reads under the policy with PDF.js ${pages[2]} (${pages[0]} pages)`);
  ok(await ev(() => !MS.safeUrl("javascript:alert(1)") && !MS.safeUrl("https://evil.example/x") && !MS.safeUrl("http://pcm.sharepoint.com/x") && !!MS.safeUrl("https://pcm.sharepoint.com/sites/Jobs") && !!MS.safeUrl("https://pcm-my.sharepoint.com/personal/x")), "only https Microsoft addresses can become OneDrive links");
  clean("security policy, PDF reader, link check");
  // offline: the app still opens
  await ctx.setOffline(true); await p.reload(); await p.waitForSelector("#editProj", { timeout: 15000 }); await ctx.setOffline(false);
  ok(true, "opens offline");
  errs.length = 0; // offline-only fetch failures are expected
  // open the walk file on a "different phone"
  const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); const q = await c2.newPage();
  q.on("pageerror", (e) => errs.push("pageerror(2): " + e.message)); q.on("response", (r) => { if (r.url().startsWith(origin) && r.status() >= 400) errs.push(`HTTP(2) ${r.status()} ${r.url()}`); });
  await q.goto(base); await q.waitForSelector("#menuBtn"); await (await q.$("#menuBtn")).tap(); await q.waitForSelector("#mImport"); await q.waitForTimeout(400); await (await q.$("#mImport")).tap(); await q.waitForSelector("#wfPick", { state: "attached" }); await q.setInputFiles("#wfPick", zp);
  await q.waitForFunction(() => /\?w=/.test(location.hash), null, { timeout: 30000 }); ok(true, "walk file opens on another phone");
  clean("menus, offline, walk file on another phone");
  await browser.close();
  console.log(`\n${n} checks passed — smoke test clean`);
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
