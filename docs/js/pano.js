/* Thin wrapper around Pannellum: loading state, preview placeholder, offline low-res fallback.
   (The logo patch over the spot under the camera was removed in 2.16.2 — it didn't look good.) */
(function () {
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
    make(opt.src, false);
    return api;
  }
  window.createPano = createPano;
})();
