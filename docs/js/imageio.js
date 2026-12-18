/* On-device image handling: 360 photo import (EXIF time, 2:1 check, safe downscale of 72 MP X4
   photos) and drawing import (image or multi-page PDF). */
(function () {
  const canvasBlob = (c, type, q) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't encode image (out of memory?)"))), type, q));

  // Decode `file` straight to w×h. createImageBitmap with resize options lets the browser decode at
  // reduced size (avoids holding a 72 MP bitmap). If the browser ignores the options we fall back to
  // drawing the full image onto a canvas of the target size.
  async function decodeTo(file, w, h) {
    if (typeof createImageBitmap === "function") {
      try {
        const b = await createImageBitmap(file, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" });
        if (b.width === w && b.height === h) return b;
        const c = draw(b, w, h); b.close && b.close(); return c;
      } catch (e) { /* fall through */ }
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      await img.decode();
      return draw(img, w, h);
    } finally { URL.revokeObjectURL(url); }
  }
  function draw(src, w, h) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(src, 0, 0, w, h);
    return c;
  }
  async function naturalSize(file) {
    const url = URL.createObjectURL(file);
    try { const img = new Image(); img.src = url; await img.decode(); return { width: img.naturalWidth, height: img.naturalHeight }; }
    finally { URL.revokeObjectURL(url); }
  }

  /** Read time + size only (fast; no decode unless the JPEG header is unusual). */
  async function inspectPhoto(file) {
    const ex = await Exif.fromFile(file);
    let { width, height } = ex;
    if (!width || !height) ({ width, height } = await naturalSize(file));
    const ratio = width / height;
    const is360 = Math.abs(ratio - 2) < 0.04;
    return { file, name: file.name, takenAt: ex.takenAt, width, height, is360 };
  }

  /** Full-quality (≤4096×2048) + 1024×512 preview JPEGs. */
  async function processPhoto(info) {
    const W = Math.min(4096, info.width), H = Math.round(W / 2);
    const full = await decodeTo(info.file, W, H);
    const fullCanvas = full instanceof HTMLCanvasElement ? full : draw(full, W, H);
    if (!(full instanceof HTMLCanvasElement) && full.close) full.close();
    const blob = await canvasBlob(fullCanvas, "image/jpeg", 0.86);
    const prev = draw(fullCanvas, 1024, 512);
    const previewBlob = await canvasBlob(prev, "image/jpeg", 0.74);
    fullCanvas.width = fullCanvas.height = 0; prev.width = prev.height = 0; // free memory early on iOS
    return { blob, previewBlob };
  }

  /** Regular (non-360) phone photo: upright, ≤2560 px long side + ≤640 px preview. */
  async function processRegular(file) {
    const ex = await Exif.fromFile(file).catch(() => ({}));
    let src;
    try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); }
    catch (e) {
      const url = URL.createObjectURL(file);
      try { const img = new Image(); img.src = url; await img.decode(); src = img; } finally { URL.revokeObjectURL(url); }
    }
    const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight;
    if (!w0 || !h0) throw new Error("Couldn't read that photo");
    const k = Math.min(1, 2560 / Math.max(w0, h0)), W = Math.round(w0 * k), H = Math.round(h0 * k);
    const c = draw(src, W, H);
    if (src.close) src.close();
    const blob = await canvasBlob(c, "image/jpeg", 0.85);
    const kp = Math.min(1, 640 / Math.max(W, H)), pc = draw(c, Math.round(W * kp), Math.round(H * kp));
    const previewBlob = await canvasBlob(pc, "image/jpeg", 0.75);
    c.width = c.height = 0; pc.width = pc.height = 0;
    return { blob, previewBlob, w: W, h: H, takenAt: ex.takenAt != null ? ex.takenAt : (file.lastModified || Date.now()) };
  }
  async function planVariants(src, w0, h0) {
    const k = Math.min(1, 4096 / w0, Math.sqrt(12e6 / (w0 * h0)));
    const W = Math.round(w0 * k), H = Math.round(h0 * k);
    const big = draw(src, W, H);
    const g = big.getContext("2d");
    g.globalCompositeOperation = "destination-over"; g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    const planBlob = await canvasBlob(big, "image/jpeg", 0.9);
    const mdW = Math.min(2400, W), md = draw(big, mdW, Math.round(H * mdW / W));
    const planMdBlob = await canvasBlob(md, "image/jpeg", 0.85);
    const tW = 720, th = draw(big, tW, Math.round(H * tW / W));
    const thumbBlob = await canvasBlob(th, "image/jpeg", 0.8);
    big.width = big.height = 0;
    return { planBlob, planMdBlob, thumbBlob, w: W, h: H, mdW };
  }
  /** Drawing file → list of pages [{planBlob, planMdBlob, thumbBlob, w, h, page}] */
  async function importDrawing(file, onProgress) {
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (!isPdf) {
      const { width, height } = await naturalSize(file);
      const k = Math.min(1, 4096 / width, Math.sqrt(12e6 / (width * height)));
      const src = await decodeTo(file, Math.round(width * k), Math.round(height * k));
      return [{ ...(await planVariants(src, src.width, src.height)), page: 1 }];
    }
    // PDF.js 6 (module build). It has no eval/new Function at all, which closes CVE-2024-4367 (malicious-PDF code execution).
    const base = new URL("vendor/pdfjs/", document.baseURI).href;
    if (!window.pdfjsLib) window.pdfjsLib = await import(base + "pdf.min.js").catch(() => { throw new Error("Couldn't load the PDF reader"); });
    pdfjsLib.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.js";
    const pdf = await pdfjsLib.getDocument({
      data: await file.arrayBuffer(),
      wasmUrl: base + "wasm/",     // scanned-drawing image decoders (JBIG2, JPEG 2000)
      enableXfa: false,            // never run PDF forms/scripts
      isEvalSupported: false       // belt and braces: ignored by PDF.js 6, which never evals
    }).promise;
    const pages = [];
    const n = Math.min(pdf.numPages, 40);
    for (let i = 1; i <= n; i++) {
      onProgress && onProgress(i, n);
      const page = await pdf.getPage(i);
      const v1 = page.getViewport({ scale: 1 });
      const scale = Math.min(4096 / v1.width, Math.sqrt(12e6 / (v1.width * v1.height)));
      const vp = page.getViewport({ scale });
      const c = document.createElement("canvas");
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      let found = [];
      try { const tc = await page.getTextContent(); found = findScales(tc.items.map((t) => t.str).join(" ")); } catch (e) {}
      const pv = await planVariants(c, c.width, c.height);
      pages.push({ ...pv, page: i, pxPerIn: scale * 72 * pv.w / c.width, scales: found });
      c.width = c.height = 0;
      page.cleanup();
    }
    return pages;
  }
  /* Drawing scales. A scale = real meters per paper inch. Arch "1/8\" = 1'-0\"", engineering "1\" = 20'", metric "1:100". */
  const FT = 0.3048;
  const SCALES = [["1/16\" = 1'-0\"", 16 * FT], ["3/32\" = 1'-0\"", 32 / 3 * FT], ["1/8\" = 1'-0\"", 8 * FT], ["3/16\" = 1'-0\"", 16 / 3 * FT],
    ["1/4\" = 1'-0\"", 4 * FT], ["3/8\" = 1'-0\"", 8 / 3 * FT], ["1/2\" = 1'-0\"", 2 * FT], ["1\" = 10'", 10 * FT], ["1\" = 20'", 20 * FT],
    ["1\" = 30'", 30 * FT], ["1\" = 40'", 40 * FT], ["1:50", 1.27], ["1:100", 2.54], ["1:200", 5.08]].map(([label, mPerIn]) => ({ label, mPerIn }));
  const num = (s) => { s = s.trim(); const m = /^(\d+)\s+(\d+)\s*\/\s*(\d+)$/.exec(s); if (m) return +m[1] + m[2] / m[3]; const f = /^(\d+)\s*\/\s*(\d+)$/.exec(s); return f ? f[1] / f[2] : parseFloat(s); };
  /** Every scale written on the sheet, most common first → [{label, mPerIn, n}] */
  function findScales(text) {
    const t = text.replace(/[\u201c\u201d\u2033]/g, '"').replace(/[\u2018\u2019\u2032]/g, "'").replace(/\s+/g, " ");
    const hits = new Map(), add = (mPerIn, raw) => {
      if (!(mPerIn > 0.05 && mPerIn < 100)) return;
      const k = SCALES.find((s) => Math.abs(s.mPerIn / mPerIn - 1) < 0.01) || { label: null, mPerIn };
      const key = k.label || mPerIn.toFixed(4), h = hits.get(key) || { label: k.label || raw.trim(), mPerIn: k.mPerIn, n: 0 };
      h.n++; hits.set(key, h);
    };
    const re = /(\d+\s+\d+\s*\/\s*\d+|\d+\s*\/\s*\d+|\d+(?:\.\d+)?)\s*"\s*=\s*(\d+(?:\.\d+)?)\s*'(?:\s*-?\s*(\d+(?:\s+\d+\/\d+)?)\s*")?/g;
    let m;
    while ((m = re.exec(t))) { const paper = num(m[1]), ft = +m[2] + (m[3] ? num(m[3]) / 12 : 0); if (paper > 0 && ft > 0) add(ft * FT / paper, m[0]); }
    const mre = /scale\s*:?\s*1\s*:\s*(\d{2,4})\b/gi;
    while ((m = mre.exec(t))) add(+m[1] * 0.0254, "1:" + m[1]);
    return [...hits.values()].sort((a, b) => b.n - a.n);
  }
  window.ImageIO = { findScales, SCALES, inspectPhoto, processPhoto, processRegular, importDrawing };
})();
