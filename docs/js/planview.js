/* PlanView — smooth pan/zoom drawing viewer with pins, clustering, route and view cone.
   Pointer events: 1 finger pan (+inertia), 2 finger pinch, double-tap zoom, wheel/trackpad zoom. */
(function () {
  const SVGNS = "http://www.w3.org/2000/svg";

  class PlanView {
    constructor(container, opts) {
      this.o = Object.assign({ interactive: true, minPx: 0, maxScale: 1.6, cluster: true, pad: 16 }, opts);
      this.el = document.createElement("div");
      this.el.className = "plan-stage";
      this.layer = document.createElement("div");
      this.layer.className = "plan-layer";
      this.layer.style.width = this.o.width + "px";
      this.layer.style.height = this.o.height + "px";
      const srcs = this.o.srcs;
      this.imgs = srcs.map((src, i) => {
        const im = new Image();
        im.decoding = "async";
        im.alt = "";
        im.draggable = false;
        if (i > 0) im.className = "full";
        im.onload = () => { if (i > 0) im.classList.add("ready"); if (i === 0 && this.loadingEl) this.loadingEl.remove(); };
        im.onerror = () => { if (i === 0 && this.loadingEl) this.loadingEl.textContent = "Drawing unavailable offline"; };
        if (i === 0 || !this.o.deferFull) im.src = src;
        this.layer.appendChild(im);
        return im;
      });
      this.svg = document.createElementNS(SVGNS, "svg");
      this.svg.setAttribute("class", "plan-overlay");
      this.el.appendChild(this.layer);
      this.el.appendChild(this.svg);
      this.loadingEl = document.createElement("div");
      this.loadingEl.className = "plan-loading";
      this.loadingEl.textContent = this.o.loadingText || "Loading drawing…";
      this.el.appendChild(this.loadingEl);
      container.appendChild(this.el);
      this.s = 0.1; this.tx = 0; this.ty = 0;
      this.pins = []; this.route = []; this.selected = null;  this.trail = [];
      this.pointers = new Map();
      this._raf = 0;
      if (this.o.interactive) this._bind();
      this.ro = new ResizeObserver(() => this._resized());
      this.ro.observe(this.el);
      this._resized(true);
    }

    destroy() { this.ro.disconnect(); cancelAnimationFrame(this._raf); cancelAnimationFrame(this._inertia); this.el.remove(); }
    setInteractive(on) {
      if (on && !this._bound) this._bind();
      this.o.interactive = on;
    }

    // ----- geometry -----
    get vw() { return this.el.clientWidth; }
    get vh() { return this.el.clientHeight; }
    /** Height covered at the bottom by a card over the drawing (insetBottom): fitting and centering use the rest. */
    get vhv() { return Math.max(120, this.vh - (this.o.insetBottom || 0)); }
    fitScale() { return Math.min((this.vw - this.o.pad * 2) / this.o.width, (this.vhv - this.o.pad * 2) / this.o.height); }
    fit(animate) { const s = this.fitScale(); this._to(s, (this.vw - this.o.width * s) / 2, this.o.alignTop ? this.o.pad : (this.vhv - this.o.height * s) / 2, animate); }
    centerOn(x, y, s, animate) { s = s || this.s; this._to(s, this.vw / 2 - x * s, this.vhv / 2 - y * s, animate); }
    fitBounds(x0, y0, x1, y1, animate, maxS) {
      const s = Math.min(maxS || this.o.maxScale, (this.vw - 80) / Math.max(1, x1 - x0), (this.vhv - 80) / Math.max(1, y1 - y0));
      // a wide floor on a tall phone: sit it at the top (under the header) instead of floating mid-screen
      if (this.o.alignTop && (y1 - y0) * s < this.vhv - 60) { this._to(s, this.vw / 2 - (x0 + x1) / 2 * s, 12 - y0 * s, animate); return; }
      this.centerOn((x0 + x1) / 2, (y0 + y1) / 2, s, animate);
    }
    toSheet(sx, sy) { return [(sx - this.tx) / this.s, (sy - this.ty) / this.s]; }
    toScreen(x, y) { return [x * this.s + this.tx, y * this.s + this.ty]; }
    _resized(first) {
      if (!this.vw) return;
      if (first || !this._lastW) { this._lastW = this.vw; this._lastH = this.vh; if (this.o.initial) this.o.initial(this); else this.fit(); return; }
      // keep center point
      const c = this.toSheet(this._lastW / 2, this._lastH / 2);
      this._lastW = this.vw; this._lastH = this.vh;
      this.s = this._clampS(this.s);
      this.tx = this.vw / 2 - c[0] * this.s; this.ty = this.vh / 2 - c[1] * this.s;
      this._apply();
    }
    _clampS(s) { const f = this.fitScale(); return Math.max(f * 0.85, Math.min(this.o.maxScale, s)); }
    _clampT() {
      const w = this.o.width * this.s, h = this.o.height * this.s, m = 0.35;
      const minX = Math.min(this.vw * m, this.vw - w) - (w > this.vw ? w * 0 : 0);
      // keep at least ~35% of viewport covered by the drawing
      const lx = this.vw * (1 - m) - w, hx = this.vw * m;
      const ly = this.vh * (1 - m) - h, hy = this.vh * m;
      if (w < this.vw) this.tx = Math.max(Math.min(this.tx, this.vw - w), 0); else this.tx = Math.max(lx, Math.min(hx, this.tx));
      if (h < this.vh) this.ty = Math.max(Math.min(this.ty, this.vh - h), 0); else this.ty = Math.max(ly, Math.min(hy, this.ty));
    }
    _to(s, tx, ty, animate) {
      cancelAnimationFrame(this._inertia);
      if (!animate) { this.s = s; this.tx = tx; this.ty = ty; this._clampT(); this._apply(); return; }
      const a = { s: this.s, tx: this.tx, ty: this.ty }, t0 = performance.now(), D = 320;
      const step = (now) => {
        const k = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - k, 3);
        // interpolate in log-scale for natural zoom
        this.s = Math.exp(Math.log(a.s) + (Math.log(s) - Math.log(a.s)) * e);
        const cx = (this.vw / 2 - a.tx) / a.s + (((this.vw / 2 - tx) / s) - (this.vw / 2 - a.tx) / a.s) * e;
        const cy = (this.vh / 2 - a.ty) / a.s + (((this.vh / 2 - ty) / s) - (this.vh / 2 - a.ty) / a.s) * e;
        this.tx = this.vw / 2 - cx * this.s; this.ty = this.vh / 2 - cy * this.s;
        if (k >= 1) { this.s = s; this.tx = tx; this.ty = ty; this._clampT(); }
        this._apply();
        if (k < 1) this._inertia = requestAnimationFrame(step);
      };
      this._inertia = requestAnimationFrame(step);
    }
    zoomAt(factor, sx, sy, animate) {
      const s = this._clampS(this.s * factor);
      const [x, y] = this.toSheet(sx, sy);
      this._to(s, sx - x * s, sy - y * s, animate);
    }
    _apply() {
      this.layer.style.transform = `translate3d(${this.tx}px,${this.ty}px,0) scale(${this.s})`;
      if (!this._full && this.s * this.o.width > (this.o.mdWidth || 2400) * 0.9) this._loadFull();
      this._schedule();
      if (this.o.onView) this.o.onView(this);
    }
    _loadFull() {
      if (this._full) return; this._full = true;
      if (!(this.o.deferFull && this.imgs[1] && !this.imgs[1].src)) return;
      // Unpack the full-size drawing OFF screen first and swap it in only when it's ready. Setting it on the
      // on-screen image made iPhone Safari blank the whole drawing for a few seconds while it decoded (~65 MB).
      const im = new Image(); im.alt = ""; im.draggable = false; im.className = "full"; im.src = this.o.srcs[1];
      const swap = () => { if (!this.imgs[1] || !this.imgs[1].parentNode) return; this.layer.replaceChild(im, this.imgs[1]); this.imgs[1] = im; requestAnimationFrame(() => im.classList.add("ready")); };
      (im.decode ? im.decode() : new Promise((r, j) => { im.onload = r; im.onerror = j; })).then(swap, () => {});
    }
    _schedule() { if (!this._pending) { this._pending = true; this._raf = requestAnimationFrame(() => { this._pending = false; this.draw(); }); } }

    // ----- data -----
    setPins(pins) { this.pins = pins || []; this._schedule(); }
    setRoute(route, color) { this.route = route || []; this.routeColor = color; this._schedule(); }
    setSelected(sel) { this.selected = sel; this._schedule(); } // {x,y,yaw,hfov,color}
    /** Video-walk frames between dots: [{id,x,y,on}] — small tappable dots along the route. */
    setTrail(t) { this.trail = t || []; this._schedule(); }

    clusters() {
      const out = [];
      const R = this.o.cluster ? 26 * Math.max(0.6, Math.min(1, this.s / 0.3)) : 0; // smaller dots when zoomed out → merge less
      for (const p of this.pins) {
        const [sx, sy] = this.toScreen(p.x, p.y);
        let c = null;
        if (R) for (const k of out) { if (k.group === p.group && Math.hypot(k.sx - sx, k.sy - sy) < R) { c = k; break; } }
        if (c) { c.items.push(p); c.sx = (c.sx * (c.items.length - 1) + sx) / c.items.length; c.sy = (c.sy * (c.items.length - 1) + sy) / c.items.length; }
        else out.push({ sx, sy, items: [p], group: p.group });
      }
      return out;
    }

    draw() {
      const w = this.vw, h = this.vh;
      let html = "";
      const showNums = this.s > 0.34;
      // zoomed out over a whole floor: smaller, quieter dots (k 0.6–1), so 60 capture points don't turn into a pile of bubbles
      const k = Math.max(0.6, Math.min(1, this.s / 0.3));
      // route
      if (this.route.length > 1) {
        const pts = this.route.map((p) => this.toScreen(p[0], p[1]).map((v) => v.toFixed(1)).join(",")).join(" ");
        const c = this.routeColor || "var(--accent)";
        html += `<polyline points="${pts}" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>`;
        html += `<polyline points="${pts}" fill="none" stroke="${c}" stroke-width="3" stroke-dasharray="1 7" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
      // video trail (under pins)
      for (const t of this.trail) {
        const [tx, ty] = this.toScreen(t.x, t.y);
        if (tx < -10 || ty < -10 || tx > w + 10 || ty > h + 10) continue;
        html += `<circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="${t.on ? 7 : 4.5 * k}" fill="${t.on ? "#f26b1d" : "#0e4b8d"}" stroke="#fff" stroke-width="${t.on ? 2.5 : 1.5 * k}"${!t.on && k < 0.85 ? ' opacity=".55"' : ""}/>`;
      }
      // cone (under pins)
      const sel = this.selected;
      if (sel && sel.yaw != null) {
        const [cx, cy] = this.toScreen(sel.x, sel.y);
        const R = this.o.coneR || 56, half = ((sel.hfov || 90) / 2) * Math.PI / 180, y = sel.yaw * Math.PI / 180;
        const a0 = y - half, a1 = y + half;
        const p0 = [cx + Math.sin(a0) * R, cy - Math.cos(a0) * R], p1 = [cx + Math.sin(a1) * R, cy - Math.cos(a1) * R];
        html += `<defs><radialGradient id="cg" cx="${cx}" cy="${cy}" r="${R}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${sel.color || "#f26b1d"}" stop-opacity=".75"/><stop offset="1" stop-color="${sel.color || "#f26b1d"}" stop-opacity=".08"/></radialGradient></defs>`;
        html += `<path d="M${cx},${cy} L${p0[0]},${p0[1]} A${R},${R} 0 0,1 ${p1[0]},${p1[1]} Z" fill="url(#cg)" stroke="${sel.color || "#f26b1d"}" stroke-width="1.5" stroke-opacity=".7"/>`;
      }
      // pins / clusters
      this._clusters = this.clusters();
      const labels = [];
      // a doorway capture point is a rounded square; every other one is a circle
      const dot = (x, y, r, fill, stroke, sw, door, dim) => door
        ? `<rect x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}" rx="${r * 0.35}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dim ? ' opacity=".45"' : ""}/>`
        : `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${dim ? ' opacity=".45"' : ""}/>`;
      const showLabels = this.o.labels === "always" || (this.o.labels === "zoom" && this.s > 0.16);
      const COL = { done: "#2e7d32", next: "#f26b1d", skip: "#9aa3ad", empty: "#ffffff", sel: "#f26b1d" };
      for (const c of this._clusters) {
        if (c.sx < -40 || c.sy < -40 || c.sx > w + 40 || c.sy > h + 40) continue;
        const p = c.items[0];
        const col = p.color || COL[p.style] || "#0e4b8d";
        if (c.items.length > 1) {
          html += `<circle cx="${c.sx}" cy="${c.sy}" r="${Math.round(15 * k)}" fill="${col}" stroke="#fff" stroke-width="${2.5 * k}"/>`;
          html += `<text x="${c.sx}" y="${c.sy + 4 * k}" text-anchor="middle" font-size="${(12.5 * k).toFixed(1)}" font-weight="800" fill="#fff" font-family="system-ui,sans-serif">${c.items.length}</text>`;
          continue;
        }
        const isSel = (sel && sel.id === p.id) || p.style === "sel";
        if (p.style === "next") {
          html += `<circle cx="${c.sx}" cy="${c.sy}" r="16" fill="none" stroke="#f26b1d" stroke-width="4"><animate attributeName="r" values="14;30;14" dur="1.6s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;0;1" dur="1.6s" repeatCount="indefinite"/></circle>`;
          html += dot(c.sx, c.sy, 14, "#f26b1d", "#fff", 3.5, p.door);
        } else if (p.style === "empty") {
          html += `<circle cx="${c.sx}" cy="${c.sy}" r="${showNums ? 9 : 7}" fill="#fff" stroke="#6b7682" stroke-width="2.5" stroke-dasharray="3 2.5"/>`;
        } else {
          if (isSel) html += `<circle cx="${c.sx}" cy="${c.sy}" r="18" fill="${sel && sel.color || "#f26b1d"}" opacity=".25"/>`;
          const r = isSel ? 11 : (showNums || p.style === "done" ? 10 : 7) * k;
          if (p.ring && !isSel) html += dot(c.sx, c.sy, r + 3.5 * k, "#fff", "#f26b1d", 2.5 * k, p.door); // has photos: tap to look around
          html += dot(c.sx, c.sy, r, isSel ? (sel && sel.color || "#f26b1d") : col, "#fff", isSel ? 3.5 : 2.5, p.door, p.dim);
          if (p.style === "done") html += `<path d="M${c.sx - 4.5},${c.sy} l3,3.2 l6,-6.4" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`;
          else if (showNums && p.n != null && !p.label) html += `<text x="${c.sx}" y="${c.sy + 4}" text-anchor="middle" font-size="11" font-weight="800" fill="#fff" font-family="system-ui,sans-serif">${p.n}</text>`;
        }
        if (p.label && (showLabels || p.style === "next" || isSel)) labels.push([c.sx, c.sy, p.label, p.style === "next" || isSel]);
      }
      for (const [x, y, t, hi] of labels) {
        const tw = t.length * 7.6 + 12;
        html += `<g transform="translate(${x + 15},${y - 11})"><rect width="${tw}" height="22" rx="6" fill="${hi ? "#f26b1d" : "#13171c"}" opacity=".9"/><text x="${tw / 2}" y="15.5" text-anchor="middle" font-size="12.5" font-weight="800" fill="#fff" font-family="system-ui,sans-serif">${t.replace(/[<&]/g, "")}</text></g>`;
      }
      this.svg.innerHTML = html;
    }

    hit(sx, sy) {
      let best = null, bd = 26;
      for (const c of this._clusters || []) {
        const d = Math.hypot(c.sx - sx, c.sy - sy);
        if (d < bd) { bd = d; best = c; }
      }
      if (!best && this.trail.length) { // trail dots are smaller: tap within 16 px
        let tb = null, td = 16;
        for (const t of this.trail) { const [tx, ty] = this.toScreen(t.x, t.y); const d = Math.hypot(tx - sx, ty - sy); if (d < td) { td = d; tb = t; } }
        if (tb) best = { sx, sy, items: [{ ...tb, trail: true }] };
      }
      return best;
    }

    // ----- input -----
    _bind() {
      this._bound = true;
      const el = this.el;
      const pos = (e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      let pan = null, pinch = null, moved = 0, t0 = 0, vel = [0, 0], last = null, lastTap = null, drag = null;
      el.addEventListener("pointerdown", (e) => {
        if (!this.o.interactive) return;
        el.setPointerCapture(e.pointerId);
        this.pointers.set(e.pointerId, pos(e));
        cancelAnimationFrame(this._inertia);
        if (this.pointers.size === 1) {
          const [x, y] = pos(e);
          pan = { x, y, tx: this.tx, ty: this.ty }; moved = 0; t0 = performance.now(); vel = [0, 0]; last = { x, y, t: t0 };
          drag = null;
          if (this.o.onDragStart) { const c = this.hit(x, y); if (c && c.items.length === 1 && this.o.onDragStart(c.items[0])) drag = { pin: c.items[0] }; }
        } else if (this.pointers.size === 2) {
          if (drag) { if (this.o.onDragCancel) this.o.onDragCancel(drag.pin); drag = null; } // pinch started on a dot: zoom, don't move it
          const [a, b] = [...this.pointers.values()];
          pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], s: this.s, tx: this.tx, ty: this.ty };
          moved = 99;
        }
        el.classList.add("dragging");
      });
      el.addEventListener("pointermove", (e) => {
        if (!this.pointers.has(e.pointerId)) { // mouse just hovering: a pointing hand over anything you can click (dots, path frames)
          if (e.pointerType === "mouse" && !e.buttons) { const [x, y] = pos(e); const c = this.hit(x, y); const cur = c ? "pointer" : ""; if (el.style.cursor !== cur) el.style.cursor = cur; }
          return;
        }
        this.pointers.set(e.pointerId, pos(e));
        if (this.pointers.size >= 2 && pinch) {
          const [a, b] = [...this.pointers.values()];
          const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
          const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          const s = this._clampS(pinch.s * d / pinch.d);
          const x = (pinch.m[0] - pinch.tx) / pinch.s, y = (pinch.m[1] - pinch.ty) / pinch.s;
          this.s = s; this.tx = m[0] - x * s; this.ty = m[1] - y * s; this._clampT(); this._apply();
        } else if (pan && drag) {
          const [x, y] = pos(e);
          moved = Math.max(moved, Math.hypot(x - pan.x, y - pan.y));
          if (moved >= 10) { const q = this.toSheet(x, y); drag.moved = true; this.o.onDragMove && this.o.onDragMove(drag.pin, q[0], q[1]); }
        } else if (pan) {
          const [x, y] = pos(e);
          moved = Math.max(moved, Math.hypot(x - pan.x, y - pan.y));
          this.tx = pan.tx + (x - pan.x); this.ty = pan.ty + (y - pan.y); this._clampT(); this._apply();
          const now = performance.now();
          if (now - last.t > 0) { vel = [(x - last.x) / (now - last.t), (y - last.y) / (now - last.t)]; }
          last = { x, y, t: now };
        }
      });
      const end = (e) => {
        if (!this.pointers.has(e.pointerId)) return;
        const p = this.pointers.get(e.pointerId);
        this.pointers.delete(e.pointerId);
        if (this.pointers.size === 1) {
          // continue panning with remaining finger
          const [q] = [...this.pointers.values()];
          pan = { x: q[0], y: q[1], tx: this.tx, ty: this.ty }; pinch = null; last = { x: q[0], y: q[1], t: performance.now() }; vel = [0, 0];
          return;
        }
        if (this.pointers.size > 0) return;
        el.classList.remove("dragging");
        const dt = performance.now() - t0;
        if (drag && drag.moved) { const q = this.toSheet(p[0], p[1]); this.o.onDragEnd && this.o.onDragEnd(drag.pin, q[0], q[1]); drag = null; pan = null; return; }
        drag = null;
        if (pan && moved < 9 && dt < 450 && e.type === "pointerup") {
          this._tap(p[0], p[1], lastTap);
          lastTap = { x: p[0], y: p[1], t: performance.now() };
        } else if (pan && performance.now() - last.t < 80 && Math.hypot(vel[0], vel[1]) > 0.15) {
          this._fling(vel);
        }
        pan = null; pinch = null;
      };
      el.addEventListener("pointerup", end);
      el.addEventListener("pointercancel", end);
      el.addEventListener("wheel", (e) => {
        if (!this.o.interactive) return;
        e.preventDefault();
        const [x, y] = pos(e);
        const k = e.ctrlKey ? 0.012 : 0.0022;
        this.zoomAt(Math.exp(-e.deltaY * k), x, y, false);
      }, { passive: false });
      // Safari trackpad pinch
      el.addEventListener("gesturestart", (e) => e.preventDefault());
    }
    _fling(v) {
      let [vx, vy] = v; let prev = performance.now();
      const step = (now) => {
        const dt = Math.min(32, now - prev); prev = now;
        this.tx += vx * dt; this.ty += vy * dt; this._clampT(); this._apply();
        const f = Math.pow(0.94, dt / 16); vx *= f; vy *= f;
        if (Math.hypot(vx, vy) > 0.02) this._inertia = requestAnimationFrame(step);
      };
      this._inertia = requestAnimationFrame(step);
    }
    _tap(x, y, lastTap) {
      const c = this.hit(x, y);
      if (c) {
        if (c.items.length > 1) {
          let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
          for (const p of c.items) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
          const span = Math.max(x1 - x0, y1 - y0, 1);
          const s = this._clampS(Math.max(this.s * 2.2, Math.min(this.o.maxScale, 90 / span)));
          this.centerOn((x0 + x1) / 2, (y0 + y1) / 2, s, true);
          return;
        }
        if (this.o.onPin) { this.o.onPin(c.items[0]); return; }
      }
      const pt = this.toSheet(x, y);
      if (this.o.onTap) { this.o.onTap(pt[0], pt[1]); }
      else if (lastTap && performance.now() - lastTap.t < 320 && Math.hypot(lastTap.x - x, lastTap.y - y) < 30) {
        this.zoomAt(2.2, x, y, true);
      }
    }
  }
  window.PlanView = PlanView;
})();
