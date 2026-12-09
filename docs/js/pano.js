/* Thin wrapper around Pannellum: loading state, preview placeholder, offline low-res fallback.
   (The logo patch over the spot under the camera was removed in 2.16.2 — it didn't look good.) */
(function () {
  /** Horizontal field of view (what Pannellum takes) that gives `longDeg` across the screen's LONG side. A phone held
      upright is tall: 100° across it was ~137° top to bottom — a harsh fisheye. */
  function fovFor(host, longDeg) {
    const w = host.clientWidth || 0, h = host.clientHeight || 0;
    if (!w || !h) return Math.min(longDeg, 80);
    if (w >= h) return longDeg;
    return 2 * Math.atan(Math.tan(longDeg * Math.PI / 360) * w / h) * 180 / Math.PI;
  }
  /** A brightened copy of a 360 (shadows lifted, highlights kept) for dark early-construction photos. Display only. */
  const bright = new Map();
  function brightUrl(src) {
    if (!bright.has(src)) {
      bright.set(src, (async () => {
        const img = await new Promise((res, rej) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = () => rej(new Error("image")); i.src = src; });
        const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext("2d");
        g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, c.width, c.height), a = d.data, lut = new Uint8ClampedArray(256);
        for (let v = 0; v < 256; v++) lut[v] = Math.round(255 * Math.pow(v / 255, 0.6)); // gamma 0.6: 40 → 84, 128 → 168, 230 → 240
        for (let k = 0; k < a.length; k += 4) { a[k] = lut[a[k]]; a[k + 1] = lut[a[k + 1]]; a[k + 2] = lut[a[k + 2]]; }
        g.putImageData(d, 0, 0);
        const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.9)); c.width = c.height = 0;
        if (!blob) throw new Error("brighten");
        return URL.createObjectURL(blob);
      })());
      if (bright.size > 6) { const [k, v] = bright.entries().next().value; bright.delete(k); v.then((u) => URL.revokeObjectURL(u), () => {}); }
    }
    return bright.get(src);
  }
  /** Is this photo dark? (average brightness of a small copy) */
  async function isDark(src) {
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = rej; i.src = src; });
      const c = document.createElement("canvas"); c.width = 64; c.height = 32; const g = c.getContext("2d"); g.drawImage(img, 0, 0, 64, 32);
      const a = g.getImageData(0, 12, 64, 12).data; let t = 0; for (let k = 0; k < a.length; k += 4) t += 0.3 * a[k] + 0.59 * a[k + 1] + 0.11 * a[k + 2];
      return t / (a.length / 4) < 70; // the middle band (walls, not floor/ceiling)
    } catch (e) { return false; }
  }
  function createPano(host, opt) {
    const wrap = document.createElement("div");
    wrap.className = "pano";
    host.appendChild(wrap);
    const prev = document.createElement("div");
    prev.className = "pano-preview";
    if (opt.preview) prev.style.backgroundImage = `url("${opt.preview}")`;
    host.appendChild(prev);
    const loader = document.createElement("div");
    loader.className = "loader";
    loader.innerHTML = `<div class="spinner"></div><div class="msg">Loading 360°…</div>`;
    if (opt.compact) loader.querySelector(".msg").remove();
    host.appendChild(loader);
    let destroyed = false, triedFallback = false, viewer = null, loaded = false, arrows = [], shown = [];
    // floor arrows toward the next / previous photo: [{yaw, label, kind: "next"|"prev", onClick}]
    function applyArrows() {
      if (!viewer || !loaded) return;
      for (const id of shown) { try { viewer.removeHotSpot(id); } catch (e) {} }
      shown = [];
      // on the floor, but well inside the picture: a wide, short screen sees less floor than a phone held upright
      let pitch = -24;
      try { const w = wrap.clientWidth, h = wrap.clientHeight, hf = viewer.getHfov(); const vf = 2 * Math.atan(Math.tan(hf * Math.PI / 360) * h / w) * 180 / Math.PI; pitch = -Math.min(24, vf * 0.3); } catch (e) {}
      arrows.forEach((a, k) => {
        const id = "arr" + k + "-" + Date.now();
        try {
          viewer.addHotSpot({ id, pitch, yaw: a.yaw, cssClass: "floor-arrow " + (a.kind || ""), clickHandlerFunc: (e) => { if (e && e.stopPropagation) e.stopPropagation(); a.onClick(); },
            createTooltipFunc: (div) => { div.innerHTML = `<span class="fa-disc"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg></span><span class="fa-lbl"></span>`; div.querySelector(".fa-lbl").textContent = a.label || ""; div.setAttribute("role", "button"); div.setAttribute("aria-label", (a.kind === "prev" ? "Back to " : "Go to ") + (a.label || "next photo")); } });
          shown.push(id);
        } catch (e) {}
      });
    }

    let curSrc = opt.src;
    function make(src, lowres, view) {
      curSrc = src;
      if (viewer) { try { viewer.destroy(); } catch (e) {} wrap.innerHTML = ""; loaded = false; }
      viewer = pannellum.viewer(wrap, {
        type: "equirectangular", panorama: src, autoLoad: true, showControls: false, compass: false,
        yaw: view ? view.yaw : opt.yaw || 0, pitch: view ? view.pitch : opt.pitch || 0, hfov: view ? view.hfov : Math.min(opt.hfov || fovFor(host, 90), fovFor(host, 110)), minHfov: 25, maxHfov: fovFor(host, 110),
        northOffset: 0, friction: 0.18, mouseZoom: true, draggable: true, showFullscreenCtrl: false,
        keyboardZoom: true, crossOrigin: "anonymous", backgroundColor: [0.04, 0.06, 0.08], disableKeyboardCtrl: !!opt.compact || opt.keys === false
      });
      viewer.on("load", () => {
        if (destroyed) return;
        prev.classList.add("gone"); loader.remove();
        loaded = true; applyArrows();
        api.lowres = lowres;
        if (opt.onLoad) opt.onLoad(api, lowres);
      });
      viewer.on("error", (err) => {
        if (destroyed) return;
        if (!triedFallback && opt.preview && src !== opt.preview) {
          triedFallback = true; make(opt.preview, true); return;
        }
        loader.innerHTML = `<div style="font-size:28px">⚠︎</div><div class="msg">Photo unavailable${navigator.onLine ? "" : " offline"}</div>`;
        if (opt.onError) opt.onError(err);
      });
      api.viewer = viewer;
    }
    const api = {
      get yaw() { try { return viewer.getYaw(); } catch (e) { return opt.yaw || 0; } },
      get pitch() { try { return viewer.getPitch(); } catch (e) { return 0; } },
      get hfov() { try { return viewer.getHfov(); } catch (e) { return 100; } },
      setArrows(list) { arrows = list || []; applyArrows(); },
      get src() { return curSrc; },
      /** Brighten on/off: swaps in a brightened copy (or the original), keeping where you're looking. */
      async setBright(on) {
        if (!opt.src) return;
        const view = { yaw: api.yaw, pitch: api.pitch, hfov: api.hfov };
        const u = on ? await brightUrl(opt.src).catch(() => null) : opt.src;
        if (u && !destroyed && u !== curSrc) make(u, false, view);
      },
      set(yaw, pitch, hfov) { try { viewer.setYaw(yaw, false); viewer.setPitch(pitch, false); viewer.setHfov(hfov, false); } catch (e) {} },
      destroy() { destroyed = true; ro.disconnect(); try { viewer.destroy(); } catch (e) {} wrap.remove(); prev.remove(); loader.remove(); },
      el: wrap
    };
    // Turning the phone (or resizing the window): keep the same natural view. Pannellum's zoom is the width across,
    // so convert through the screen's long side, and move the zoom-out limit with it.
    let lastW = host.clientWidth, lastH = host.clientHeight;
    const ro = new ResizeObserver(() => {
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h || (w === lastW && h === lastH) || !viewer) return;
      try {
        const hf = viewer.getHfov(), r = Math.PI / 180;
        const long = lastW >= lastH ? hf : 2 * Math.atan(Math.tan(hf * r / 2) * lastH / lastW) / r; // what the long side showed
        lastW = w; lastH = h;
        const max = fovFor(host, 110);
        viewer.setHfovBounds([25, max]); viewer.setHfov(Math.min(max, fovFor(host, long)), false);
        applyArrows(); // the floor arrows sit relative to how much floor is in view
      } catch (e) { lastW = w; lastH = h; }
    });
    ro.observe(host);
    make(opt.src, false);
    return api;
  }
  window.createPano = createPano;
  window.panoFov = fovFor;
  window.panoIsDark = isDark;
})();
