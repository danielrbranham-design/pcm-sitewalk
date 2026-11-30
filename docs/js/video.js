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

  /** Open a video file → {video, dur, w, h, close()} or a clear error. */
  function open(file) {
    return new Promise((res, rej) => {
      const v = document.createElement("video");
      v.muted = true; v.playsInline = true; v.preload = "auto"; v.setAttribute("playsinline", "");
      const url = URL.createObjectURL(file);
      const done = (fn, x) => { clearTimeout(to); v.onloadeddata = v.onerror = null; fn(x); };
      const to = setTimeout(() => done(rej, new Error("The video didn't load. Try again, or open it on a laptop.")), 60000);
      v.onerror = () => { URL.revokeObjectURL(url); done(rej, new Error("This device can't play that video format. Re-export it from Insta360 as MP4 (H.264 if offered, or 4K/5.7K), or use a laptop with Chrome or Safari.")); };
      v.onloadeddata = () => {
        if (!v.videoWidth || !isFinite(v.duration) || v.duration <= 0) { URL.revokeObjectURL(url); return done(rej, new Error("Couldn't read the video's length.")); }
        done(res, { video: v, dur: v.duration, w: v.videoWidth, h: v.videoHeight, close() { v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url); } });
      };
      v.src = url;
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
    return { blob, previewBlob, w: W, h: H };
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

  window.VideoWalk = { plan, open, grab, peek, videoTime };
})();
