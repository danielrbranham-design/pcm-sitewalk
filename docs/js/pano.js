/* Thin wrapper around Pannellum: loading state, preview placeholder, offline low-res fallback,
   and the optional logo patch: a white disc with the company mark over the spot straight under the camera
   (hides the hardhat / the top of the walker). Display only — saved photos are never changed. */
(function () {
  const PATCH_DEG = 20; // covers the bottom 20° of the 360
  const patched = new Map(); // photo URL → URL of the copy with the patch
  let discP = null;
  const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = () => rej(new Error("image")); i.src = src; });
  function disc() {
    if (!discP) discP = (async () => {
      const S = 512, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 1, 0, Math.PI * 2); g.fill();
      g.lineWidth = 12; g.strokeStyle = "#0e4b8d"; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 7, 0, Math.PI * 2); g.stroke();
      try { const m = await loadImg("brand/pcm-mark-256.png"); const L = S * 0.62; g.drawImage(m, (S - L) / 2, (S - L) / 2, L, L); } catch (e) {}
      return { S, d: g.getImageData(0, 0, S, S).data };
    })();
    return discP;
  }
  /** URL of a copy of this 360 with the logo patch painted over the bottom (cached per photo). */
  function nadirPatch(src) {
    if (!patched.has(src)) patched.set(src, (async () => {
      const [img, dk] = await Promise.all([loadImg(src), disc()]);
      const W = img.naturalWidth, H = img.naturalHeight;
      const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      const y0 = Math.floor(H * (1 - PATCH_DEG / 180)), band = g.getImageData(0, y0, W, H - y0), b = band.data, S = dk.S, d = dk.d, R = S / 2 - 1;
      const sin = new Float32Array(W), cos = new Float32Array(W);
      for (let x = 0; x < W; x++) { const lon = ((x + 0.5) / W) * Math.PI * 2 - Math.PI; sin[x] = Math.sin(lon); cos[x] = Math.cos(lon); }
      for (let y = y0; y < H; y++) {
        const r = (90 + (90 - ((y + 0.5) / H) * 180)) / PATCH_DEG; if (r > 1) continue;
        for (let x = 0; x < W; x++) {
          const u = (S / 2 + r * R * sin[x]) | 0, v = (S / 2 - r * R * cos[x]) | 0, k = (v * S + u) * 4, a = d[k + 3] / 255;
          if (!a) continue;
          const o = ((y - y0) * W + x) * 4;
          b[o] = b[o] * (1 - a) + d[k] * a; b[o + 1] = b[o + 1] * (1 - a) + d[k + 1] * a; b[o + 2] = b[o + 2] * (1 - a) + d[k + 2] * a;
        }
      }
      g.putImageData(band, 0, y0);
      const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
      if (!blob) throw new Error("patch");
      return URL.createObjectURL(blob);
    })().catch((e) => { patched.delete(src); throw e; }));
    // keep the last 8 patched copies (each is a full 360): stepping through a long walk mustn't fill the phone's memory
    while (patched.size > 8) { const [k, p] = patched.entries().next().value; patched.delete(k); p.then((u) => setTimeout(() => URL.revokeObjectURL(u), 15000), () => {}); }
    return patched.get(src);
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
    let destroyed = false, triedFallback = false, viewer = null;

    function make(src, lowres) {
      if (viewer) { try { viewer.destroy(); } catch (e) {} wrap.innerHTML = ""; }
      viewer = pannellum.viewer(wrap, {
        type: "equirectangular", panorama: src, autoLoad: true, showControls: false, compass: false,
        yaw: opt.yaw || 0, pitch: opt.pitch || 0, hfov: opt.hfov || 100, minHfov: 35, maxHfov: 120,
        northOffset: 0, friction: 0.18, mouseZoom: true, draggable: true, showFullscreenCtrl: false,
        keyboardZoom: true, crossOrigin: "anonymous", backgroundColor: [0.04, 0.06, 0.08], disableKeyboardCtrl: !!opt.compact || opt.keys === false
      });
      viewer.on("load", () => {
        if (destroyed) return;
        prev.classList.add("gone"); loader.remove();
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
      set(yaw, pitch, hfov) { try { viewer.setYaw(yaw, false); viewer.setPitch(pitch, false); viewer.setHfov(hfov, false); } catch (e) {} },
      destroy() { destroyed = true; try { viewer.destroy(); } catch (e) {} wrap.remove(); prev.remove(); loader.remove(); },
      el: wrap
    };
    if (opt.nadir && opt.src) nadirPatch(opt.src).then((u) => { if (!destroyed) make(u, false); }, () => { if (!destroyed) make(opt.src, false); });
    else make(opt.src, false);
    return api;
  }
  window.createPano = createPano;
  window.nadirPatch = nadirPatch;
})();
