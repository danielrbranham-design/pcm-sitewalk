/* Photo ↔ capture-point matching.
   Field log: the user taps "I'm at L1-07" (phone clock), then fires the camera (camera clock).
   We find the camera/phone clock offset that best lines the photo sequence up with the tap sequence,
   then do an order-preserving alignment (like sequence alignment with gaps) so skipped points and
   extra photos fall out naturally.  Pure function — unit-tested in Node (tools/test_match.js). */
(function (root) {
  const LAG = 6;          // typical seconds between tap and shutter
  const MIN_R = -12;      // photo may be at most this many s BEFORE the tap (after offset)
  const MAX_R = 120;      // ... and at most this many s after
  const GAP = 45;         // cost of leaving a photo or a tap unmatched (seconds-equivalent)
  const LOWCONF = 25;     // |residual - typical| above this → flag "time gap"

  function effectiveTaps(taps) {
    // latest tap per point wins
    const last = new Map();
    for (const t of taps) if (!last.has(t.pointId) || last.get(t.pointId).t <= t.t) last.set(t.pointId, t);
    return [...last.values()].sort((a, b) => a.t - b.t);
  }

  // order-preserving alignment for a given offset (seconds). photos/taps in seconds, sorted.
  function align(P, T, off) {
    const n = P.length, m = T.length;
    const W = m + 1;
    const C = new Float64Array((n + 1) * W);
    const B = new Uint8Array((n + 1) * W); // 1=match 2=skip photo 3=skip tap
    for (let i = 1; i <= n; i++) { C[i * W] = i * GAP; B[i * W] = 2; }
    for (let j = 1; j <= m; j++) { C[j] = j * GAP; B[j] = 3; }
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        let best = C[(i - 1) * W + j] + GAP, b = 2;
        const s = C[i * W + j - 1] + GAP;
        if (s < best) { best = s; b = 3; }
        const r = P[i - 1] - off - T[j - 1];
        if (r >= MIN_R && r <= MAX_R) {
          const c = C[(i - 1) * W + j - 1] + Math.min(GAP * 0.9, Math.abs(r - LAG) * 0.5);
          if (c < best) { best = c; b = 1; }
        }
        C[i * W + j] = best; B[i * W + j] = b;
      }
    }
    const pairs = [];
    let i = n, j = m;
    while (i > 0 || j > 0) {
      const b = B[i * W + j];
      if (b === 1) { pairs.push([i - 1, j - 1]); i--; j--; }
      else if (b === 2) i--;
      else j--;
    }
    pairs.reverse();
    return { cost: C[n * W + m], pairs };
  }

  function median(a) { const s = [...a].sort((x, y) => x - y); const k = s.length >> 1; return s.length ? (s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2) : 0; }

  /**
   * @param points [{id,label}] in walk order
   * @param taps   [{pointId, t(ms)}] as logged (re-taps allowed)
   * @param photos [{key, takenAt(ms|null), name}]
   * @param opts   {offsetSec?: number (force), mode?: 'auto'|'order'}
   */
  function match(points, taps, photos, opts) {
    opts = opts || {};
    const eff = effectiveTaps(taps);
    const tapped = new Set(eff.map((t) => t.pointId));
    const notTapped = points.filter((p) => !tapped.has(p.id)).map((p) => p.id);
    const withTime = photos.filter((p) => p.takenAt != null);
    let mode = opts.mode || "auto", reason = "";
    // Detect missing / export-looking timestamps
    if (mode === "auto") {
      if (!photos.length) mode = "time";
      else if (withTime.length < photos.length * 0.8) { mode = "order"; reason = "Most photos have no capture time, so they were matched in order."; }
      else if (eff.length >= 4 && withTime.length >= 4) {
        const ts = withTime.map((p) => p.takenAt), tt = eff.map((t) => t.t);
        const pSpan = (Math.max(...ts) - Math.min(...ts)) / 1000, tSpan = (tt[tt.length - 1] - tt[0]) / 1000;
        if (tSpan > 120 && pSpan < Math.max(30, 0.15 * tSpan)) { mode = "order"; reason = "Photo times are bunched together (they look like export times, not capture times), so photos were matched in order."; }
        else mode = "time";
      } else mode = "time";
    }
    const sortedPhotos = [...photos].sort((a, b) => {
      if (mode === "time" || (a.takenAt != null && b.takenAt != null)) { const d = (a.takenAt ?? Infinity) - (b.takenAt ?? Infinity); if (d) return d; }
      return String(a.name || "").localeCompare(String(b.name || ""), undefined, { numeric: true });
    });
    let offset = null, pairs = [];
    if (mode === "time" && sortedPhotos.length && eff.length) {
      const P = sortedPhotos.map((p) => p.takenAt / 1000), T = eff.map((t) => t.t / 1000);
      if (opts.offsetSec != null) offset = opts.offsetSec;
      else {
        // candidate offsets from every photo/tap pairing, keep the cheapest alignment
        let best = null;
        const seen = new Set();
        for (const p of P) for (const t of T) {
          const o = Math.round(p - t - LAG);
          if (seen.has(o)) continue; seen.add(o);
          const a = align(P, T, o);
          if (!best || a.cost < best.cost - 1e-9 || (Math.abs(a.cost - best.cost) < 1e-9 && Math.abs(o) < Math.abs(best.o))) best = { o, cost: a.cost };
        }
        offset = best.o;
        // refine: center residuals on LAG
        const a = align(P, T, offset);
        if (a.pairs.length) offset = Math.round(offset + median(a.pairs.map(([i, j]) => P[i] - offset - T[j])) - LAG);
      }
      const a = align(P, T, offset);
      pairs = a.pairs;
      // too few matches → order fallback
      if (opts.offsetSec == null && !opts.mode && pairs.length < Math.min(P.length, T.length) * 0.5) {
        mode = "order"; reason = "Photo times didn't line up with your taps, so photos were matched in order."; offset = null; pairs = [];
      }
    }
    const assignments = [];
    const usedPhotos = new Set();
    if (mode === "time") {
      const P = sortedPhotos.map((p) => p.takenAt / 1000), T = eff.map((t) => t.t / 1000);
      const res = pairs.map(([i, j]) => P[i] - offset - T[j]);
      const typ = median(res);
      pairs.forEach(([i, j], k) => {
        usedPhotos.add(i);
        const flags = [];
        if (Math.abs(res[k] - typ) > LOWCONF) flags.push("time-gap");
        assignments.push({ pointId: eff[j].pointId, photo: sortedPhotos[i].key, residual: Math.round(res[k]), tapT: eff[j].t, flags });
      });
    } else {
      const n = Math.min(sortedPhotos.length, eff.length);
      for (let k = 0; k < n; k++) {
        usedPhotos.add(k);
        assignments.push({ pointId: eff[k].pointId, photo: sortedPhotos[k].key, residual: null, tapT: eff[k].t, flags: sortedPhotos.length !== eff.length ? ["order-check"] : [] });
      }
    }
    const matchedPts = new Set(assignments.map((a) => a.pointId));
    const tappedNoPhoto = eff.filter((t) => !matchedPts.has(t.pointId)).map((t) => t.pointId);
    const extras = sortedPhotos.filter((_, i) => !usedPhotos.has(i)).map((p) => p.key);
    return { mode, reason, offsetSec: offset, assignments, extras, notTapped, tappedNoPhoto,
      lowConfidence: assignments.filter((a) => a.flags.length).length };
  }

  const Match = { match, effectiveTaps };
  if (typeof module !== "undefined" && module.exports) module.exports = Match; else root.Match = Match;
})(typeof self !== "undefined" ? self : this);
