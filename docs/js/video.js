/* Video walks: pull 360 frames out of an X4 timelapse (or normal) 360 video, in the browser (phone or laptop).
   How the video lines up with the walk — no camera clocks involved:
     - the phone records "Recording started" (rec.start) and "Recording stopped" (rec.end) taps
     - real walk time ÷ video length = how many real seconds each video second covers (the timelapse speed)
     - every "I'm at L1-07" tap → a moment in the video; frames between taps are spread along the line between dots
   A small offset (real seconds) can be nudged by eye when the first dot's frame isn't quite at the dot. */
(function () {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /** The moments to extract. taps: every dot tap of the walk, in any order (a dot can be passed more than once, e.g. a doorway
      in and back out — every pass is a checkpoint). The dot's 360 photo comes from its last pass; earlier passes become route frames.
      posOf(pointId) → {x,y}, every: seconds between route frames. */
  function plan(taps, rec, posOf, every) {
    const T = taps.filter((t) => t.t >= rec.start - 10000 && t.t <= rec.end + 10000 && posOf(t.pointId)).sort((a, b) => a.t - b.t);
    const last = new Map(T.map((t) => [t.pointId, t]));
    const out = T.map((t) => (last.get(t.pointId) === t ? { kind: "360", pointId: t.pointId, t: t.t, ...posOf(t.pointId) } : { kind: "trail", t: t.t, ...posOf(t.pointId), pass: t.pointId }));
    for (let i = 0; i < T.length - 1; i++) {
      const a = T[i], b = T[i + 1], A = posOf(a.pointId), B = posOf(b.pointId);
      for (let t = a.t + every * 1000; t < b.t - every * 500; t += every * 1000) {
        const f = (t - a.t) / (b.t - a.t);
        out.push({ kind: "trail", t, x: Math.round(A.x + (B.x - A.x) * f), y: Math.round(A.y + (B.y - A.y) * f) });
      }
    }
    return out.sort((a, b) => a.t - b.t).map((f, i) => ({ ...f, seq: i }));
  }

  /** Open a video file → {video, dur, w, h, close()} or a clear error.
      host: an on-screen element the video is shown in. iPhone Safari only loads a (muted) video that is visible and has been
      asked to play; if it still won't start, a "Tap to load" button appears (a tap always counts as permission). */
  function open(file, host) {
    return new Promise((res, rej) => {
      const v = document.createElement("video");
      v.muted = true; v.defaultMuted = true; v.playsInline = true; v.preload = "auto"; v.autoplay = true;
      v.setAttribute("playsinline", ""); v.setAttribute("muted", ""); v.setAttribute("webkit-playsinline", ""); v.setAttribute("autoplay", "");
      v.className = "vi-video";
      const tap = document.createElement("button");
      tap.type = "button"; tap.className = "btn primary vi-tap"; tap.textContent = "▶ Tap to load the video"; tap.hidden = true;
      host.appendChild(v); host.appendChild(tap);
      const url = URL.createObjectURL(file);
      let settled = false;
      const close = () => { try { v.pause(); v.removeAttribute("src"); v.load(); } catch (e) {} v.remove(); tap.remove(); URL.revokeObjectURL(url); };
      const diag = () => `Details: ${file.type || "no type"} · ${(file.size / 1e6).toFixed(0)} MB · plays: ${v.canPlayType(file.type || "video/mp4") || "no"} · state ${v.readyState}/${v.networkState}${v.error ? ` · error ${v.error.code}${v.error.message ? " " + v.error.message : ""}` : ""}${v.videoWidth ? ` · ${v.videoWidth}×${v.videoHeight}` : ""}`;
      const fail = (msg) => { if (settled) return; settled = true; clearTimeout(to); clearTimeout(tt); const d = diag(); close(); rej(new Error(`${msg} (${d})`)); };
      const ready = () => {
        if (settled) return;
        if (!v.videoWidth || !isFinite(v.duration) || v.duration <= 0) return fail("Couldn't read the video's size or length.");
        settled = true; clearTimeout(to); clearTimeout(tt); tap.remove();
        res({ video: v, dur: v.duration, w: v.videoWidth, h: v.videoHeight, close });
      };
      const tt = setTimeout(() => { if (!settled && v.readyState < 2) tap.hidden = false; }, 2500);
      tap.onclick = () => { tap.hidden = true; const p = v.play(); if (p && p.catch) p.catch(() => { tap.hidden = false; }); };
      const to = setTimeout(() => fail(`The video didn't load (${v.readyState ? "it started but no picture came through" : "nothing came through"}). Use a laptop for this one, and send Claude this message`), 60000);
      v.onerror = () => fail("This device can't play that video. Re-export it as a 360° MP4 at a lower resolution if offered, or use a laptop with Chrome or Safari");
      v.onloadedmetadata = () => {
        if (v.readyState >= 2) return ready();
        ["loadeddata", "canplay", "seeked", "playing"].forEach((ev) => v.addEventListener(ev, () => { if (v.readyState >= 2) { try { v.pause(); } catch (e) {} ready(); } }));
        try { v.currentTime = Math.min(0.05, v.duration / 2); } catch (e) {}
      };
      v.addEventListener("playing", () => { if (v.readyState >= 2) try { v.pause(); } catch (e) {} });
      v.src = url; v.load();
      const p = v.play(); if (p && p.catch) p.catch(() => {});
    });
  }

  function seek(v, t) {
    return new Promise((res, rej) => {
      if (Math.abs(v.currentTime - t) < 0.0005 && v.readyState >= 2) return res();
      const to = setTimeout(() => { off(); rej(new Error("The video stopped responding while reading frames. Try again, or use a laptop.")); }, 20000);
      const on = () => { off(); res(); };
      const off = () => { clearTimeout(to); v.removeEventListener("seeked", on); };
      v.addEventListener("seeked", on);
      v.currentTime = t;
    });
  }
  const nextFrame = (v) => new Promise((r) => (v.requestVideoFrameCallback ? (v.requestVideoFrameCallback(() => r()), setTimeout(r, 120)) : requestAnimationFrame(() => r())));
  const toBlob = (c, q) => new Promise((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error("Phone memory is full — close other apps and try again."))), "image/jpeg", q));

  const canvases = new Map();
  function canvas(w, h) { const k = w + "x" + h; if (!canvases.has(k)) { const c = document.createElement("canvas"); c.width = w; c.height = h; canvases.set(k, c); } return canvases.get(k); }

  /** One frame at video time vt → {blob, previewBlob, w, h}. W: width of the viewing copy (2:1). */
  async function grab(src, vt, W, PW) {
    const v = src.video;
    await seek(v, clamp(vt, 0, Math.max(0, src.dur - 0.04)));
    await nextFrame(v);
    W = Math.min(W, src.w); const H = Math.round(W / 2);
    const c = canvas(W, H); c.getContext("2d").drawImage(v, 0, 0, W, H);
    const blob = await toBlob(c, 0.85);
    const p = canvas(PW, PW / 2); p.getContext("2d").drawImage(c, 0, 0, PW, PW / 2);
    const previewBlob = await toBlob(p, 0.8);
    return { blob, previewBlob, w: W, h: H, prof: profile(c) };
  }

  // ---------- which way does the picture face? ----------
  // Some X4 footage turns with you (the lens front = where you walk); some is "direction locked" (the picture keeps facing
  // one compass direction however you turn). Comparing frames before and after each turn on the route tells which.
  const N = 256;
  /** Brightness across the middle band of a 360 frame, one value per 1.4° of heading, detail only (lighting removed). */
  function profile(src) {
    const c = canvas(N, 24), g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(src, 0, src.height * 0.3, src.width, src.height * 0.4, 0, 0, N, 24);
    const d = g.getImageData(0, 0, N, 24).data, col = new Float32Array(N);
    for (let x = 0; x < N; x++) { let t = 0; for (let y = 0; y < 24; y++) { const i = (y * N + x) * 4; t += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; } col[x] = t / 24; }
    const out = new Float32Array(N); let m = 0;
    for (let x = 0; x < N; x++) { let a = 0; for (let k = -8; k <= 8; k++) a += col[(x + k + N) % N]; out[x] = col[x] - a / 17; m += out[x] * out[x]; }
    m = Math.sqrt(m) || 1; for (let x = 0; x < N; x++) out[x] /= m;
    return Array.from(out, (v) => Math.round(v * 1e4) / 1e4);
  }
  /** How many degrees the view turned from frame a to frame b (+ = turned right), and how clear the match is (0–1). */
  function rotation(a, b) {
    let best = -2, bs = 0;
    for (let s = 0; s < N; s++) { let t = 0; for (let x = 0; x < N; x++) t += a[(x + s) % N] * b[x]; if (t > best) { best = t; bs = s; } }
    const deg = bs * 360 / N;
    return { deg: deg > 180 ? deg - 360 : deg, score: best };
  }
  const ang = (a, b) => { const d = ((b - a) % 360 + 540) % 360 - 180; return d; }; // signed a → b
  /** frames: planned frames (with x,y,kind) in time order; profs: their profiles; bearing(p, q): plan bearing.
      → { facing: "follow" | "fixed", turns, c } where c = direction of travel at the start (what the picture's front faced then). */
  function facing(frames, profs, bearing) {
    const dir = frames.map((f, k) => { for (let d = 1; d < 6; d++) { const n = frames[k + d], pr = frames[k - d]; if (n && Math.hypot(n.x - f.x, n.y - f.y) > 2) return bearing(f, n); if (pr && Math.hypot(f.x - pr.x, f.y - pr.y) > 2) return bearing(pr, f); } return 0; });
    let turns = 0, fix = 0, fol = 0;
    for (let k = 1; k < frames.length - 1; k++) {
      if (frames[k].kind !== "360" || !profs[k - 1] || !profs[k + 1]) continue;
      const d = ang(dir[k - 1], dir[k + 1]);
      if (Math.abs(d) < 35) continue;
      const r = rotation(profs[k - 1], profs[k + 1]);
      if (r.score < 0.2) continue; // nothing to match (blank walls, dark)
      turns++; fix += Math.min(Math.abs(r.deg), 90); fol += Math.min(Math.abs(r.deg - d), Math.abs(r.deg + d), 90);
    }
    return { facing: turns && fol + 12 * turns < fix ? "follow" : "fixed", turns, c: dir[0] || 0 };
  }

  /** Small preview (data URL) at video time vt — for the "line it up" check. */
  async function peek(src, vt, W) {
    await seek(src.video, clamp(vt, 0, Math.max(0, src.dur - 0.04)));
    await nextFrame(src.video);
    const c = canvas(W, W / 2); c.getContext("2d").drawImage(src.video, 0, 0, W, W / 2);
    return c.toDataURL("image/jpeg", 0.8);
  }

  /** real walk time t (ms) → video time (s). scale = real seconds per video second, offset = real seconds nudge. */
  const videoTime = (t, rec, scale, offset) => ((t - rec.start) / 1000 + (offset || 0)) / scale;

  /** Show the frame at video time vt in the (on-screen) video element. */
  async function show(src, vt) { await seek(src.video, clamp(vt, 0, Math.max(0, src.dur - 0.04))); await nextFrame(src.video); }

  window.VideoWalk = { plan, open, grab, peek, show, videoTime, profile, rotation, facing };
})();
