/* Video walks: pull 360 frames out of an X4 timelapse (or normal) 360 video, in the browser (phone or laptop).
   How the video lines up with the walk — no camera clocks involved:
     - the phone records "Recording started" (rec.start) and "Recording stopped" (rec.end) taps
     - real walk time ÷ video length = how many real seconds each video second covers (the timelapse speed)
     - every "I'm at L1-07" tap → a moment in the video; frames between taps are spread along the line between dots
   A small offset (real seconds) can be nudged by eye when the first dot's frame isn't quite at the dot. */
(function () {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /** The moments to extract → { frames, segs }.
      taps: every dot tap of the walk (a dot can be passed more than once, e.g. a doorway in and back out — every pass is a
      checkpoint); the dot's 360 photo comes from its last pass, earlier passes become route frames.
      posOf(pointId) → {x,y}; every: seconds between route frames; motion: {steps:[ms], compass:[[ms,deg]]} from the phone.
      Between two taps, route frames are placed by the steps you took (so standing still doesn't smear frames along the line)
      and by the compass (so the path bends where you turned) — then fitted so the stretch starts and ends on the two dots. */
  function plan(taps, rec, posOf, every, motion) {
    const T = taps.filter((t) => t.t >= rec.start - 10000 && t.t <= rec.end + 10000 && posOf(t.pointId)).sort((a, b) => a.t - b.t);
    const real = T.filter((t) => !t.virtual); // virtual = a doorway you most likely walked back out through but didn't tap (see doorExits)
    const last = new Map(real.map((t) => [t.pointId, t]));
    const out = real.map((t) => (last.get(t.pointId) === t ? { kind: "360", pointId: t.pointId, t: t.t, ...posOf(t.pointId) } : { kind: "trail", t: t.t, ...posOf(t.pointId), pass: t.pointId }));
    const steps = (motion && motion.steps) || [], compass = (motion && motion.compass) || [];
    const heads = gyroHeadings((motion && motion.gyro) || [], compass); // gyro if we have it (steel and ducts don't bend it), else compass
    const segs = [];
    for (let i = 0; i < T.length - 1; i++) {
      const a = T[i], b = T[i + 1], sg = segment(a.t, b.t, posOf(a.pointId), posOf(b.pointId), steps, heads, motion);
      segs.push(sg);
      let prev = a.t;
      for (let t = a.t + every * 1000; t < b.t - every * 500; t += every * 1000) {
        if (sg.useSteps && sg.stepsBetween(prev, t) === 0) continue; // didn't move since the last frame: skip
        prev = t;
        out.push({ kind: "trail", t, seg: i, ...sg.at(t) });
      }
    }
    return { frames: out.sort((a, b) => a.t - b.t).map((f, i) => ({ ...f, seq: i })), segs };
  }
  /** Line the video up with the walk. A timelapse plays back at a fixed standard speed (X4 at 0.5 s per frame, 30 fps =
      15× real time), so snap the speed measured from the taps to the nearest standard one; whatever is left over is
      seconds the camera ran before "Camera is recording" was tapped (it's started first). The stop is assumed in sync
      ("press STOP, then tap"). → {scale, offset (real seconds), snapped}. Seen in the field: X4 started 2.4 s early →
      the old taps-only speed (14.67×) put the first photos ~2 s before the walker got there. */
  function syncGuess(real, dur) {
    const raw = real / dur;
    if (!(raw > 0) || !(dur > 0)) return { scale: raw || 1, offset: 0, snapped: false };
    const cand = [1];
    for (const iv of [0.2, 0.25, 0.3, 0.5, 1, 2, 3, 4, 5, 10, 15, 30, 60]) for (const fps of [24, 25, 29.97, 30, 50, 60]) cand.push(iv * fps);
    let best = null; for (const r of cand) { const e = Math.abs(r - raw) / r; if (!best || e < best.e) best = { r, e }; }
    if (best.e > 0.04) return { scale: raw, offset: 0, snapped: false }; // not a standard speed: keep the taps-only fit
    const offset = Math.round((dur * best.r - real) * 10) / 10;
    if (Math.abs(offset) > 20) return { scale: raw, offset: 0, snapped: false };
    return { scale: best.r, offset, snapped: true };
  }
  /** Rooms you walk into through a Doorway capture point and back out of: if the doorway wasn't tapped again on the way
      out, assume you left through it and add it as a (virtual) checkpoint, so photos in between go out the door, not
      through a wall. Timed by your steps, split by distance (room → door vs door → next capture point).
      Not added when you tapped Skip on "Back out" (log type "back-skip": left another way). */
  function doorExits(taps, isDoor, posOf, steps, log) {
    const T = taps.slice().sort((a, b) => a.t - b.t), out = [];
    const skipped = (log || []).filter((l) => l.type === "back-skip");
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    for (let i = 0; i < T.length; i++) {
      out.push(T[i]);
      const D = T[i - 1], X = T[i], N = T[i + 1];
      if (!D || !N || !isDoor(D.pointId) || isDoor(X.pointId) || N.pointId === D.pointId) continue;
      if (T.slice(0, i).filter((t) => t.pointId === D.pointId).length % 2 === 0) continue; // that doorway tap was walking back out, not in
      if (skipped.some((l) => l.pointId === D.pointId && l.t >= X.t && l.t <= N.t)) continue;
      const pd = posOf(D.pointId), px = posOf(X.pointId), pn = posOf(N.pointId);
      if (!pd || !px || !pn || d(px, pn) <= d(px, pd)) continue; // next spot is closer than the door: still in the same room
      const r = d(px, pd) / (d(px, pd) + d(pd, pn));
      const st = steps.filter((s) => s > X.t && s < N.t);
      const t = st.length >= 4 ? st[Math.min(st.length - 1, Math.round(r * st.length))] : X.t + (N.t - X.t) * r;
      out.push({ pointId: D.pointId, t, virtual: true });
    }
    return out;
  }
  /** Gyro headings, with the turn direction double-checked against the compass (big turns must agree); else compass. */
  function gyroHeadings(gyro, compass) {
    if (gyro.length < 5) return compass;
    let sign = 1;
    if (compass.length > 10) {
      let agree = 0;
      for (let k = 0; k + 7 < gyro.length; k += 7) {
        const g0 = gyro[k], g1 = gyro[k + 7], c0 = headingAt(compass, g0[0]), c1 = headingAt(compass, g1[0]);
        if (c0 == null || c1 == null) continue;
        const dg = g1[1] - g0[1], dc = ((c1 - c0) % 360 + 540) % 360 - 180;
        if (Math.abs(dg) > 30 && Math.abs(dc) > 30) agree += Math.sign(dg) === Math.sign(dc) ? 1 : -1;
      }
      if (agree < -1) sign = -1; // the compass clearly turns the other way: this phone reports rotation mirrored
    }
    // turn size: on some phones/grips the gyro reads turns too small (about half, seen on iPhone held tilted). The compass gets
    // the size of a turn about right even where steel bends its direction, so take the typical ratio over clear turns.
    let scale = 1;
    if (compass.length > 10) {
      const r = [];
      for (let k = 0; k + 7 < gyro.length; k += 3) {
        const g0 = gyro[k], g1 = gyro[k + 7], c0 = headingAt(compass, g0[0]), c1 = headingAt(compass, g1[0]);
        if (c0 == null || c1 == null) continue;
        const dg = (g1[1] - g0[1]) * sign, dc = ((c1 - c0) % 360 + 540) % 360 - 180;
        if (Math.abs(dc) > 35 && Math.abs(dg) > 10 && Math.sign(dg) === Math.sign(dc)) r.push(Math.abs(dc / dg));
      }
      if (r.length >= 3) { r.sort((x, y) => x - y); const med = r[r.length >> 1]; if (med > 1.25 || med < 0.8) scale = clamp(med, 0.6, 2.5); }
    }
    return gyro.map(([t, h]) => [t, h * sign * scale]);
  }
  const lowerCount = (arr, t) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= t) lo = m + 1; else hi = m; } return lo; };
  function headingAt(compass, t) {
    let lo = 0, hi = compass.length - 1, best = null;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (compass[m][0] < t) lo = m + 1; else hi = m - 1; }
    for (const k of [lo - 1, lo]) { const c = compass[k]; if (c && Math.abs(c[0] - t) < 2500 && (!best || Math.abs(c[0] - t) < Math.abs(best[0] - t))) best = c; }
    return best ? best[1] : null;
  }
  /** One stretch between two dot taps: where you were at time t. */
  function segment(ta, tb, A, B, steps, compass, opt) {
    const st = steps.slice(lowerCount(steps, ta), lowerCount(steps, tb));
    const useSteps = st.length >= 3;
    let pts = null, how = useSteps ? "steps" : "time", strideFit = null;
    const ppm = opt && opt.pxPerM, L = (opt && opt.stride) || 0.72;
    if (useSteps && compass.length && ppm > 0) {
      // Drawing scale known: trace the walk forward from the start at real size (steps × stride, gyro turns).
      // The stop spot turns the whole path to match and fixes the drift that built up (spread along the walk).
      let x = 0, y = 0; const raw = [[0, 0]];
      for (const s of st) { const h = headingAt(compass, s); if (h == null) continue; x += L * Math.sin(h * Math.PI / 180); y -= L * Math.cos(h * Math.PI / 180); raw.push([x, y]); }
      const R = Math.hypot(x, y), P = (raw.length - 1) * L, Dm = Math.hypot(B.x - A.x, B.y - A.y) / ppm;
      if (R > 0.4 * P && R > 5) strideFit = clamp(L * Dm / R, 0.5, 0.95); // learn the stride from a stop well away from the start
      // Stop well away from the start: stretching between start and stop (below) is just as good and can't be thrown off by
      // a wrong scale. Real size is for walks that double back, where stretching between two close spots blows up.
      if (raw.length > 3 && R > 1 && Dm > 1 && R <= 0.5 * P) {
        const rot = Math.atan2(B.x - A.x, -(B.y - A.y)) - Math.atan2(x, -y), cs = Math.cos(rot), sn = Math.sin(rot);
        const k = R > 0.3 * P ? clamp(Dm / R, 0.85, 1.15) : 1; // a little stride correction when the stop isn't right by the start
        const placed = raw.map(([px, py]) => [A.x + ppm * k * (px * cs - py * sn), A.y + ppm * k * (px * sn + py * cs)]);
        const end = placed[placed.length - 1], ex = B.x - end[0], ey = B.y - end[1], N = placed.length - 1;
        pts = placed.map(([px, py], i) => [px + ex * i / N, py + ey * i / N]);
        if (raw.length < st.length + 1) pts = null; // a gap in the headings: fall back below
        else how = "scaled";
      }
    }
    if (!pts && useSteps && compass.length) {
      let x = 0, y = 0; pts = [[0, 0]];
      for (const s of st) { const h = headingAt(compass, s); if (h == null) { pts = null; break; } x += Math.sin(h * Math.PI / 180); y -= Math.cos(h * Math.PI / 180); pts.push([x, y]); }
      const R = Math.hypot(x, y), D = Math.hypot(B.x - A.x, B.y - A.y);
      if (pts && R > 0.3 * st.length && D > 1) {
        const rot = Math.atan2(B.x - A.x, -(B.y - A.y)) - Math.atan2(x, -y), k = D / R, cs = Math.cos(rot), sn = Math.sin(rot);
        pts = pts.map(([px, py]) => [A.x + k * (px * cs - py * sn), A.y + k * (px * sn + py * cs)]);
        how = "path";
      } else pts = null; // walked around and back, or no usable compass: straight line, spaced by steps
    }
    // Capture points go at every turn and doorway, so the walk between two of them is nearly straight. If the shape from
    // the phone's motion swings far off the line (seen: room → doorway placed in the next room), don't trust it: use the
    // straight line, still spaced by your steps.
    if (pts && opt && opt.maxBend) { // (capture-point walks only: a path walk has just its start and stop, its shape is the point)
      const D = Math.hypot(B.x - A.x, B.y - A.y);
      const off = (p) => D > 1 ? Math.abs((B.x - A.x) * (A.y - p[1]) - (A.x - p[0]) * (B.y - A.y)) / D : 0;
      if (D > 1 && Math.max(...pts.map(off)) > opt.maxBend * D) { pts = null; how = "steps"; }
    }
    return {
      useSteps, how, steps: st.length, A, B, strideFit,
      stepsBetween: (t1, t2) => lowerCount(st, t2) - lowerCount(st, t1),
      at(t) {
        if (pts) { const n = lowerCount(st, t), p = pts[Math.min(n, pts.length - 1)]; return { x: Math.round(p[0]), y: Math.round(p[1]) }; }
        const f = useSteps ? lowerCount(st, t) / st.length : (t - ta) / (tb - ta);
        return { x: Math.round(A.x + (B.x - A.x) * f), y: Math.round(A.y + (B.y - A.y) * f) };
      }
    };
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

  /** How usable a frame looks: sharpness (edge strength) × exposure. Blurry or dark frames score low. */
  function quality(src) {
    const c = canvas(240, 120), g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(src, 0, 0, 240, 120);
    const d = g.getImageData(0, 0, 240, 120).data, L = new Float32Array(240 * 120);
    let sum = 0;
    for (let i = 0; i < L.length; i++) { L[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11; sum += L[i]; }
    let e = 0, n = 0;
    for (let y = 24; y < 96; y++) for (let x = 1; x < 239; x++) { const i = y * 240 + x; const lap = 4 * L[i] - L[i - 1] - L[i + 1] - L[i - 240] - L[i + 240]; e += lap * lap; n++; }
    const mean = sum / L.length, expo = mean < 25 ? 0.15 : mean > 235 ? 0.3 : 1 - Math.abs(mean - 120) / 240;
    return (e / n) * expo;
  }
  /** Tiny thumbnail signature — to tell "camera didn't move" (nearly identical frames). */
  function signature(src) {
    const c = canvas(64, 32), g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(src, 0, 0, 64, 32);
    const d = g.getImageData(0, 0, 64, 32).data, out = new Uint8Array(64 * 32);
    for (let i = 0; i < out.length; i++) out[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
    return out;
  }
  /** Average brightness difference (0–255) between two signatures. Standing still ≈ 0–4; walking a few steps ≫ that. */
  function change(a, b) { if (!a || !b) return 255; let t = 0; for (let i = 0; i < a.length; i++) t += Math.abs(a[i] - b[i]); return t / a.length; }

  /** One frame at video time vt → {blob, previewBlob, w, h, prof, sig, vt}. W: width of the viewing copy (2:1).
      pick: also look at the neighbouring video frames and keep the sharpest, best-exposed one. */
  async function grab(src, vt, W, PW, pick) {
    const v = src.video;
    vt = clamp(vt, 0, Math.max(0, src.dur - 0.04));
    if (pick) {
      const step = 1 / 30; let best = vt, bq = -1;
      for (const o of [0, -step, step]) {
        const t = clamp(vt + o, 0, Math.max(0, src.dur - 0.04));
        await seek(v, t); await nextFrame(v);
        const q = quality(v) * (o === 0 ? 1.05 : 1); // small preference for the exact moment
        if (q > bq) { bq = q; best = t; }
      }
      vt = best;
    }
    await seek(v, vt);
    await nextFrame(v);
    W = Math.min(W, src.w); const H = Math.round(W / 2);
    const c = canvas(W, H); c.getContext("2d").drawImage(v, 0, 0, W, H);
    const blob = await toBlob(c, 0.85);
    const p = canvas(PW, PW / 2); p.getContext("2d").drawImage(c, 0, 0, PW, PW / 2);
    const previewBlob = await toBlob(p, 0.8);
    return { blob, previewBlob, w: W, h: H, prof: profile(c), sig: signature(c), vt };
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

  // ---------- the phone's motion sensors during a video walk ----------
  /** Ask iPhone for motion access now (must be inside a tap), so the question comes before recording starts, not after. */
  function askMotion() {
    if (window.__motionOk) return Promise.resolve(true);
    const asks = [];
    try {
      if (window.DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === "function") asks.push(DeviceMotionEvent.requestPermission());
      if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === "function") asks.push(DeviceOrientationEvent.requestPermission());
    } catch (e) {}
    if (!asks.length) return Promise.resolve(true); // Android/computers: nothing to ask
    return Promise.all(asks.map((q) => q.catch(() => "denied"))).then((r) => { if (r[0] === "granted") window.__motionOk = true; return r[0] === "granted"; });
  }
  /** Step counter (from the accelerometer) + compass samples. start() must be called from a tap (iPhone asks permission). */
  /** Which way the phone points, from deviceorientation alpha/beta/gamma (W3C formula; on iPhone alpha starts at an arbitrary
      zero, so this is a relative heading). Clockwise degrees, like a compass. */
  function devHeading(alpha, beta, gamma) {
    const r = Math.PI / 180, cA = Math.cos(alpha * r), sA = Math.sin(alpha * r), sB = Math.sin(beta * r), cG = Math.cos(gamma * r), sG = Math.sin(gamma * r);
    const rA = -cA * sG - sA * sB * cG, rB = -sA * sG + cA * sB * cG;
    let h = Math.atan(rA / rB); if (rB < 0) h += Math.PI; else if (rA < 0) h += 2 * Math.PI;
    return h / r;
  }
  function motion(seed) {
    let lastO = 0, up = false, lastStep = 0, lastC = 0, gx = 0, gy = 0, gz = -9.81, yaw = 0, lastT = 0, lastG = 0, lastA = 0;
    let vs = 0, mean = 0, varr = 0.25, peak = 0; // vertical bounce: smoothed value, running mean and variance (adapts to how the phone is held)
    const M = { on: false, steps: ((seed && seed.steps) || []).slice(), compass: ((seed && seed.compass) || []).slice(), gyro: ((seed && seed.gyro) || []).slice(),
      accel: ((seed && seed.accel) || []).slice(), orient: ((seed && seed.orient) || []).slice(), keepRaw: !!(seed && seed.keepRaw), onStep: null };
    if (M.gyro.length) yaw = M.gyro[M.gyro.length - 1][1];
    const m = (e) => {
      const a = e.accelerationIncludingGravity; if (!a || a.x == null) return;
      // turning: rotation rate around "down" (gravity), so it works however the phone is tilted. Integrated → heading (relative)
      const now0 = Date.now(), rr = e.rotationRate;
      gx = gx * 0.97 + a.x * 0.03; gy = gy * 0.97 + a.y * 0.03; gz = gz * 0.97 + a.z * 0.03; // "down", slow enough not to follow footstep bounce
      if (rr && rr.alpha != null && lastT) {
        const gn = Math.hypot(gx, gy, gz) || 9.81, dt = Math.min(0.2, (now0 - lastT) / 1000);
        yaw += ((rr.beta || 0) * gx + (rr.gamma || 0) * gy + (rr.alpha || 0) * gz) / gn * dt; // + = turned right (iPhone axes)
        if (now0 - lastG >= 300) { lastG = now0; M.gyro.push([now0, Math.round(yaw * 10) / 10]); }
      }
      lastT = now0;
      // steps: the up-and-down bounce along "down" (gravity), compared with its own recent size — so a phone held steady
      // in the hand (small bounces) counts as well as one swinging in a pocket (big bounces)
      const now = Date.now(), gn0 = Math.hypot(gx, gy, gz) || 9.81;
      const vert = (a.x * gx + a.y * gy + a.z * gz) / gn0 - gn0; // + = pushed up
      vs = vs * 0.6 + vert * 0.4;
      mean = mean * 0.98 + vs * 0.02; const d = vs - mean; varr = varr * 0.98 + d * d * 0.02;
      const sd = Math.sqrt(varr), hi = Math.max(0.25, 0.6 * sd);
      if (!up && d > hi && now - lastStep > 260) { up = true; peak = d; }
      else if (up) { if (d > peak) peak = d; if (d < -0.3 * hi) { up = false; if (now - lastStep > 260) { lastStep = now; M.steps.push(now); if (M.onStep) M.onStep(M.steps.length); } } }
      if (M.keepRaw && now - lastA >= 40) { lastA = now; M.accel.push([now, Math.round(vert * 100) / 100]); } // raw bounce, 25/s, for tuning
    };
    const o = (e) => {
      const now = Date.now();
      // iPhone's own direction tracking (gyro + accelerometer, tilt handled by the phone): recorded alongside, to compare
      if (e.type === "deviceorientation" && e.alpha != null && e.beta != null && e.gamma != null && now - lastO >= 300) {
        lastO = now; let h = devHeading(e.alpha, e.beta, e.gamma);
        if (!isFinite(h)) h = null; // phone lying perfectly flat: no "pointing" direction
        else if (M.orient.length) { const p = M.orient[M.orient.length - 1][1]; h = p + ((h - p) % 360 + 540) % 360 - 180; } // keep it continuous (no 359 → 0 jumps)
        if (h != null) M.orient.push([now, Math.round(h * 10) / 10]);
      }
      if (now - lastC < 400) return;
      let h = e.webkitCompassHeading; if ((h == null || isNaN(h)) && e.absolute && e.alpha != null) h = 360 - e.alpha;
      if (h == null || isNaN(h)) return;
      lastC = now; M.compass.push([now, Math.round(h)]);
    };
    M.start = () => {
      const asks = [];
      if (window.__motionOk) { // already allowed since the app opened: don't ask iPhone again
        if (!M.on) { addEventListener("devicemotion", m); addEventListener("deviceorientation", o); addEventListener("deviceorientationabsolute", o); M.on = true; }
        return Promise.resolve(true);
      }
      try {
        if (window.DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === "function") asks.push(DeviceMotionEvent.requestPermission());
        if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === "function") asks.push(DeviceOrientationEvent.requestPermission());
      } catch (e) {}
      return Promise.all(asks.map((p) => p.catch(() => "denied"))).then((r) => {
        if (r.length && r[0] !== "granted") return false;
        window.__motionOk = true;
        if (!M.on) { addEventListener("devicemotion", m); addEventListener("deviceorientation", o); addEventListener("deviceorientationabsolute", o); M.on = true; }
        return true;
      });
    };
    M.stop = () => { removeEventListener("devicemotion", m); removeEventListener("deviceorientation", o); removeEventListener("deviceorientationabsolute", o); M.on = false; };
    return M;
  }

  window.VideoWalk = { motion, askMotion, plan, doorExits, syncGuess, gyroHeadings, devHeading, open, grab, peek, show, videoTime, profile, rotation, facing, quality, signature, change };
})();
