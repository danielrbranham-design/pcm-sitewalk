/* PCM SiteWalk 360 — Capture Points. Hash router + screens. Works fully offline/local; optional team sync. */
(function () {
  const CFG = window.APP_CONFIG;
  const $app = document.getElementById("app");
  let cleanup = null;
  const memory = { lastView: {}, savedHeading: null, importBuf: null };
  let EMBEDDED = false;
  try { EMBEDDED = window.self !== window.top; } catch (e) { EMBEDDED = true; }
  if (EMBEDDED) document.documentElement.classList.add("embedded");

  // ---------- utils ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function fmtDate(d, short) { if (!d) return ""; const [y, m, dd] = d.split("-").map(Number); return short ? `${MON[m - 1]} ${dd}` : `${MON[m - 1]} ${dd}, ${y}`; }
  function fmtTime(ms, secs) {
    if (ms == null) return "—";
    const d = new Date(ms), h = d.getHours();
    return `${((h + 11) % 12) + 1}:${String(d.getMinutes()).padStart(2, "0")}${secs === false ? "" : ":" + String(d.getSeconds()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  }
  function localDate(ms) { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
  const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const norm = (d) => ((d % 360) + 360) % 360;
  const card = (deg) => COMPASS[Math.round(norm(deg) / 45) % 8];
  /** A short haptic tap to confirm an action without looking (taps at capture points, photo saved, recording started).
      Android: the vibration motor. iPhone (Safari has no vibration API): flipping a hidden toggle switch plays the system haptic (iOS 18+). */
  const haptic = () => {
    try { if (navigator.vibrate && navigator.vibrate(35)) return; } catch (e) {}
    // iPhone: a switch inside its label, added fresh each time, clicked within the tap, then removed (the pattern known to work on iOS 18+)
    try {
      const lbl = document.createElement("label"); lbl.ariaHidden = "true"; lbl.style.display = "none";
      const inp = document.createElement("input"); inp.type = "checkbox"; inp.setAttribute("switch", ""); lbl.appendChild(inp);
      document.head.appendChild(lbl); lbl.click(); document.head.removeChild(lbl);
    } catch (e) {}
  };
  function toast(msg, ms) { const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), ms || 2400); }
  function qs() { const q = location.hash.split("?")[1] || ""; return Object.fromEntries(new URLSearchParams(q)); }
  function go(h, replace) { if (replace) location.replace(h); else location.hash = h; }
  const pad2 = (n) => String(n).padStart(2, "0");
  function sheetModal(html, label) {
    const s = document.createElement("div");
    s.className = "scrim";
    s.innerHTML = `<div class="sheet" role="dialog" aria-label="${esc(label || "Dialog")}"><div class="grab"></div>${html}</div>`;
    document.body.appendChild(s);
    markForm(s);
    const born = performance.now();
    // ignore the ghost click that follows the tap which opened this dialog (touch → pointerup → click)
    s.addEventListener("click", (e) => { if (performance.now() - born < 400) { if (e.target === s) e.stopImmediatePropagation(); return; } if (e.target === s || e.target.closest("[data-close]")) s.remove(); }, true);
    // computer: Esc closes the top dialog the same way as clicking outside it (counts as Cancel)
    const onEsc = (e) => {
      if (!s.isConnected) return document.removeEventListener("keydown", onEsc);
      const all = document.querySelectorAll(".scrim");
      if (e.key === "Escape" && all[all.length - 1] === s && performance.now() - born >= 400) { e.preventDefault(); e.stopPropagation(); s.dispatchEvent(new MouseEvent("click", { bubbles: true })); }
    };
    document.addEventListener("keydown", onEsc);
    return s;
  }
  // Forms with text fields: on phones the on-screen keyboard covers the bottom of the screen, so these
  // dialogs sit at the TOP and are sized to the visible area above the keyboard (visualViewport).
  function markForm(s) {
    if (!s.querySelector('input[type="text"], textarea')) return;
    s.classList.add("form");
    s.addEventListener("focusin", (e) => {
      if (e.target.matches("input, textarea")) setTimeout(() => e.target.scrollIntoView({ block: "center", behavior: "smooth" }), 300);
    });
  }
  if (window.visualViewport) {
    const vv = window.visualViewport;
    const fit = () => { document.documentElement.style.setProperty("--vvh", vv.height + "px"); document.documentElement.style.setProperty("--vvt", vv.offsetTop + "px"); };
    vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit); fit();
  }
  const touch = matchMedia("(pointer: coarse)").matches;
  function ask(msg, okLabel, danger, detail) {
    return new Promise((res) => {
      const s = sheetModal(`<h2>${esc(msg)}</h2>${detail ? `<p class="card-meta" style="margin:-4px 0 14px">${esc(detail)}</p>` : ""}
        <div class="btn-row"><button class="btn ${danger ? "danger-fill" : "primary"}" style="flex:1" data-v="1">${esc(okLabel || "OK")}</button><button class="btn" data-v="0">Cancel</button></div>`, "Confirm");
      s.addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b || e.target === s) { s.remove(); res(!!(b && b.dataset.v === "1")); } });
    });
  }
  /** Dialog with several choices. opts: [[key, label, "primary"|"danger"|""]]. Resolves to a key, or "cancel". */
  function choose(msg, detail, opts) {
    return new Promise((res) => {
      const s = sheetModal(`<h2>${esc(msg)}</h2>${detail ? `<p class="card-meta" style="margin:-4px 0 14px">${esc(detail)}</p>` : ""}
        <div class="btn-row" style="flex-direction:column">${opts.map(([k, l, c]) => `<button class="btn ${c || ""}" data-k="${k}">${esc(l)}</button>`).join("")}<button class="btn" data-k="cancel">Cancel</button></div>`, "Choose");
      s.addEventListener("click", (e) => { const b = e.target.closest("[data-k]"); if (b || e.target === s) { s.remove(); res(b ? b.dataset.k : "cancel"); } });
    });
  }
  function walkLabel(w, walks) {
    const same = walks.filter((x) => x.date === w.date);
    const k = same.indexOf(w);
    return fmtDate(w.date) + (same.length > 1 ? ` · #${k + 1}` : "");
  }
  function bearing(a, b) { return norm(Math.atan2(b.x - a.x, -(b.y - a.y)) * 180 / Math.PI); }
  function travelBearing(sheet, pointId) {
    const pts = sheet.points, i = pts.findIndex((p) => p.id === pointId);
    if (i < 0 || pts.length < 2) return 0;
    return i < pts.length - 1 ? bearing(pts[i], pts[i + 1]) : bearing(pts[i - 1], pts[i]);
  }
  /** degrees to add to a photo's yaw to get compass-on-plan heading (0 = up on the drawing) */
  function headingOffset(sheet, walk, pointId, shot) {
    if (shot && shot.align != null) return shot.align;
    const h = walk.heading || { mode: "travel", offset: 0 };
    if (walk.mode === "video" && walk.video && walk.video.facing !== "follow" && walk.video.c != null) return norm(walk.video.c + (h.offset || 0)); // direction-locked video
    return norm((h.mode === "travel" ? travelBearing(sheet, pointId) : 0) + (h.offset || 0));
  }
  function bounds(pts, m) {
    m = m || 120;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    return [x0 - m, y0 - m, x1 + m, y1 + m];
  }
  /** A normal (flat) picture of a 360 as seen from yaw/pitch/hfov, plus a PCM strip along the bottom → JPEG blob. */
  async function viewImage(src, yaw, pitch, hfov, info, opt = {}) {
    const img = await new Promise((res, rej) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = () => rej(new Error("photo didn't load")); i.src = src; });
    const IW = img.naturalWidth, IH = img.naturalHeight, sc = document.createElement("canvas"); sc.width = IW; sc.height = IH;
    const sg = sc.getContext("2d"); sg.drawImage(img, 0, 0); const sd = sg.getImageData(0, 0, IW, IH).data;
    const W = opt.W || 1600, H = opt.H || 1000, F = 118; // picture 1600×1000 (or the screen's shape for a markup), strip 118 px
    const c = document.createElement("canvas"); c.width = W; c.height = H + F; const g = c.getContext("2d");
    const out = g.createImageData(W, H), od = out.data, r = Math.PI / 180;
    const tx = Math.tan(hfov * r / 2), ty = tx * H / W, cy = Math.cos(yaw * r), sy = Math.sin(yaw * r), cp = Math.cos(pitch * r), sp = Math.sin(pitch * r);
    for (let y = 0; y < H; y++) {
      const py = (1 - 2 * (y + 0.5) / H) * ty;
      for (let x = 0; x < W; x++) {
        const px = (2 * (x + 0.5) / W - 1) * tx;
        const y1 = py * cp + sp, z1 = -py * sp + cp; // tilt up/down
        const x2 = px * cy + z1 * sy, z2 = -px * sy + z1 * cy; // turn left/right
        const lon = Math.atan2(x2, z2), lat = Math.atan2(y1, Math.hypot(x2, z2));
        const u = Math.min(IW - 1, Math.max(0, ((lon / (2 * Math.PI) + 0.5) * IW) | 0)), v = Math.min(IH - 1, Math.max(0, ((0.5 - lat / Math.PI) * IH) | 0));
        const si = (v * IW + u) * 4, oi = (y * W + x) * 4;
        od[oi] = sd[si]; od[oi + 1] = sd[si + 1]; od[oi + 2] = sd[si + 2]; od[oi + 3] = 255;
      }
    }
    g.putImageData(out, 0, 0);
    if (opt.draw) opt.draw(g, W, H); // markup lines
    // the strip: white, tan rule on top, PCM logo, what/where/when
    g.fillStyle = "#fff"; g.fillRect(0, H, W, F); g.fillStyle = "#bb956d"; g.fillRect(0, H, W, 5);
    try { const m = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = "brand/pcm-mark-256.png"; }); const lh = F - 34, lw = m.naturalWidth * lh / m.naturalHeight; g.drawImage(m, 30, H + 19, lw, lh); g.fillStyle = "#e3e6ea"; g.fillRect(28 + lw + 26, H + 24, 2, F - 40); var tx0 = 28 + lw + 54; } catch (e) { var tx0 = 28; }
    const font = (w, px) => `${w} ${px}px Inter, -apple-system, "Segoe UI", Roboto, sans-serif`;
    g.fillStyle = "#0e4b8d"; g.font = font(800, 34); g.fillText(info.title, tx0, H + 50, W - tx0 - 330);
    g.fillStyle = "#4a5562"; g.font = font(500, 26); g.fillText(info.sub, tx0, H + 92, W - tx0 - (W >= 1400 ? 330 : 28));
    g.textAlign = "right"; g.fillStyle = "#4a5562"; g.font = font(600, 24); g.fillText(info.when, W - 28, H + 50);
    if (W >= 1400) { g.fillStyle = "#9aa3ad"; g.font = font(600, 20); g.fillText("SiteWalk 360 · Paulson-Cheek Mechanical", W - 28, H + 92); } // a tall (phone) picture: the logo says it
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("no image"))), "image/jpeg", 0.9));
  }
  async function share(blob, filename) {
    const file = new File([blob], filename, { type: blob.type || "application/zip" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: filename }); return "shared"; } catch (e) { if (e.name === "AbortError") return "cancelled"; }
    }
    if (EMBEDDED) {
      // claude.ai link: the page can't download directly; the app's own save dialog can
      const dl = window.claude && window.claude.use ? await window.claude.use("downloads").catch(() => null) : null;
      if (!dl) { toast("Saving files isn't available in this view. Open the app from its own link to save walk files.", 5000); return "blocked"; }
      try { await dl.save({ filename, data: blob }); return "saved"; }
      catch (e) { if (e && e.code === "declined") return "cancelled"; toast("Couldn't save: " + ((e && e.message) || "unknown error"), 5000); return "blocked"; }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 60000);
    return "downloaded";
  }

  const I = {
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    chev: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
    prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/></svg>',
    fit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    compare: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 2v20"/></svg>',
    gyro: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M3 9c-1 2-1 4 0 6M21 9c1 2 1 4 0 6"/></svg>',
    expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>',
    shrink: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14h6v6M20 10h-6V4M10 14l-7 7M14 10l7-7"/></svg>',
    dl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
    upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7 9l5-5 5 5M5 20h14"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
    steps: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17v.5"/></svg>',
    swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 7l-4 5 4 5M16 7l4 5-4 5"/></svg>',
    swapv: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 8l5-4 5 4M7 16l5 4 5-4"/></svg>',
    link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>'
  };
  Object.assign(I, {
    camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 8l5-5 5 5M5 13v7h14v-7"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
    walk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13" cy="4" r="2"/><path d="M9 21l2-6 3 3v3M7 12l3-4 4 1 2 4h3M10 8l-1 5"/></svg>',
    align: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>'
  });

  // ---------- data context ----------
  async function sheetCtx(pid, sid) {
    const project = await Store.project(pid), sheet = await Store.sheet(sid);
    if (!project || !sheet || sheet.projectId !== pid) return null;
    const walks = await Store.walks(sid);
    const shots = new Map(), photos = new Map(), trails = new Map(); // walkId -> pointId -> 360 shot | [phone photos]; walkId -> [video trail frames]
    for (const w of walks) {
      const list = await Store.shots(w.id);
      shots.set(w.id, new Map(list.filter((s) => s.kind !== "photo" && s.kind !== "trail").map((s) => [s.pointId, s])));
      trails.set(w.id, list.filter((s) => s.kind === "trail" && !s.hidden).sort((a, b) => (a.takenAt || 0) - (b.takenAt || 0)));
      const pm = new Map();
      for (const s of list.filter((s) => s.kind === "photo").sort((a, b) => (a.takenAt || 0) - (b.takenAt || 0))) { if (!pm.has(s.pointId)) pm.set(s.pointId, []); pm.get(s.pointId).push(s); }
      photos.set(w.id, pm);
    }
    const has = (wid, pid) => !!(shots.get(wid) && (shots.get(wid).has(pid) || photos.get(wid).has(pid)));
    const count = (wid) => sheet.points.filter((p) => has(wid, p.id)).length;
    return { project, sheet, walks, shots, photos, trails, has, count, done: walks.filter((w) => w.status === "done"), active: walks.find((w) => w.status === "active"),
      base: `#/p/${pid}/s/${sid}`, up: `#/p/${pid}`, editable: !sheet.sample };
  }

  // ---------- shell ----------
  function shell(inner, opt) {
    opt = opt || {};
    document.body.classList.remove("fullscreen");
    $app.innerHTML = `
      <header class="topbar"><div class="topbar-inner">
        ${opt.back ? `<a class="icon-btn" href="${opt.back}" aria-label="Back">${I.back}</a>` : ""}
        <a class="brand" href="#/" aria-label="${esc(CFG.productName)} home">
          <span class="brand-mark" role="img" aria-label="${esc(CFG.companyName)} logo"></span>
          <span class="brand-text"><span class="brand-name">${esc(CFG.productName)}</span><span class="brand-sub">${esc(CFG.companyName)}</span></span>
        </a>
        <span class="spacer"></span>
        <button class="save-light" hidden aria-label="Saving status"></button>
        <button class="icon-btn" id="menuBtn" aria-label="Menu">${I.menu}</button>
      </div></header>
      <main class="page">${inner}</main>
      <footer class="footer">Sample jobs are fictional · <a href="#/about">About</a> · <a href="#/settings">Settings</a> · v${esc(CFG.version)}</footer>`;
    document.getElementById("menuBtn").onclick = openMenu;
    window.scrollTo(0, 0);
  }
  function openMenu() {
    const s = sheetModal(`
      <a class="menu-item" href="#/">${I.folder}<span>Projects<small>Your jobs and the sample jobs</small></span></a>
      <a class="menu-item" href="#/how">${I.steps}<span>How it works<small>Capture points → walk → photos on the drawing</small></span></a>
      <button class="menu-item" id="mImport">${I.file}<span>Open a walk file<small>Import a walk someone shared with you</small></span></button>
      <a class="menu-item" href="#/settings">${I.edit}<span>Settings<small>Microsoft OneDrive, saving, originals, updates</small></span></a>
      <a class="menu-item" href="#/about">${I.info}<span>About<small>Version, field tips</small></span></a>
      <div style="height:6px"></div><button class="btn" style="width:100%" data-close>Close</button>`, "Menu");
    s.addEventListener("click", (e) => { if (e.target.closest("a")) s.remove(); });
    s.querySelector("#mImport").onclick = () => { s.remove(); openWalkHelp(); };
  }

  // ---------- HOME ----------
  async function home() {
    const projects = await Store.projects();
    const active = await Store.activeWalks();
    const mine = projects.filter((p) => !p.sample), samples = projects.filter((p) => p.sample);
    const cards = [];
    for (const p of projects) {
      const sheets = await Store.sheets(p.id);
      let photos = 0, last = "", hero = null, nb = 0;
      for (const s of sheets) for (const w of await Store.walks(s.id)) {
        if (w.status !== "done") continue;
        const sh = await Store.shots(w.id); photos += sh.length;
        if (w.date >= last) { last = w.date; if (sh.length) hero = sh[Math.floor(sh.length / 2)].previewUrl; }
      }
      cards.push({ p, sheets, photos, last, hero });
    }
    const card = ({ p, sheets, photos, last, hero }) => `<a class="card" href="#/p/${p.id}">
      <div class="proj-media${!hero && sheets[0] && sheets[0].thumbUrl ? " plan-hero" : ""}" style="background-image:url('${hero || (sheets[0] && sheets[0].thumbUrl) || ""}')${hero || (sheets[0] && sheets[0].thumbUrl) ? "" : ";background:#26364a"}">${hero || (sheets[0] && sheets[0].thumbUrl) ? "" : '<span class="proj-empty">No drawings yet</span>'}${p.sample ? '<span class="badge sample">Sample</span>' : '<span class="badge sample" style="background:var(--brand-navy)">My project</span>'}
        ${hero && sheets[0] && sheets[0].thumbUrl ? `<span class="plan-chip" style="background-image:url('${sheets[0].thumbUrl}')"></span>` : ""}</div>
      <div class="card-body"><h2 class="card-title">${esc(p.name)}</h2><p class="card-meta">${esc(p.address || "No address")}${p.job ? " · Job " + esc(p.job) : ""}</p>
        <div class="stats"><span class="stat">${last ? `Last walk <b>${fmtDate(last)}</b>` : "No walks yet"}</span><span class="stat"><b>${photos}</b> photo${photos === 1 ? "" : "s"}</span><span class="stat"><b>${sheets.length}</b> drawing${sheets.length === 1 ? "" : "s"}</span></div></div></a>`;
    const activeHtml = [];
    for (const w of active) {
      const s = await Store.sheet(w.sheetId); if (!s) continue;
      activeHtml.push(`<a class="card resume" href="#/p/${s.projectId}/s/${s.id}/walk/${w.id}"><span class="pulse"></span><div><b>Walk in progress</b> · ${esc(s.number)} ${esc(s.name)}<br><span class="card-meta">${w.taps.length} of ${s.points.length} capture points logged · tap to resume</span></div><span class="chev">${I.chev}</span></a>`);
    }
    shell(`
      ${activeHtml.join("")}
      <div class="proj-head"><div><h1 class="page-title">Projects</h1><p class="page-sub" style="margin-bottom:6px">360° photos at fixed capture points on your drawings.</p></div>
        <div class="home-actions${MS.available() && MS.configured() ? "" : " one"}">${MS.available() && MS.configured() ? `<button class="btn primary" id="joinJob">${I.folder} Join a job</button><button class="btn" id="newProj">${I.plus} New project</button>` : `<button class="btn primary" id="newProj">${I.plus} New project</button>`}</div>
</div>
      <a class="card promo" href="#/how" style="margin-top:16px">${howArt(0, "promo-art")}<div><h3>How it works</h3><p>Drop capture points once → record the walk → photos land on the drawing.</p></div><span class="chev">${I.chev}</span></a>
      ${mine.length ? `<div class="section-title">My projects</div><div class="grid cols-2">${cards.filter((c) => !c.p.sample).map(card).join("")}</div>` : `<div class="card empty-card"><b>No projects of your own yet.</b><p class="card-meta">Create one, add a drawing, drop capture points, then walk it with the X4.</p></div>`}
      <div class="section-title">Sample projects</div>
      <div class="grid cols-2">${cards.filter((c) => c.p.sample).map(card).join("")}</div>
    `);
    document.getElementById("newProj").onclick = () => projectDialog();
    const jj = document.getElementById("joinJob"); if (jj) jj.onclick = () => joinDialog();
  }
  /** "Join a job": find the job folder → if a teammate already set the job up, this phone gets the same drawings + capture points. */
  function joinDialog() {
    const s = sheetModal(`<h2>Join a job</h2>
      <p class="card-meta" style="margin:-6px 0 10px">If someone already set the job up, you'll get the same drawings and capture points. If nobody has, you'll be the one setting it up.</p>
      <label class="field"><span>Job # or job name</span><input type="text" id="jjQ" placeholder="e.g. 250134" autocomplete="off"></label>
      <div class="btn-row"><button class="btn primary" id="jjGo" style="flex:1">Find the job folder</button><button class="btn" data-close>Cancel</button></div>`, "Join a job");
    if (!touch) s.querySelector("#jjQ").focus();
    s.querySelector("#jjGo").onclick = () => {
      const q = s.querySelector("#jjQ").value.trim();
      if (!q) return toast("Type the job # (or part of the job name)");
      s.remove();
      const isJob = /\d{3,}/.test(q) && !/[a-z]{4,}/i.test(q.replace(/\d/g, ""));
      jobFolderDialog({ id: null, name: isJob ? "" : q, short: q, job: isJob ? q : "", unsaved: true }, { join: true });
    };
  }
  function projectDialog(p) {
    const s = sheetModal(`<h2>${p ? "Edit project" : "New project"}</h2>
      <label class="field"><span>Project name</span><input type="text" id="fName" value="${esc(p && p.name)}" placeholder="e.g. Riverside Clinic" autocomplete="off"></label>
      <label class="field"><span>Address</span><input type="text" id="fAddr" value="${esc(p && p.address)}" autocomplete="off"></label>
      <label class="field"><span>Job # <small style="color:var(--danger)">required</small></span><input type="text" id="fJob" value="${esc(p && p.job)}" placeholder="e.g. 250134" autocomplete="off" inputmode="text"></label>
      <div class="btn-row"><button class="btn primary" id="fSave" style="flex:1">${p ? "Save" : "Create project"}</button><button class="btn" data-close>Cancel</button></div>`, "Project");
    if (!touch) s.querySelector("#fName").focus(); // on phones, show the whole form before the keyboard opens
    s.querySelector("#fSave").onclick = async () => {
      const name = s.querySelector("#fName").value.trim();
      if (!name) { s.querySelector("#fName").focus(); return toast("Give the project a name"); }
      const job = s.querySelector("#fJob").value.trim();
      if (!job) { s.querySelector("#fJob").focus(); return toast("Enter the job # — it's how the app finds and checks the job folder"); }
      const rec = await Store.saveProject({ ...(p || { id: Store.uid(), created: Date.now() }), name, short: name, address: s.querySelector("#fAddr").value.trim(), job, gc: (p && p.gc) || "", editedAt: Date.now() });
      s.remove();
      if (p) Shared.schedule(p.id);
      // new project: picking the job's folder is the next (required) step
      const needFolder = !p && MS.available() && MS.configured();
      go(`#/p/${rec.id}${needFolder ? "?jobfolder=1" : ""}`, !!p);
      if (p) route();
    };
  }

  // ---------- PROJECT ----------
  async function projectPage(pid) {
    const p = await Store.project(pid);
    if (!p) return notFound();
    const sheets = await Store.sheets(pid);
    const rows = [];
    for (const s of sheets) {
      const walks = (await Store.walks(s.id)).filter((w) => w.status === "done");
      const last = walks.length ? walks[walks.length - 1].date : null;
      rows.push(`<a class="card row-card" href="#/p/${p.id}/s/${s.id}"><div class="thumb" style="background-image:url('${s.thumbUrl || ""}')"></div>
        <div class="grow"><span class="sheet-no">${esc(s.number)}</span><p class="row-title">${esc(s.name)}</p>
        <p class="card-meta">${s.points.length} capture point${s.points.length === 1 ? "" : "s"} · ${walks.length} walk${walks.length === 1 ? "" : "s"}${last ? " · last " + fmtDate(last, true) : ""}</p></div><span class="chev">${I.chev}</span></a>`);
    }
    shell(`
      <div class="proj-head"><div><h1 class="page-title">${esc(p.name)}</h1>
        <div class="kv">${p.address ? `<span>${esc(p.address)}</span>` : ""}${p.job ? `<span>Job <b>${esc(p.job)}</b></span>` : ""}${p.gc ? `<span>GC <b>${esc(p.gc)}</b></span>` : ""}${p.sample ? '<span class="badge demo">Sample project</span>' : ""}</div></div>
        ${p.sample ? "" : `<div class="btn-row"><button class="btn" id="editProj">${I.edit} Edit</button></div>`}</div>
      ${p.sample ? "" : jobFolderCard(p)}
      <div class="section-title">Drawings</div>
      <div class="grid">${rows.join("") || `<div class="card empty-card"><b>No drawings yet.</b><p class="card-meta">Add a drawing (image or PDF — each PDF page becomes its own drawing).</p></div>`}</div>
      ${p.sample ? "" : `<div class="btn-row" style="margin-top:14px"><label class="btn primary" style="cursor:pointer">${I.upload} Add drawing<input type="file" id="addDwg" accept="image/*,application/pdf,.pdf" hidden></label></div>`}
      ${p.sample ? `<div class="section-title">Offline</div>
      <div class="card" style="padding:14px 16px"><div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
        <div style="flex:1;min-width:200px"><b>Save this sample for weak signal</b><p class="card-meta" style="margin-top:2px" id="offMsg">Download the full-res sample 360s so they open with no signal.</p>
        <div class="progress" id="offBar" hidden><i></i></div></div>
        <button class="btn navy" id="offBtn">${I.dl} Save for offline</button></div></div>` : ""}
      ${p.sample ? "" : `<div class="section-title">Manage project</div><button class="btn danger" id="delProj">${I.trash} ${p.shared ? "Remove project from this phone" : "Delete project"}</button>`}
    `, { back: "#/" });
    if (!p.sample) {
      document.getElementById("editProj").onclick = () => projectDialog(p);
      const jfb = document.getElementById("jfPick"); if (jfb) jfb.onclick = () => jobFolderDialog(p, { onDone: () => route() });
      if (qs().jobfolder === "1" && !p.oneDrive && MS.available() && MS.configured()) { history.replaceState(null, "", `#/p/${p.id}`); setTimeout(() => jobFolderDialog(p, { required: true, onDone: () => route() }), 300); }
      document.getElementById("delProj").onclick = async () => {
        const ok = p.shared ? await ask(`Remove “${p.name}” from this phone?`, "Remove from phone", true, "The team setup and every saved walk stay in the job folder. Walks on this phone that aren't saved to OneDrive yet will be lost. You can join the job again anytime.")
          : await ask(`Delete “${p.name}”?`, "Delete project", true, "Removes its drawings, capture points, walks and photos from this phone.");
        if (ok) { await Store.deleteProject(p.id); go("#/"); }
      };
      const rs = document.getElementById("jfRetryShare");
      if (rs) rs.onclick = async () => { rs.disabled = true; try { await Shared.publish(p.id); toast("Shared with the team"); } catch (e) { toast("Still not shared: " + (e.message || e), 4500); } route(); };
      pullThenRefresh(p, `#/p/${p.id}`);
      const inp = document.getElementById("addDwg");
      inp.onchange = () => { const f = inp.files[0]; inp.value = ""; if (f) addDrawingFlow(p, f, sheets.length); };
    } else offlineButton(p);
  }
  function offlineButton(p) {
    const btn = document.getElementById("offBtn"), bar = document.getElementById("offBar"), msg = document.getElementById("offMsg");
    const urls = Store.samplePanos(p.id);
    const done = () => { btn.innerHTML = `${I.check} Saved for offline`; btn.disabled = true; msg.textContent = `All ${urls.length} full-res 360s are stored on this device.`; };
    if (EMBEDDED || !("caches" in window)) { btn.disabled = true; msg.textContent = EMBEDDED ? "Offline saving works in the installed app, not in this preview." : "Offline storage isn't available in this browser."; return; }
    caches.open((CFG.instance ? `pcm-${CFG.instance}-` : "pcm-") + "panos").then(async (c) => { let k = 0; for (const u of urls) if (await c.match(u)) k++; if (k === urls.length) done(); }).catch(() => {});
    btn.onclick = async () => {
      btn.disabled = true; bar.hidden = false;
      const c = await caches.open((CFG.instance ? `pcm-${CFG.instance}-` : "pcm-") + "panos");
      let k = 0, failed = 0;
      for (const u of urls) {
        try { if (!(await c.match(u))) { const r = await fetch(u); if (!r.ok) throw 0; await c.put(u, r); } } catch (e) { failed++; }
        k++; bar.firstElementChild.style.width = (k / urls.length * 100) + "%"; btn.textContent = `Saving ${k}/${urls.length}…`;
      }
      if (failed) { btn.disabled = false; btn.innerHTML = `${I.dl} Retry`; msg.textContent = `${failed} photos didn't download (check signal). Tap retry.`; } else done();
    };
  }
  // Drawing scale: lets a path walk turn steps into real distance on the drawing. {label, pxPerM}
  function scaleSelect(found, sel, attrs) {
    const seen = new Set(), opts = [];
    for (const f of found || []) { if (seen.has(f.label)) continue; seen.add(f.label); opts.push(`<option value="${esc(f.label)}|${f.mPerIn}"${f.label === sel ? " selected" : ""}>${esc(f.label)}${f.n ? " (on the drawing)" : ""}</option>`); }
    const rest = ImageIO.SCALES.filter((x) => !seen.has(x.label)).map((x) => `<option value="${esc(x.label)}|${x.mPerIn}"${x.label === sel ? " selected" : ""}>${esc(x.label)}</option>`);
    return `<select ${attrs}>${opts.join("")}${rest.length ? `<optgroup label="Other scales">${rest.join("")}</optgroup>` : ""}<option value=""${sel ? "" : " selected"}>Not to scale / not sure</option></select>`;
  }
  function scaleFrom(v, pxPerIn) { if (!v) return undefined; const [label, mPerIn] = v.split("|"); return { label, pxPerM: pxPerIn / +mPerIn, by: "drawing" }; }
  function parseFeet(str) { // 30'  30'-6"  30 6  12.5 → feet
    const t = String(str).replace(/[\u2019\u2032]/g, "'").replace(/[\u201d\u2033]/g, '"').trim();
    let m = /^(\d+(?:\.\d+)?)\s*(?:'|ft)?\s*-?\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in)?)?$/.exec(t);
    return m ? +m[1] + (m[2] ? +m[2] / 12 : 0) : NaN;
  }
  function scaleDialog(ctx, onMeasure) {
    const sh = ctx.sheet, cur = sh.scale;
    const s = sheetModal(`<h2>Drawing scale</h2>
      <p class="card-meta" style="margin:-6px 0 12px">Path walks use it to turn your steps into real distance on this drawing. ${cur ? `Now: <b>${esc(cur.label)}</b>.` : "Not set yet."}</p>
      ${sh.pxPerIn ? `<label class="field"><span>Scale printed on the drawing</span>${scaleSelect([], cur && cur.by === "drawing" ? cur.label : "", `id="scSel"`)}</label>
      <button class="btn primary" id="scSave" style="width:100%">Save scale</button><p class="card-meta" style="margin:12px 0 6px;text-align:center">or</p>` : `<p class="card-meta">This drawing came from a picture, so the scale can't be read off the paper. Measure it instead:</p>`}
      <button class="btn${sh.pxPerIn ? "" : " primary"}" id="scMeasure" style="width:100%">Measure two points on the drawing</button>
      <button class="btn" style="width:100%;margin-top:8px" data-close>Cancel</button>`, "Drawing scale");
    const save = s.querySelector("#scSave");
    if (save) save.onclick = async () => { const sc = scaleFrom(s.querySelector("#scSel").value, sh.pxPerIn); await Store.updateSheet(sh.id, { scale: sc || null, editedAt: Date.now() }); Shared.schedule(ctx.project.id); s.remove(); toast(sc ? "Scale saved: " + sc.label : "Scale cleared"); route(); };
    s.querySelector("#scMeasure").onclick = () => { s.remove(); onMeasure(); };
  }
  async function addDrawingFlow(p, file, existing) {
    const s = sheetModal(`<h2>Add drawing</h2><p class="card-meta" id="dwgMsg">Reading ${esc(file.name)}…</p><div class="progress"><i id="dwgBar" style="width:5%"></i></div>`, "Add drawing");
    let pages;
    try {
      pages = await ImageIO.importDrawing(file, (i, n) => { s.querySelector("#dwgMsg").textContent = `Rendering page ${i} of ${n}…`; s.querySelector("#dwgBar").style.width = (i / n * 100) + "%"; });
    } catch (e) { s.remove(); return toast(/quota|space/i.test(String(e && e.message)) ? e.message : "Couldn't open that file as a drawing. Pick a PDF, or a picture (JPG or PNG) of the drawing.", 5000); }
    const base = file.name.replace(/\.[^.]+$/, "");
    const guess = /([A-Z]{1,2}-?\d{3}[A-Z]?)/i.exec(base);
    s.classList.add("form-pending");
    s.querySelector(".sheet").innerHTML = `<div class="grab"></div><h2>${pages.length} drawing${pages.length > 1 ? "s" : ""} found</h2>
      <p class="card-meta" style="margin:-6px 0 12px">Name each drawing. The label prefix starts every capture point's label (e.g. <b>L1</b> → L1-01, L1-02…).</p>
      ${pages.map((pg, i) => `<div class="pg-row"><div class="thumb" style="background-image:url('${URL.createObjectURL(pg.thumbBlob)}')"></div><div class="grow">
        <div class="pg-fields"><label class="field sm"><span>Drawing #</span><input type="text" data-k="number" data-i="${i}" value="${esc(pages.length === 1 && guess ? guess[1].toUpperCase() : `M-${101 + existing + i}`)}"></label>
        <label class="field sm"><span>Label prefix</span><input type="text" data-k="prefix" data-i="${i}" value="L${existing + i + 1}" maxlength="6"></label></div>
        <label class="field sm"><span>Drawing name</span><input type="text" data-k="name" data-i="${i}" value="${esc(pages.length === 1 ? base : `${base} — page ${pg.page}`)}"></label>
        ${pg.pxPerIn ? `<label class="field sm"><span>Scale${pg.scales.length ? " — read from the drawing, check it" : " — not found on the drawing, pick it"}</span>${scaleSelect(pg.scales, pg.scales[0] && pg.scales[0].label, `data-k="scale" data-i="${i}"`)}</label>` : ""}</div></div>`).join("")}
      <div class="btn-row"><button class="btn primary" id="dwgSave" style="flex:1">Save ${pages.length > 1 ? pages.length + " drawings" : "drawing"}</button><button class="btn" data-close>Cancel</button></div>`;
    markForm(s);
    s.querySelector("#dwgSave").onclick = async () => {
      const val = (k, i) => s.querySelector(`[data-k="${k}"][data-i="${i}"]`).value.trim();
      const btn = s.querySelector("#dwgSave"); if (btn.disabled) return;
      btn.disabled = true; btn.textContent = "Saving…";
      let first = null; const saved = [];
      try {
      for (let i = 0; i < pages.length; i++) {
        const pg = pages[i];
        const rec = await Store.saveSheet({ id: Store.uid(), projectId: p.id, number: val("number", i) || `S-${i + 1}`, name: val("name", i) || "Drawing",
          prefix: (val("prefix", i) || "P").replace(/[^A-Za-z0-9]/g, "").slice(0, 6) || "P", w: pg.w, h: pg.h, mdW: pg.mdW,
          planBlob: pg.planBlob, planMdBlob: pg.planMdBlob, thumbBlob: pg.thumbBlob, points: [], heading: { mode: "travel", offset: 0 }, created: Date.now(), editedAt: Date.now(),
          pxPerIn: pg.pxPerIn || undefined, scale: pg.pxPerIn ? scaleFrom(val("scale", i), pg.pxPerIn) : undefined });
        first = first || rec; saved.push(rec.id);
      }
      } catch (err) {
        for (const id of saved) await Store._del("sheets", id).catch(() => {});
        btn.disabled = false; btn.textContent = `Save ${pages.length > 1 ? pages.length + " drawings" : "drawing"}`;
        let used = ""; try { const e = await navigator.storage.estimate(); used = ` This app is using ${MB(e.usage)} on this phone.`; } catch (x) {}
        const full = /quota|full|space|abort/i.test(String(err && (err.name + " " + err.message)));
        let m = s.querySelector("#dwgErr"); if (!m) { m = document.createElement("div"); m.id = "dwgErr"; m.className = "notice"; m.style.margin = "10px 0"; btn.parentNode.before(m); }
        m.innerHTML = full ? `<b>The phone's storage for this app is full.</b>${used} Save old walks to OneDrive, then free space from each drawing's ⋯ menu (remove originals / remove walk from this phone), and try again.`
          : `<b>Couldn't save the drawing:</b> ${esc((err && err.message) || String(err))}.${used}`;
        return;
      }
      s.remove();
      Shared.schedule(p.id);
      toast(pages.length > 1 ? `${pages.length} drawings added` : "Drawing added — now drop capture points");
      go(pages.length === 1 ? `#/p/${p.id}/s/${first.id}/edit` : `#/p/${p.id}`);
      if (pages.length > 1) route();
    };
  }

  // ---------- SHEET ----------
  async function sheetPage(pid, sid) {
    const ctx = await sheetCtx(pid, sid);
    if (!ctx) return notFound();
    document.body.classList.add("fullscreen");
    const { sheet, done } = ctx;
    const q = qs();
    let team = []; // walks in the job folder that aren't on this phone
    let wi = done.findIndex((w) => w.id === q.w);
    if (wi < 0) wi = done.length - 1;
    $app.innerHTML = `<div class="tool">
      <div class="tool-bar">
        <a class="icon-btn" href="${ctx.up}" aria-label="Back">${I.back}</a>
        <div class="tool-title"><div class="t1">${esc(sheet.number)} · ${esc(sheet.name)}</div><div class="t2">${esc(ctx.project.short || ctx.project.name)} · ${sheet.points.length} capture points${sheet.sample ? " · sample" : ""}</div></div>
        <button class="save-light" hidden aria-label="Saving status"></button>
        <button class="icon-btn" id="moreBtn" aria-label="More actions">${I.more}</button>
      </div>
      ${done.length ? `<div class="chips" role="group" aria-label="Walk date">${done.map((w, i) => `<button class="chip" data-i="${i}" aria-pressed="${i === wi}"><span>${walkLabel(w, done)}</span><span class="n">${w.mode === "path" ? (ctx.trails.get(w.id) || []).length : ctx.count(w.id)}</span></button>`).join("")}</div>` : ""}
      <div class="stage-wrap" id="stage">
        <div class="float-ctrls"><button class="fab" id="zIn" aria-label="Zoom in">${I.plus}</button><button class="fab" id="zOut" aria-label="Zoom out">${I.minus}</button><button class="fab" id="zFit" aria-label="Fit drawing">${I.fit}</button></div>
        <div class="hint-card" id="hint"></div>
      </div></div>`;
    const stage = document.getElementById("stage");
    const lv = memory.lastView[ctx.base];
    const pv = new PlanView(stage, {
      width: sheet.w, height: sheet.h, srcs: sheet.srcs, mdWidth: sheet.mdWidth, deferFull: true, labels: "zoom", pad: 10, alignTop: true,
      initial: (v) => {
        const p = lv && sheet.points.find((x) => x.id === lv.pointId);
        if (p) v.centerOn(p.x, p.y, Math.max(v.fitScale() * 2.2, 0.22));
        else {
          // Open balanced on an upright phone: the whole walk across the width (an empty sheet a touch past its width),
          // paper centred with an even margin — the overview first; pinch in for labels. ⛶ shows the whole sheet.
          const walked = sheet.points.length > 1;
          const [x0, y0, x1, y1] = walked ? bounds(sheet.points, sheet.pxPerMeter ? sheet.pxPerMeter * 3 : Math.max(sheet.w, sheet.h) * 0.04) : [0, 0, sheet.w, sheet.h];
          const byW = (v.vw - 24) / (x1 - x0), byH = (v.vhv - 24) / (y1 - y0);
          if (byH > byW * 1.15) {
            const sc = Math.min(byH, byW * (walked ? 1.05 : 1.2), walked ? 0.5 : 1);
            v.centerOn((x0 + x1) / 2, (y0 + y1) / 2, sc);
            const hh = sheet.h * sc; let ty = v.ty;
            if (hh <= v.vhv) ty = (v.vhv - hh) / 2; else ty = Math.min(0, Math.max(v.vhv - hh, ty)); // paper centred in the space, never a gap on one side
            v._to(sc, v.tx, ty);
          } else if (walked) v.fitBounds(x0, y0, x1, y1, false, 0.5);
          else v.fit();
        }
      },
      onPin: (p) => {
        const w = done[wi];
        if (p.trail && w) return go(`${ctx.base}/v/${w.id}/t~${p.id}`);
        if (!w) return toast(ctx.active ? "Finish the walk in progress first." : "No walks yet — tap Start walk.");
        if (!ctx.has(w.id, p.id)) return toast(`No photo at ${p.label} on ${walkLabel(w, done)}`);
        go(`${ctx.base}/v/${w.id}/${p.id}`);
      },
      onTap: (x, y) => { // anywhere near the walked path → the 360 closest to that spot; otherwise double-tap zooms
        if (measure) return measureTap(x, y);
        const w = done[wi], tr = w ? ctx.trails.get(w.id) || [] : [];
        let best = null, bd = Infinity; for (const t of tr) { const d = Math.hypot(t.x - x, t.y - y); if (d < bd) { bd = d; best = t; } }
        if (best && bd * pv.s < 60) return go(`${ctx.base}/v/${w.id}/t~${best.id}`);
        const now = performance.now(), [sx, sy] = pv.toScreen(x, y);
        if (sheetPage.lastTap && now - sheetPage.lastTap.t < 320 && Math.hypot(sheetPage.lastTap.x - sx, sheetPage.lastTap.y - sy) < 30) { pv.zoomAt(2.2, sx, sy, true); sheetPage.lastTap = null; }
        else sheetPage.lastTap = { t: now, x: sx, y: sy };
      }
    });
    stage.insertBefore(pv.el, stage.firstChild);
    let measure = null; // measuring the scale: [] → [A] → [A, B]
    function startMeasure() { measure = []; pv.setPins([]); pv.fit(); toast("Tap the first point (zoom in on a grid line or a dimension)", 4500); }
    async function measureTap(x, y) {
      measure.push([x, y]);
      pv.setPins(measure.map(([px, py], i) => ({ id: "m" + i, x: px, y: py, label: i ? "B" : "A", style: "next" })));
      if (measure.length === 1) return toast("Now tap the second point", 3500);
      pv.setRoute(measure, "#f26b1d");
      const [[ax, ay], [bx, by]] = measure, px = Math.hypot(bx - ax, by - ay);
      measure = null;
      const s = sheetModal(`<h2>How far apart are A and B?</h2><label class="field"><span>Real distance (feet, e.g. 30' or 30'-6")</span><input type="text" id="mDist" inputmode="text" autocomplete="off"></label>
        <div class="btn-row"><button class="btn primary" id="mSave" style="flex:1">Save scale</button><button class="btn" data-close>Cancel</button></div>`, "Measure scale");
      s.querySelector("#mSave").onclick = async () => {
        const ft = parseFeet(s.querySelector("#mDist").value);
        if (!(ft > 0) || px < 20) return toast(px < 20 ? "A and B are too close — measure a longer distance" : "Type the distance in feet, like 30' or 30'-6\"");
        await Store.updateSheet(sheet.id, { scale: { label: `Measured: ${s.querySelector("#mDist").value.trim()}`, pxPerM: px / (ft * 0.3048), by: "measured" }, editedAt: Date.now() });
        Shared.schedule(ctx.project.id); s.remove(); toast("Scale saved"); route();
      };
      s.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) render(); });
    }
    function render() {
      const w = done[wi];
      const shots = w ? ctx.shots.get(w.id) : new Map();
      // show each walk's photos where the dots were when it was walked (dots moved later don't drag old photos along)
      const at = w && w.pointsAt ? new Map(w.pointsAt.map((q) => [q.id, q])) : null;
      const pts = sheet.points.map((p) => (at && at.has(p.id) ? { ...p, x: at.get(p.id).x, y: at.get(p.id).y } : p));
      const pathWalk = !!(w && w.mode === "path"), trl = w ? ctx.trails.get(w.id) || [] : [];
      if (pathWalk) { pv.setPins([]); pv.setRoute(trl.map((t) => [t.x, t.y]), "#0e4b8d"); } // a path walk: just the path you walked
      else {
        pv.setPins(pts.map((p, i) => ({ id: p.id, x: p.x, y: p.y, n: i + 1, label: p.label, door: !!p.door, ring: !!(w && ctx.has(w.id, p.id)), style: w && ctx.has(w.id, p.id) ? undefined : "empty" })));
        pv.setRoute(pts.map((p) => [p.x, p.y]), "#f26b1d");
      }
      pv.setTrail(trl.map((t) => ({ id: t.id, x: t.x, y: t.y })));
      const sel = lv && w && lv.walkId === w.id && (pts.find((x) => x.id === lv.pointId) || (ctx.trails.get(w.id) || []).find((x) => "t~" + x.id === lv.pointId));
      pv.setSelected(sel ? { id: sel.id, x: sel.x, y: sel.y, yaw: lv.heading, hfov: Math.min(110, lv.hfov || 90), color: "#f26b1d" } : null);
      const hint = document.getElementById("hint");
      const actions = [];
      // a walk with photos: viewing it is the main thing to do here
      const firstView = (() => {
        if (!w || !(ctx.count(w.id) || (ctx.trails.get(w.id) || []).length)) return null;
        if (lv && lv.walkId === w.id && (ctx.has(w.id, lv.pointId) || String(lv.pointId).startsWith("t~"))) return lv.pointId;
        const tr = ctx.trails.get(w.id) || [];
        if (tr.length) { const sm = ctx.shots.get(w.id); const all = [...[...sm.values()].map((x) => ({ k: x.pointId, t: x.takenAt })), ...tr.map((x) => ({ k: "t~" + x.id, t: x.takenAt }))].sort((a, b) => a.t - b.t); return all[0].k; }
        const p0 = sheet.points.find((p) => ctx.has(w.id, p.id)); return p0 && p0.id;
      })();
      if (firstView && !ctx.active) actions.push(`<a class="btn primary" id="viewWalk" href="${ctx.base}/v/${w.id}/${firstView}">▶ View this walk</a>`);
      if (ctx.active) actions.push(`<a class="btn primary" href="${ctx.base}/walk/${ctx.active.id}">${I.walk} Resume walk</a>`);
      else if (sheet.points.length) actions.push(`<button class="btn ${firstView ? "" : "primary"}" id="startWalk">${I.walk} ${firstView ? "New walk" : "Start walk"}</button>`);
      else if (ctx.editable) actions.push(`<a class="btn ${firstView ? "" : "primary"}" href="${ctx.base}/edit">${I.pin} Add capture points</a>`);
      if (w && !w.sample && w.mode !== "photo" && (pathWalk ? !trl.length : shots.size < Match.effectiveTaps(w.taps).length)) actions.push(`<a class="btn" href="${ctx.base}/import/${w.id}">${I.upload} ${w.mode === "video" || pathWalk ? "Import video" : "Import photos"}</a>`);
      if (done.length > 1) actions.push(`<a class="btn" href="${ctx.base}/compare?a=${done[Math.max(0, wi - 1)].id}&b=${w.id}">${I.compare} Compare</a>`);
      const nTrail = w ? (ctx.trails.get(w.id) || []).length : 0;
      const status = pathWalk ? `<div class="h1">${walkLabel(w, done)} · path walk</div><div class="h2">${trl.length ? `${trl.length} photos along your path — tap anywhere on the blue line` : "Pick the X4 video to put the photos on your path"}</div>`
        : w ? (ctx.count(w.id) || nTrail
          ? `<div class="h1">${walkLabel(w, done)}${w.sample ? " · sample" : ""}</div><div class="h2">${ctx.count(w.id)} of ${sheet.points.length} capture points${nTrail ? ` · ${nTrail} along the route` : ""}</div>`
          : `<div class="h1">${walkLabel(w, done)} · no photos yet</div><div class="h2">Import the video to put the photos on the drawing</div>`)
        : `<div class="h1">${sheet.points.length ? "No walks yet" : "No capture points yet"}</div><div class="h2">${sheet.points.length ? "Start a walk: record with the X4 and tap each capture point as you pass it." : "Drop numbered capture points where photos should be taken."}</div>`;
      const teamHtml = team.length ? `<div class="team-bar"><span>☁ <b>${team.length}</b> team walk${team.length > 1 ? "s" : ""} in OneDrive not on this phone</span><button class="btn sm" id="teamBtn">Show</button></div>` : "";
      hint.innerHTML = `${teamHtml}<div class="grow">${status}</div><div class="hint-actions">${actions.join("")}</div>`;
      const tb = document.getElementById("teamBtn"); if (tb) tb.onclick = () => teamWalksDialog(ctx, team);
      const sw = document.getElementById("startWalk");
      if (sw) sw.onclick = () => startWalk(ctx);
    }
    async function refreshWalk() {
      const fresh = await Store.walk(done[wi].id); if (fresh) Object.assign(done[wi], fresh);
      const chip = $app.querySelector(`.chip[data-i="${wi}"] .unsaved`); if (chip && Store.backedUp(done[wi], ctx.count(done[wi].id))) chip.remove();
      render();
    }
    render();
    // fit the drawing into the space above the card (it was centered behind it: empty band on top, job hidden below)
    const fitAboveCard = () => {
      const hc = document.getElementById("hint"); if (!hc) return; pv.o.insetBottom = hc.offsetHeight + 14;
      const fc = stage.querySelector(".float-ctrls"); if (fc && innerWidth < 900) fc.style.bottom = hc.offsetHeight + 26 + "px"; // zoom buttons (and ⛶ whole sheet) above the card, not behind it
    };
    fitAboveCard(); if (!lv) pv.o.initial(pv);
    if (Shared.on(ctx.project) && ctx.project.shared) {
      pullThenRefresh(ctx.project, ctx.base);
      MS.user().then((u) => (u ? Shared.listWalks(ctx.project) : null)).then((list) => {
        if (!list) return;
        const mine = new Set(ctx.walks.flatMap((w) => w.remoteItemIds || []));
        team = list.filter((x) => x.sheetId === sheet.id && !mine.has(x.id));
        if (team.length && document.getElementById("hint") && (location.hash || "").split("?")[0] === ctx.base) render();
      }).catch(() => {});
    }
    if (q.scale === "1") { history.replaceState(null, "", ctx.base); setTimeout(() => scaleDialog(ctx, startMeasure), 300); }
    if (q.backup === "1" && done[wi]) {
      history.replaceState(null, "", `${ctx.base}?w=${done[wi].id}`);
      canAutoUpload(ctx.project).then((auto) => {
        if (auto) { lightBusy("this walk", null); autoUpload(); }
        else setTimeout(() => backupDialog(ctx, done[wi], { afterWalk: true, onDone: refreshWalk }), 350);
      });
    }
    $app.querySelectorAll(".chip").forEach((b) => b.onclick = () => {
      wi = +b.dataset.i;
      $app.querySelectorAll(".chip").forEach((x) => x.setAttribute("aria-pressed", x === b));
      history.replaceState(null, "", `${ctx.base}?w=${done[wi].id}`);
      render();
    });
    document.getElementById("zIn").onclick = () => pv.zoomAt(1.8, pv.vw / 2, pv.vh / 2, true);
    document.getElementById("zOut").onclick = () => pv.zoomAt(1 / 1.8, pv.vw / 2, pv.vh / 2, true);
    document.getElementById("zFit").onclick = () => pv.fit(true);
    document.getElementById("moreBtn").onclick = () => {
      const w = done[wi];
      const items = [];
      if (!ctx.active) items.push(`<button class="menu-item" data-a="start">${I.walk}<span>Start walk<small>${sheet.points.length ? "360 video, iPhone photos or X4 photos" : "Needs capture points (or try a path walk under More options)"}</small></span></button>`);
      if (ctx.editable) items.push(`<a class="menu-item" href="${ctx.base}/edit">${I.pin}<span>Edit capture points<small>${sheet.points.length} capture points · add, move, reorder</small></span></a>`);
      if (w && !w.sample && w.mode !== "photo") items.push(`<a class="menu-item" href="${ctx.base}/import/${w.id}">${I.upload}<span>${w.mode === "video" ? "Import video" : "Import photos"}<small>For the ${walkLabel(w, done)} walk</small></span></a>`);
      if (done.length > 1) items.push(`<a class="menu-item" href="${ctx.base}/compare${w ? `?a=${done[Math.max(0, wi - 1)].id}&b=${w.id}` : ""}">${I.compare}<span>Compare walks<small>Same capture point, two dates, side by side</small></span></a>`);
      if (w) items.push(`<button class="menu-item" data-a="export">${I.share}<span>Save this walk<small>One file with the drawing, capture points and photos → the job's OneDrive folder</small></span></button>`);
      const bkd = w && !w.sample && Store.backedUp(w, ctx.count(w.id));
      if (w && !w.sample && bkd && w.exportedOriginals) items.push(`<button class="menu-item" data-a="droporig">${I.trash}<span>Free up space: remove originals<small>Keeps the photos for viewing; full-size originals stay in the walk saved to OneDrive</small></span></button>`);
      if (w && !w.sample && bkd) items.push(`<button class="menu-item" data-a="removewalk">${I.trash}<span>Free up space: remove walk from this phone<small>It's already saved (OneDrive or a walk file) — open it again anytime</small></span></button>`);
      items.push(`<button class="menu-item" data-a="import">${I.file}<span>Open a walk file<small>Add a walk someone shared</small></span></button>`);
      if (w && !w.sample) items.push(`<button class="menu-item" data-a="delwalk" style="color:var(--danger)">${I.trash}<span>Delete this walk<small>${walkLabel(w, done)} · ${ctx.count(w.id)} capture points with photos</small></span></button>`);
      if (ctx.editable) items.push(`<button class="menu-item" data-a="scale">${I.fit}<span>Drawing scale<small>${sheet.scale ? esc(sheet.scale.label) : "Not set — path walks need it"}</small></span></button>`);
      if (ctx.editable) items.push(`<button class="menu-item" data-a="delsheet" style="color:var(--danger)">${I.trash}<span>Delete drawing<small>The drawing, its capture points and all walks</small></span></button>`);
      const s = sheetModal(items.join("") + `<div style="height:6px"></div><button class="btn" style="width:100%" data-close>Close</button>`, "Drawing actions");
      s.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-a]"); if (e.target.closest("a")) s.remove(); if (!b) return;
        s.remove();
        if (b.dataset.a === "start") startWalk(ctx);
        if (b.dataset.a === "scale") scaleDialog(ctx, startMeasure);
        if (b.dataset.a === "export") backupDialog(ctx, w, { onDone: refreshWalk });
        if (b.dataset.a === "droporig" && await ask("Remove full-size originals from this phone?", "Remove originals", true, "The photos stay viewable here. The originals stay in the walk saved to OneDrive.")) { await Store.dropOriginals(w.id); toast("Originals removed from this phone"); }
        if (b.dataset.a === "removewalk" && await ask(`Remove the ${walkLabel(w, done)} walk from this phone?`, "Remove from phone", true, "It's saved to OneDrive. To see it again, open it from OneDrive.")) { await Store.deleteWalk(w.id); go(ctx.base, true); route(); }
        if (b.dataset.a === "import") openWalkHelp();
        if (b.dataset.a === "delwalk" && await ask(`Delete the ${walkLabel(w, done)} walk?`, "Delete walk", true, "Its photos are removed from this device.")) { await Store.deleteWalk(w.id); go(ctx.base, true); route(); }
        if (b.dataset.a === "delsheet" && await ask(`Delete ${sheet.number}?`, "Delete drawing", true, "Removes the drawing, its capture points and every walk.")) { await Store.deleteSheet(sheet.id, true); Shared.schedule(ctx.project.id); go(ctx.up); }
      });
    };
    cleanup = () => pv.destroy();
  }
  async function startWalk(ctx) {
    const { sheet } = ctx;
    const proj = await Store.project(ctx.project.id);
    if (!proj.sample && !proj.oneDrive && !proj.skipFolder && MS.available() && MS.configured()) {
      toast("First pick this job's folder — that's where the walk will be saved.", 4000);
      return jobFolderDialog(proj, { required: true, onDone: () => { ctx.project = proj; route(); }, onSkip: () => startWalk(ctx) });
    }
    const s = sheetModal(`<h2>How are you shooting?</h2>
      <button class="mode-opt rec" data-m="video">${I.camera}<span><b>360 video walk <em class="mode-tag">Recommended</em></b><small>Insta360 X4 in timelapse mode. Start recording, tap each capture point as you pass it, stop. Then pick the video — the photos land on the drawing by themselves.</small></span></button>
      <button class="mode-opt" data-m="photo">${I.camera}<span><b>iPhone photos</b><small>No 360 camera. Your phone's camera opens at each capture point and the photo is saved there instantly.</small></span></button>
      <details class="mode-more"${sheet.points.length ? "" : " open"}><summary>More options</summary>
        <button class="mode-opt" data-m="path">${I.walk}<span><b>Path walk <em class="mode-tag test">Test</em></b><small>No capture points: phone sensors only, so expect the path to be off by a few meters. Tap where you start, record with the X4, walk, stop and tap where you are.</small></span></button>
        <button class="mode-opt" data-m="360">${I.camera}<span><b>X4 photo by photo</b><small>Tap “I'm at” and press the camera shutter at each capture point, then export and import the photos (placed in the order you took them).</small></span></button>
      </details>
      <button class="btn" style="width:100%;margin-top:6px" data-close>Cancel</button>`, "Start walk");
    s.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-m]"); if (!b) return;
      if ((b.dataset.m === "video" || b.dataset.m === "path") && sheet.points.length + (b.dataset.m === "path" ? 1 : 0)) VideoWalk.askMotion(); // iPhone's motion question now, not after recording starts
      s.remove();
      if (b.dataset.m !== "path" && !sheet.points.length) {
        if (!ctx.editable) return;
        const c = await choose("Add capture points first", "This walk needs numbered capture points on the drawing to tap as you pass them. It takes a couple of minutes.", [["add", "Add capture points", "primary"]]);
        if (c === "add") go(`${ctx.base}/edit`);
        return;
      }
      if (b.dataset.m === "path" && !sheet.scale && ctx.editable) {
        const c = await choose("Set the drawing scale first?", "A path walk turns your steps into distance on the drawing. Without the scale it can only stretch the path between your start and stop spots, which is much less accurate.", [["scale", "Set the scale (1 minute)", "primary"], ["go", "Walk without it"]]);
        if (c === "scale") return go(`${ctx.base}?scale=1`);
        if (c !== "go") return;
      }
      const u = Shared.on(proj) ? await MS.user().catch(() => null) : null;
      const w = await Store.saveWalk({ id: Store.uid(), sheetId: sheet.id, date: localDate(Date.now()), startedAt: Date.now(), status: "active", mode: b.dataset.m,
        jobFolderId: proj.oneDrive ? proj.oneDrive.id : undefined, by: u ? (u.name || u.username) : undefined,
        pointsAt: sheet.points.map((p) => ({ id: p.id, x: p.x, y: p.y })), // where the dots were for this walk
        taps: [], log: [], cursor: 0, heading: { ...(sheet.heading || { mode: "travel", offset: 0 }) } });
      go(`${ctx.base}/walk/${w.id}`);
    });
  }

  // ---------- POINT EDITOR ----------
  async function editPage(pid, sid) {
    const pj = await Store.project(pid);
    if (Shared.on(pj) && pj.shared) { // get teammates' latest dots first so an edit here doesn't undo theirs
      $app.innerHTML = `<div class="empty" style="padding-top:80px">Checking the team setup for changes…</div>`;
      await Promise.race([Shared.pull(pid, true).catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
    }
    const ctx = await sheetCtx(pid, sid);
    if (!ctx) return notFound();
    if (!ctx.editable) { toast("Sample drawings can't be edited"); return go(ctx.base, true); }
    document.body.classList.add("fullscreen");
    let sheet = await Store.rawSheet(sid);
    let pts = sheet.points.map((p) => ({ ...p }));
    let prefix = sheet.prefix || "P", adding = pts.length === 0, sel = null, dragFrom = null, saving = Promise.resolve();
    const okMoved = new Set(); // points the person already agreed to move this session
    const walksAt = (id) => ctx.walks.filter((w) => ctx.has(w.id, id)).length;
    $app.innerHTML = `<div class="tool">
      <div class="tool-bar">
        <a class="icon-btn ed-done" href="${ctx.base}" aria-label="Done">${I.back}</a>
        <div class="tool-title"><div class="t1">Capture points</div><div class="t2">${esc(ctx.sheet.number)} · ${esc(ctx.sheet.name)}</div></div>
        <a class="pill-btn accent ed-done" href="${ctx.base}">${I.check}<span>Done</span></a>
      </div>
      <div class="chips edit-bar">
        <label class="prefix-field"><span>Prefix</span><input type="text" id="prefix" value="${esc(prefix)}" maxlength="6" autocomplete="off"></label>
        <button class="chip" id="addMode" aria-pressed="${adding}">${I.plus}<span>Add capture points</span></button>
        <button class="chip" id="renum"><span>Renumber in order</span></button>
        <span class="chip-note" id="count"></span>
      </div>
      <div class="stage-wrap" id="stage"><div class="float-ctrls"><button class="fab" id="zIn" aria-label="Zoom in">${I.plus}</button><button class="fab" id="zOut" aria-label="Zoom out">${I.minus}</button><button class="fab" id="zFit" aria-label="Fit drawing">${I.fit}</button></div>
        <div class="hint-card" id="hint"></div></div></div>`;
    const stage = document.getElementById("stage");
    const pv = new PlanView(stage, {
      width: sheet.w, height: sheet.h, srcs: ctx.sheet.srcs, mdWidth: ctx.sheet.mdWidth, deferFull: true, labels: "always", cluster: false,
      initial: (v) => pts.length > 1 ? v.fitBounds(...bounds(pts, Math.max(sheet.w, sheet.h) * 0.05), false, 0.5) : v.fit(),
      onPin: (p) => { sel = p.id; render(); },
      onTap: (x, y) => {
        if (!adding) { if (sel) { sel = null; render(); } return; }
        if (x < 0 || y < 0 || x > sheet.w || y > sheet.h) return;
        const n = nextNum();
        const p = { id: Store.uid(), label: `${prefix}-${pad2(n)}`, x: Math.round(x), y: Math.round(y) };
        pts.push(p); sel = p.id; save(); render(); // new dots go at the end of the walk order (Earlier/Later to reorder)
      },
      onDragStart: (p) => { sel = p.id; const q = pts.find((z) => z.id === p.id); dragFrom = q ? { id: q.id, x: q.x, y: q.y } : null; return true; },
      onDragCancel: () => { const q = dragFrom && pts.find((z) => z.id === dragFrom.id); if (q) { q.x = dragFrom.x; q.y = dragFrom.y; } dragFrom = null; render(); }, // a pinch started on a dot
      onDragMove: (p, x, y) => { const q = pts.find((z) => z.id === p.id); q.x = Math.round(Math.max(0, Math.min(sheet.w, x))); q.y = Math.round(Math.max(0, Math.min(sheet.h, y))); render(); },
      onDragEnd: async (p) => {
        const q = pts.find((z) => z.id === p.id), from = dragFrom; dragFrom = null;
        const n = q ? walksAt(q.id) : 0;
        if (q && from && n && !okMoved.has(q.id)) {
          // moving a point that already has photos: usually you want a NEW dot (keeps old/new comparisons honest)
          const c = await choose(`${q.label} already has photos`, `It has photos from ${n} walk${n > 1 ? "s" : ""}, taken where it is now. For photos somewhere else, add a new capture point so “compare” stays apples-to-apples. Only move ${q.label} if it was in the wrong place.`,
            [["new", "Add a new capture point here instead", "primary"], ["move", `Move ${q.label} (it was in the wrong place)`, ""]]);
          if (c === "new") {
            const np = { id: Store.uid(), label: `${prefix}-${pad2(nextNum())}`, x: q.x, y: q.y };
            q.x = from.x; q.y = from.y; pts.push(np); sel = np.id; save(); render(); toast(`${np.label} added — ${q.label} stays where it was`); return;
          }
          if (c !== "move") { q.x = from.x; q.y = from.y; render(); return; }
          okMoved.add(q.id);
        }
        save(); render();
      }
    });
    stage.insertBefore(pv.el, stage.firstChild);
    function nextNum() { let m = 0; for (const p of pts) { const k = /-(\d+)$/.exec(p.label); if (k && p.label.startsWith(prefix + "-")) m = Math.max(m, +k[1]); } return m + 1; }
    /** Saves right away (queued in order) — leaving the editor waits for the last save, so the plan never shows old spots. */
    function save() {
      const snap = { points: pts.map((p) => ({ ...p })), prefix, editedAt: Date.now() };
      saving = saving.then(() => Store.updateSheet(sid, snap)).then((r) => { sheet = r; Shared.schedule(pid); })
        .catch((e) => toast("Couldn't save the capture points: " + (e.message || e), 5000));
    }
    function render() {
      pv.setPins(pts.map((p, i) => ({ id: p.id, x: p.x, y: p.y, n: i + 1, label: p.label, door: !!p.door, style: p.id === sel ? "sel" : undefined })));
      pv.setRoute(pts.map((p) => [p.x, p.y]), "#f26b1d");
      document.getElementById("count").textContent = `${pts.length} capture point${pts.length === 1 ? "" : "s"}`;
      document.getElementById("addMode").setAttribute("aria-pressed", adding);
      const hint = document.getElementById("hint");
      const sp = pts.find((p) => p.id === sel);
      if (sp) {
        const i = pts.indexOf(sp);
        hint.innerHTML = `<div class="grow"><div class="h1">${esc(sp.label)}${sp.door ? " · doorway" : ""} · stop ${i + 1} of ${pts.length}</div><div class="h2">${sp.door ? "On a walk, after the capture point inside the room, the app asks you to tap this door again on the way back out." : "Drag to move. Earlier/Later changes the walk order. In a doorway you walk in and back out of? Mark it Doorway."}</div></div>
          <div class="hint-actions"><button class="btn sm${sp.door ? " navy" : ""}" id="pDoor" aria-pressed="${!!sp.door}">${sp.door ? "✓ Doorway" : "Doorway"}</button><button class="btn sm" id="pUp" ${i === 0 ? "disabled" : ""}>Earlier</button><button class="btn sm" id="pDn" ${i === pts.length - 1 ? "disabled" : ""}>Later</button><button class="btn sm danger" id="pDel">${I.trash}</button></div>`;
        document.getElementById("pDoor").onclick = () => { if (sp.door) delete sp.door; else sp.door = true; save(); render(); };
        document.getElementById("pUp").onclick = () => { pts.splice(i, 1); pts.splice(i - 1, 0, sp); save(); render(); };
        document.getElementById("pDn").onclick = () => { pts.splice(i, 1); pts.splice(i + 1, 0, sp); save(); render(); };
        document.getElementById("pDel").onclick = () => { pts.splice(i, 1); sel = pts[Math.max(0, i - 1)] ? pts[Math.max(0, i - 1)].id : null; save(); render(); };
      } else {
        hint.innerHTML = `<div class="grow"><div class="h1">${adding ? `Tap the drawing to add ${esc(prefix)}-${pad2(nextNum())}` : "Tap a capture point to select it"}</div>
          <div class="h2">Capture points are walked in order (orange line). Drag one to move it.</div></div>`;
      }
    }
    render();
    document.getElementById("addMode").onclick = () => { adding = !adding; render(); };
    document.getElementById("prefix").onchange = (e) => { prefix = e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 6) || "P"; e.target.value = prefix; save(); render(); };
    document.getElementById("renum").onclick = async () => {
      if (ctx.walks.length && !(await ask("Renumber all capture points?", "Renumber", false, "Labels change to match the walk order. Update any stickers on site to match."))) return;
      pts.forEach((p, i) => (p.label = `${prefix}-${pad2(i + 1)}`)); save(); render(); toast("Capture points renumbered");
    };
    document.getElementById("zIn").onclick = () => pv.zoomAt(1.8, pv.vw / 2, pv.vh / 2, true);
    document.getElementById("zOut").onclick = () => pv.zoomAt(1 / 1.8, pv.vw / 2, pv.vh / 2, true);
    document.getElementById("zFit").onclick = () => pv.fit(true);
    $app.querySelectorAll(".ed-done").forEach((a) => (a.onclick = async (e) => {
      e.preventDefault(); a.style.opacity = ".6";
      await saving; // make sure every dot is saved before the plan loads
      go(ctx.base);
    }));
    cleanup = () => { pv.destroy(); };
  }

  // ---------- FIELD CAPTURE ----------
  // Two walk modes:
  //   "360"   — tap "I'm at L1-07", press the X4 shutter, import later (matched by time)
  //   "photo" — the iPhone camera opens right here; each photo is saved to the point instantly
  // Either mode can also attach regular phone photos to the current point.
  async function capturePage(pid, sid, wid) {
    const ctx = await sheetCtx(pid, sid);
    if (!ctx) return notFound();
    let walk = await Store.walk(wid);
    if (!walk || walk.status !== "active") return go(`${ctx.base}${walk ? "?w=" + walk.id : ""}`, true);
    if (walk.mode === "path") return pathCapture(ctx, walk);
    document.body.classList.add("fullscreen");
    const pts = ctx.sheet.points;
    const photoMode = walk.mode === "photo", videoMode = walk.mode === "video";
    const recording = () => !!(walk.rec && walk.rec.start);
    // video walks: the phone counts your steps and reads its compass, so the route between dots follows where you really went
    const motion = videoMode ? VideoWalk.motion({ steps: walk.steps, compass: walk.compass, gyro: walk.gyro, orient: walk.orient }) : null;
    let motionAsked = false;
    const startMotion = () => { // must run inside a tap (iPhone asks for permission)
      if (!motion || motion.on || motionAsked) return;
      motionAsked = true;
      motion.start().then((ok) => { if (!ok) toast("Motion sensors are off, so photos between capture points are spaced by time instead of your steps.", 4500); render(false); });
    };
    let photos = new Map(); // pointId -> [shot]
    async function loadPhotos() { photos = new Map(); for (const s of (await Store.shots(walk.id)).filter((s) => s.kind === "photo")) { if (!photos.has(s.pointId)) photos.set(s.pointId, []); photos.get(s.pointId).push(s); } }
    await loadPhotos();
    $app.innerHTML = `<div class="tool capture">
      <div class="tool-bar">
        <a class="icon-btn" href="${ctx.base}" aria-label="Leave (walk stays open)">${I.back}</a>
        <div class="tool-title"><div class="t1">${photoMode ? "Photo walk" : videoMode ? "Video walk" : "360 walk"} · ${esc(ctx.sheet.number)}</div><div class="t2" id="sub"></div></div>
        <span class="wake" id="wake"></span>
      </div>
      ${ctx.project.sample ? "" : `<div class="job-strip">${ctx.project.job ? `<b>Job ${esc(ctx.project.job)}</b> · ` : ""}${esc(ctx.project.name)}</div>`}
      <div class="stage-wrap" id="stage"><div class="float-ctrls cap-ctrls"><button class="fab" id="zIn" aria-label="Zoom in">${I.plus}</button><button class="fab" id="zOut" aria-label="Zoom out">${I.minus}</button><button class="fab" id="zFit" aria-label="Show all capture points">${I.fit}</button></div></div>
      <div class="cap-panel">
        <div class="cap-last" id="last" aria-live="polite"></div>
        <div class="cap-thumbs" id="thumbs"></div>
        ${photoMode
          ? `<label class="cap-btn" id="here" role="button"><span class="big"></span><span class="small"></span><input type="file" id="cam" accept="image/*" capture="environment" hidden></label>`
          : `<button class="cap-btn" id="here"></button>`}
        ${photoMode ? "" : `<label class="cap-phone" id="phoneBtn">${I.camera}<span>Add a phone photo here</span><input type="file" id="cam" accept="image/*" capture="environment" hidden></label>`}
        <div class="cap-row">
          <button class="btn" id="back">${I.prev} Back</button>
          <button class="btn" id="skip"></button>
          <button class="btn navy" id="end">End walk</button>
        </div>
      </div></div>`;
    const stage = document.getElementById("stage");
    const pv = new PlanView(stage, {
      width: ctx.sheet.w, height: ctx.sheet.h, srcs: ctx.sheet.srcs, mdWidth: ctx.sheet.mdWidth, deferFull: true, labels: "zoom", cluster: false, pad: 8,
      initial: (v) => { const p = pts[walk.cursor] || pts[pts.length - 1]; v.fitBounds(...bounds(pts, Math.max(ctx.sheet.w, ctx.sheet.h) * 0.03), false, 0.5); if (p && v.s < v.fitScale() * 1.6) v.centerOn(p.x, p.y, v.s * 1.8); },
      onPin: (p) => pointMenu(p),
      onTap: (x, y) => { // one tap on an empty spot → "add a capture point here?"; a double-tap still zooms
        const [sx, sy] = pv.toScreen(x, y), now = performance.now(), lt = capturePage.lastTap;
        clearTimeout(capturePage.tapTimer);
        if (lt && now - lt.t < 320 && Math.hypot(lt.x - sx, lt.y - sy) < 30) { capturePage.lastTap = null; return pv.zoomAt(2.2, sx, sy, true); }
        capturePage.lastTap = { t: now, x: sx, y: sy };
        capturePage.tapTimer = setTimeout(() => addHere(x, y), 340);
      }
    });
    stage.insertBefore(pv.el, stage.firstChild);
    document.getElementById("zIn").onclick = () => pv.zoomAt(1.8, pv.vw / 2, pv.vh / 2, true);
    document.getElementById("zOut").onclick = () => pv.zoomAt(1 / 1.8, pv.vw / 2, pv.vh / 2, true);
    document.getElementById("zFit").onclick = () => pv.fitBounds(...bounds(pts, Math.max(ctx.sheet.w, ctx.sheet.h) * 0.03), true, 0.5);
    const tapped = () => { const m = new Map(); for (const t of walk.taps) m.set(t.pointId, t.t); return m; };
    const backOut = () => (walk.backOut && !photoMode ? pts.find((q) => q.id === walk.backOut) : null); // see logPoint
    async function persist() { if (motion) { walk.steps = motion.steps.slice(); walk.compass = motion.compass.slice(); walk.gyro = motion.gyro.slice(); walk.orient = motion.orient.slice(); } walk = await Store.saveWalk(walk, true); }
    let busy = false;
    function render(follow) {
      const tm = tapped();
      const skipped = new Set(walk.log.filter((l) => l.type === "skip").map((l) => l.pointId));
      const cur = pts[walk.cursor];
      const done = (p) => photoMode ? photos.has(p.id) : tm.has(p.id);
      pv.setPins(pts.map((p, i) => ({ id: p.id, x: p.x, y: p.y, n: i + 1, label: p.label, door: !!p.door,
        style: (backOut() ? p.id === backOut().id : cur && p.id === cur.id) ? "next" : done(p) ? "done" : skipped.has(p.id) ? "skip" : undefined })));
      pv.setRoute(pts.map((p) => [p.x, p.y]), "#f26b1d");
      const nDone = pts.filter(done).length;
      document.getElementById("sub").textContent = `${fmtDate(walk.date)} · ${nDone} of ${pts.length} ${photoMode ? "photographed" : "logged"}${motion && motion.on ? ` · ${motion.steps.length} steps` : ""}`;
      const btn = document.getElementById("here");
      const curPhotos = cur ? photos.get(cur.id) || [] : [];
      if (photoMode) {
        btn.classList.toggle("disabled", !cur || busy);
        btn.querySelector(".big").textContent = busy ? "Saving photo…" : cur ? (curPhotos.length ? `Another photo at ${cur.label}` : `Take photo at ${cur.label}`) : "All capture points done";
        btn.querySelector(".small").textContent = busy ? "One moment" : cur ? (curPhotos.length ? `${curPhotos.length} saved here · tap “Next” when done` : "Opens your camera · the photo saves to this capture point") : "Tap “End walk” when you're finished";
      } else if (videoMode && !recording()) { btn.innerHTML = `<span class="big">● Camera is recording</span><span class="small">Press record on the X4, then tap this right away</span>`; btn.disabled = false; btn.classList.add("rec"); }
      else if (backOut()) { btn.classList.remove("rec"); btn.innerHTML = `<span class="big">Back out: I'm at ${esc(backOut().label)}</span><span class="small">The doorway — tap as you walk back out through it</span>`; btn.disabled = false; }
      else if (cur) { btn.classList.remove("rec"); btn.innerHTML = `<span class="big">I'm at ${esc(cur.label)}</span><span class="small">${tm.has(cur.id) ? "Already logged — tap again to re-log" : videoMode ? "Tap as you pass it — keep walking" : "Tap, then press the camera shutter"}</span>`; btn.disabled = false; }
      else { btn.innerHTML = `<span class="big">All capture points done</span><span class="small">Tap “End walk” when you're finished</span>`; btn.disabled = true; }
      const pb = document.getElementById("phoneBtn"); if (pb) pb.classList.toggle("disabled", !cur || busy);
      document.getElementById("back").disabled = walk.cursor <= 0;
      const sk = document.getElementById("skip");
      sk.disabled = !cur && !backOut();
      sk.innerHTML = backOut() ? `Other door` : photoMode && cur && curPhotos.length ? `Next ${I.next}` : `Skip ${I.next}`;
      sk.classList.toggle("primary", !!(photoMode && cur && curPhotos.length));
      // thumbnails of phone photos at the current point
      document.getElementById("thumbs").innerHTML = curPhotos.map((s) => `<span class="cap-thumb" style="background-image:url('${s.previewUrl}')"><button data-del="${s.id}" aria-label="Delete this photo">${I.close}</button></span>`).join("");
      document.querySelectorAll("#thumbs [data-del]").forEach((b) => b.onclick = async () => { if (await ask("Delete this photo?", "Delete", true)) { await Store.deleteShot(b.dataset.del); await loadPhotos(); render(false); } });
      const lastTap = walk.log[walk.log.length - 1];
      const lp = lastTap && pts.find((p) => p.id === lastTap.pointId);
      const msg = videoMode && !recording() ? "Start recording on the camera first." : videoMode && (!lastTap || !lp) ? `<span class="ok">●</span> Recording since ${fmtTime(walk.rec.start)} — tap each capture point as you pass it. Blocked? Skip it. Extra spot? Tap the drawing there.`
        : !lastTap || !lp ? (photoMode ? "Stand on the highlighted capture point and take a photo." : "Stand on the highlighted capture point, then tap the big button.")
        : lastTap.type === "skip" ? `${esc(lp.label)} skipped`
        : lastTap.type === "photo" ? `<span class="ok">✓</span> Photo saved to ${esc(lp.label)} at ${fmtTime(lastTap.t)}`
        : `<span class="ok">✓</span> ${esc(lp.label)} logged at ${fmtTime(lastTap.t)}`;
      document.getElementById("last").innerHTML = msg;
      const focus = backOut() || cur;
      if (follow && focus) pv.centerOn(focus.x, focus.y, Math.max(pv.s, pv.fitScale() * 1.5), true);
    }
    // Doorways: after the capture point inside a room you came into through a Doorway, the big button asks you to tap
    // that doorway again on the way back out (so the path goes out the door, not through a wall). Skip = left another way.
    async function logPoint(p, buzzed) {
      if (!buzzed) haptic(); // first, while it's still part of the tap (iPhone only plays it then)
      const t = Date.now(), prev = walk.taps[walk.taps.length - 1], prevPt = prev && pts.find((q) => q.id === prev.pointId);
      walk.taps.push({ pointId: p.id, t }); walk.log.push({ type: "tap", pointId: p.id, t });
      if (walk.backOut === p.id) walk.backOut = null; // walked back out: carry on to the next capture point (cursor unchanged)
      else {
        walk.cursor = pts.indexOf(p) + 1;
        if (p.door) walk.backOut = null;
        else if (prevPt && prevPt.door && prevPt.id !== p.id && walk.taps.filter((t) => t.pointId === prevPt.id).length % 2 === 1) walk.backOut = prevPt.id; // came in through a doorway (tapped it an odd number of times = going in; even = already back out)
      }
      await persist();
      const btn = document.getElementById("here");
      btn.classList.add("flash"); setTimeout(() => btn.classList.remove("flash"), 450);
      render(true);
    }
    // phone camera → photo saved to the current point immediately
    document.getElementById("cam").onchange = async (e) => {
      const files = [...e.target.files]; e.target.value = "";
      const p = pts[walk.cursor]; if (!p || !files.length) return;
      busy = true; render(false);
      try {
        for (const f of files) {
          const out = await ImageIO.processRegular(f);
          const rec = { id: Store.uid(), walkId: walk.id, pointId: p.id, kind: "photo", blob: out.blob, previewBlob: out.previewBlob, w: out.w, h: out.h, takenAt: out.takenAt, name: f.name, align: null };
          const keep = Store.keepOriginals();
          try { await Store.saveShot(keep ? { ...rec, originalBlob: f, originalName: f.name, originalType: f.type || "image/jpeg", originalSize: f.size } : rec); }
          catch (err) { if (!keep) throw err; await Store.saveShot({ ...rec, originalDropped: true }); toast("Phone storage is full — saved the photo, but not its full-size original.", 5000); }
        }
        const t = Date.now();
        if (photoMode && !walk.taps.some((x) => x.pointId === p.id)) walk.taps.push({ pointId: p.id, t });
        walk.log.push({ type: "photo", pointId: p.id, t });
        await persist(); await loadPhotos();
        haptic();
        const btn = document.getElementById("here"); btn.classList.add("flash"); setTimeout(() => btn.classList.remove("flash"), 450);
      } catch (err) { toast("Couldn't save that photo: " + (err.message || err), 4000); }
      busy = false; render(false);
    };
    // A spot that isn't on the plan (a detour around a blocked area, something worth a photo): tap the drawing there.
    async function addHere(x, y) {
      if (!ctx.editable || (videoMode && !recording())) return;
      const c = await choose("Add a capture point here?", "For a spot that isn't on your plan, like a detour around a blocked area. It's added to the drawing for future walks too.",
        [["add", photoMode ? "Add it and take photos here" : "Add it — I'm here now", "primary"]]);
      if (c !== "add") return;
      const pre = ctx.sheet.prefix || "P";
      const nums = pts.map((q) => +(/-(\d+)$/.exec(q.label || "") || [0, 0])[1]);
      const np = { id: Store.uid(), label: `${pre}-${pad2(Math.max(0, ...nums) + 1)}`, x: Math.round(x), y: Math.round(y), added: walk.id };
      pts.splice(Math.min(walk.cursor, pts.length), 0, np); // it's where you are now, so it goes next in the walk order
      await Store.updateSheet(ctx.sheet.id, { points: pts.map(({ added, ...q }) => q), editedAt: Date.now() });
      Shared.schedule(ctx.project.id);
      if (walk.pointsAt) walk.pointsAt.push({ id: np.id, x: np.x, y: np.y });
      if (photoMode) { walk.cursor = pts.indexOf(np); await persist(); render(true); toast(`${np.label} added — take its photo`); }
      else { await logPoint(np); toast(`${np.label} added and logged`); }
    }
    function pointMenu(pin) {
      const p = pts.find((q) => q.id === pin.id); if (!p) return;
      const s = sheetModal(`<h2>${esc(p.label)}</h2><p class="card-meta" style="margin:-6px 0 14px">Stop ${pts.indexOf(p) + 1} of ${pts.length}${photos.has(p.id) ? ` · ${photos.get(p.id).length} photo${photos.get(p.id).length > 1 ? "s" : ""}` : ""}</p>
        <div class="btn-row" style="flex-direction:column">${photoMode ? "" : `<button class="btn primary" data-a="log">I'm at ${esc(p.label)} now</button>`}<button class="btn ${photoMode ? "primary" : ""}" data-a="next">${photoMode ? `Go to ${esc(p.label)}` : "Make it the next capture point"}</button><button class="btn" data-close>Cancel</button></div>`, p.label);
      s.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-a]"); if (!b) return; s.remove();
        if (b.dataset.a === "log") { haptic(); startMotion(); logPoint(p, true); }
        else { walk.cursor = pts.indexOf(p); await persist(); render(true); }
      });
    }
    if (!photoMode) document.getElementById("here").onclick = async () => {
      haptic(); // before anything else in the tap (asking for motion access can use up the tap on iPhone)
      startMotion();
      if (videoMode && !recording()) { walk.rec = { start: Date.now() }; walk.log.push({ type: "rec-start", t: walk.rec.start }); await persist(); return render(false); }
      const bo = backOut(); if (bo) return logPoint(bo, true);
      const p = pts[walk.cursor]; if (p) logPoint(p, true);
    };
    document.getElementById("skip").onclick = async () => {
      const bo = backOut(); if (bo) { walk.log.push({ type: "back-skip", pointId: bo.id, t: Date.now() }); walk.backOut = null; await persist(); toast("OK — you left through another door"); return render(true); }
      const p = pts[walk.cursor]; if (!p) return;
      if (!(photoMode && photos.has(p.id))) walk.log.push({ type: "skip", pointId: p.id, t: Date.now() });
      walk.cursor++; await persist(); render(true);
    };
    document.getElementById("back").onclick = async () => { walk.cursor = Math.max(0, walk.cursor - 1); await persist(); render(true); };
    document.getElementById("end").onclick = async () => {
      const n = photoMode ? pts.filter((p) => photos.has(p.id)).length : tapped().size;
      const detail = photoMode ? `${n} of ${pts.length} capture points have photos. They're already on the drawing.` : videoMode ? `${n} of ${pts.length} capture points tapped. Press STOP on the camera, then tap the button below right away.` : `${n} of ${pts.length} capture points logged. Next: export the photos from the Insta360 app and import them.`;
      // nothing captured: don't leave an empty walk behind (it would show up as a date with 0 photos)
      if (!n && !(photos && photos.size)) {
        const c = await choose(videoMode && !recording() ? "The walk never started" : photoMode ? "No photos on this walk" : "No capture points tapped",
          videoMode && !recording() ? "“Camera is recording” was never tapped, so there's nothing to save." : photoMode ? "There's nothing to save." : "Without taps, the photos can't be placed on the drawing.",
          [["discard", "Discard this walk", "danger"], ["keep", "Keep walking", "primary"]]);
        if (c === "discard") { walk.status = "discarded"; if (motion) motion.stop(); await Store.deleteWalk(walk.id); toast("Walk discarded"); go(ctx.base, true); }
        return;
      }
      if (!(await ask(videoMode ? "Stop the camera" : "End this walk?", videoMode ? "Camera stopped — end walk" : "End walk", false, detail))) return;
      walk.status = "done"; walk.endedAt = Date.now();
      if (videoMode) { walk.rec = { ...walk.rec, end: walk.endedAt }; walk.log.push({ type: "rec-end", t: walk.endedAt }); walk.steps = motion.steps.slice(); walk.compass = motion.compass.slice(); walk.gyro = motion.gyro.slice(); walk.orient = motion.orient.slice(); motion.stop(); }
      await Store.saveWalk(walk);
      if (photoMode) { toast(`Walk saved · ${n} capture point${n === 1 ? "" : "s"} photographed`); go(`${ctx.base}?w=${walk.id}&backup=1`, true); }
      else go(`${ctx.base}/import/${walk.id}`, true);
    };
    // keep the screen awake
    let lock = null;
    const wakeEl = document.getElementById("wake");
    async function acquire() {
      if (!("wakeLock" in navigator)) { wakeEl.textContent = "Screen may sleep"; wakeEl.className = "wake warn"; wakeEl.title = "Set Auto-Lock to Never during walks"; return; }
      try { lock = await navigator.wakeLock.request("screen"); wakeEl.textContent = "Screen stays on"; wakeEl.className = "wake ok"; lock.addEventListener("release", () => { if (document.visibilityState === "visible") { wakeEl.textContent = "Screen may sleep"; wakeEl.className = "wake warn"; } }); }
      catch (e) { wakeEl.textContent = "Screen may sleep"; wakeEl.className = "wake warn"; wakeEl.title = "Set Auto-Lock to Never during walks"; }
    }
    const onVis = () => { if (document.visibilityState === "visible") acquire(); };
    document.addEventListener("visibilitychange", onVis);
    acquire();
    wakeEl.onclick = () => { if (wakeEl.classList.contains("warn")) toast("Your phone may lock during the walk. Set Settings → Display → Auto-Lock to Never while walking.", 4500); };
    render(false);
    let mTimer = null, mSaved = 0;
    if (motion) {
      motion.onStep = () => { const sub = document.getElementById("sub"); if (sub) sub.textContent = sub.textContent.replace(/ · \d+ steps$/, "") + ` · ${motion.steps.length} steps`; };
      mTimer = setInterval(() => { if (motion.on && motion.steps.length + motion.compass.length !== mSaved && walk.status === "active") { mSaved = motion.steps.length + motion.compass.length; persist().catch(() => {}); } }, 5000);
    }
    cleanup = () => { document.removeEventListener("visibilitychange", onVis); if (lock) lock.release().catch(() => {}); if (motion) { clearInterval(mTimer); if (walk.status === "active") persist().catch(() => {}); motion.stop(); } pv.destroy(); };
  }

  // ---------- PATH WALK (test): no capture points ----------
  // Tap where you start → Start (press record on the X4 at the same time) → walk anywhere → Stop → tap where you are.
  // The phone's steps + gyro give the path's shape; it's fitted between the spots you tapped ("anchors").
  // Optional "I'm here" taps along the way tighten it; start + stop alone is the normal way (the drawing scale handles walks that double back).
  async function pathCapture(ctx, walk) {
    document.body.classList.add("fullscreen");
    walk.anchors = walk.anchors || [];
    let arm = null; // "start" | "here" | "end": the next tap on the drawing places that spot
    if (!walk.anchors.length) arm = "start";
    else if (walk.rec && walk.rec.stopAt && !walk.anchors.some((a) => a.end)) arm = "end";
    $app.innerHTML = `<div class="tool capture">
      <div class="tool-bar">
        <a class="icon-btn" href="${ctx.base}" aria-label="Leave (walk stays open)">${I.back}</a>
        <div class="tool-title"><div class="t1">Path walk · ${esc(ctx.sheet.number)}</div><div class="t2" id="sub"></div></div>
        <span class="wake" id="wake"></span>
      </div>
      ${ctx.project.sample ? "" : `<div class="job-strip">${ctx.project.job ? `<b>Job ${esc(ctx.project.job)}</b> · ` : ""}${esc(ctx.project.name)}</div>`}
      <div class="stage-wrap" id="stage"><div class="float-ctrls cap-ctrls"><button class="fab" id="zIn" aria-label="Zoom in">${I.plus}</button><button class="fab" id="zOut" aria-label="Zoom out">${I.minus}</button><button class="fab" id="zFit" aria-label="Show the whole drawing">${I.fit}</button></div></div>
      <div class="cap-panel">
        <div class="cap-last" id="last" aria-live="polite"></div>
        <button class="cap-btn" id="main"></button>
        <div class="cap-row" id="row"></div>
      </div></div>`;
    const stage = document.getElementById("stage");
    const motion = VideoWalk.motion({ steps: walk.steps, compass: walk.compass, gyro: walk.gyro, orient: walk.orient, accel: walk.accel, keepRaw: true }); // path walks (test) keep the raw bounce for tuning
    const pv = new PlanView(stage, {
      width: ctx.sheet.w, height: ctx.sheet.h, srcs: ctx.sheet.srcs, mdWidth: ctx.sheet.mdWidth, deferFull: true, labels: "always", cluster: false, pad: 8,
      initial: (v) => v.fit(),
      onTap: (x, y) => { if (arm) placeAnchor(arm, Math.round(x), Math.round(y)); }
    });
    stage.insertBefore(pv.el, stage.firstChild);
    document.getElementById("zIn").onclick = () => pv.zoomAt(1.8, pv.vw / 2, pv.vh / 2, true);
    document.getElementById("zOut").onclick = () => pv.zoomAt(1 / 1.8, pv.vw / 2, pv.vh / 2, true);
    document.getElementById("zFit").onclick = () => pv.fit(true);
    const recording = () => !!(walk.rec && walk.rec.start && !walk.rec.stopAt);
    async function persist() { walk.steps = motion.steps.slice(); walk.compass = motion.compass.slice(); walk.gyro = motion.gyro.slice(); walk.orient = motion.orient.slice(); walk.accel = motion.accel.slice(); walk = await Store.saveWalk(walk, true); }
    async function placeAnchor(kind, x, y) {
      if (x < 0 || y < 0 || x > ctx.sheet.w || y > ctx.sheet.h) return;
      haptic();
      if (kind === "start") { walk.anchors = [{ id: "a0", x, y, start: true }]; arm = null; }
      else if (kind === "here") { walk.anchors.push({ id: "a" + walk.anchors.length, x, y, t: arm === "here" && placeAnchor.hereAt ? placeAnchor.hereAt : Date.now() }); arm = null; toast("Marked — keep walking"); }
      else if (kind === "end") { walk.anchors.push({ id: "a" + walk.anchors.length, x, y, t: walk.rec.stopAt, end: true }); arm = null; }
      await persist(); render();
      if (kind === "end") finish();
    }
    async function finish() {
      if (!(await ask("Now press STOP on the X4", "Camera stopped — done", false, "Then pick the video on the next screen and the photos land on your path."))) { render(); return; }
      motion.stop();
      walk.rec = { ...walk.rec, end: walk.rec.stopAt };
      walk.taps = walk.anchors.map((a) => ({ pointId: a.id, t: a.t }));
      walk.status = "done"; walk.endedAt = walk.rec.stopAt;
      await persist();
      go(`${ctx.base}/import/${walk.id}`, true);
    }
    function render() {
      const n = walk.anchors.length, mins = recording() ? Math.floor((Date.now() - walk.rec.start) / 60000) : 0;
      pv.setPins(walk.anchors.map((a, i) => ({ id: a.id, x: a.x, y: a.y, label: a.start ? "Start" : a.end ? "Stop" : "Here " + i, style: a.start ? "next" : "done" })));
      pv.setRoute(walk.anchors.map((a) => [a.x, a.y]), "#0e4b8d");
      document.getElementById("sub").textContent = recording() ? `Walking · ${motion.steps.length} steps · ${mins} min` : walk.rec && walk.rec.stopAt ? "Stopped" : "Not started";
      const main = document.getElementById("main"), row = document.getElementById("row"), last = document.getElementById("last");
      main.classList.remove("rec"); main.disabled = false;
      if (arm === "start") { last.textContent = "Tap the drawing where you're standing."; main.innerHTML = `<span class="big">Tap your start spot</span><span class="small">on the drawing above</span>`; main.disabled = true; row.innerHTML = ""; }
      else if (!walk.rec || !walk.rec.start) {
        last.innerHTML = `<span class="ok">✓</span> Start spot set. Get the X4 ready.`;
        main.classList.add("rec"); main.innerHTML = `<span class="big">● Start walk</span><span class="small">Press record on the X4 at the same time</span>`;
        row.innerHTML = `<button class="btn" id="reStart">Move start spot</button>`;
      } else if (arm === "end") { last.textContent = "Tap the drawing where you are now."; main.innerHTML = `<span class="big">Tap where you stopped</span><span class="small">on the drawing above</span>`; main.disabled = true; row.innerHTML = ""; }
      else if (arm === "here") { last.textContent = "Tap the drawing where you're standing right now."; main.innerHTML = `<span class="big">Tap where you are</span><span class="small">on the drawing above</span>`; main.disabled = true; row.innerHTML = `<button class="btn" id="cancelHere">Cancel</button>`; }
      else {
        last.innerHTML = `<span class="ok">●</span> Recording since ${fmtTime(walk.rec.start)}. Walk anywhere. Just tap Stop when you're done.`;
        main.innerHTML = `<span class="big">■ Stop walk</span><span class="small">Wherever you are</span>`;
        row.innerHTML = `<button class="btn" id="here">📍 I'm here (optional)</button>`;
      }
      const bind = (id, fn) => { const b = document.getElementById(id); if (b) b.onclick = fn; };
      bind("reStart", () => { arm = "start"; walk.anchors = []; render(); });
      bind("cancelHere", () => { arm = null; render(); });
      bind("here", () => { haptic(); if (!motion.on) motion.start(); placeAnchor.hereAt = Date.now(); arm = "here"; render(); }); // the time you pressed it = when you were there
    }
    document.getElementById("main").onclick = async () => {
      haptic(); // first in the tap (see capture walk)
      if (!walk.rec || !walk.rec.start) {
        if (!motion.on) motion.start().then((ok) => { if (!ok) toast("Motion sensors are off — the path can't be tracked. Allow motion access and try again.", 5000); render(); });
        walk.rec = { start: Date.now() }; walk.anchors[0].t = walk.rec.start; await persist(); return render();
      }
      if (recording()) { if (!motion.on) motion.start(); walk.rec.stopAt = Date.now(); arm = "end"; await persist(); render(); }
    };
    // keep the screen awake; save the sensors every few seconds; refresh the step count
    let lock = null; try { if ("wakeLock" in navigator) lock = await navigator.wakeLock.request("screen"); } catch (e) {}
    if (recording() && !motion.on) toast("Tap “I'm here” or “Stop” to keep tracking after the app was closed.", 4500);
    const tick = setInterval(() => { if (recording()) { persist().catch(() => {}); const sub = document.getElementById("sub"); if (sub) sub.textContent = `Walking · ${motion.steps.length} steps · ${Math.floor((Date.now() - walk.rec.start) / 60000)} min`; } }, 3000);
    render();
    cleanup = () => { clearInterval(tick); if (walk.status === "active") persist().catch(() => {}); motion.stop(); if (lock) lock.release().catch(() => {}); pv.destroy(); };
  }

  // ---------- VIDEO WALK IMPORT ----------
  // The phone logged "camera recording" + each dot tap + "camera stopped". The video is lined up from those taps alone:
  // walk length ÷ video length = timelapse speed; each tap → a moment in the video. Frames are made right here (phone or laptop).
  async function videoImportPage(ctx, walk) {
    const pts = ctx.sheet.points, isPath = walk.mode === "path";
    const at = isPath ? new Map((walk.anchors || []).map((q) => [q.id, q])) : walk.pointsAt ? new Map(walk.pointsAt.map((q) => [q.id, q])) : null;
    const posOf = (id) => { const p = (at && at.get(id)) || pts.find((q) => q.id === id); return p ? { x: p.x, y: p.y } : null; };
    const label = (id) => { if (isPath) { const a = at.get(id); return a ? (a.start ? "Start" : a.end ? "Stop" : "Here " + id.slice(1)) : "?"; } return (pts.find((q) => q.id === id) || {}).label || "?"; };
    const allTaps = walk.taps.filter((t) => posOf(t.pointId)).sort((a, b) => a.t - b.t); // every pass is a checkpoint (in and back out a door)
    const taps = Match.effectiveTaps(allTaps);
    const planTaps = isPath ? allTaps : VideoWalk.doorExits(allTaps, (id) => !!(pts.find((q) => q.id === id) || {}).door, posOf, walk.steps || [], walk.log || []);
    const rec = walk.rec || {};
    const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
    const mot = { steps: walk.steps || [], compass: walk.compass || [], gyro: walk.gyro || [] }; // the phone's steps, gyro and compass from the walk
    if (!isPath) mot.maxBend = 0.25; // between capture points the walk is nearly straight: don't trust a shape that swings far off the line
    if (isPath && ctx.sheet.scale) { mot.pxPerM = ctx.sheet.scale.pxPerM; mot.stride = Store.stride(); } // real size on the drawing
    shell(`<h1 class="page-title">Import video</h1>
      <p class="page-sub">${esc(ctx.sheet.number)} · walk of ${fmtDate(walk.date)} · ${taps.length} capture point${taps.length === 1 ? "" : "s"} tapped${rec.start && rec.end ? ` · recorded ${mmss((rec.end - rec.start) / 1000)}` : ""}</p>
      <div id="imp"></div>`, { back: `${ctx.base}?w=${walk.id}` });
    const box = document.getElementById("imp");
    if (!rec.start || !rec.end) { box.innerHTML = `<div class="notice">This walk has no recording start/stop times, so the video can't be lined up. Start a new <b>360 video</b> walk and tap “Camera is recording” when you press record.</div>`; return; }
    if (isPath && allTaps.length < 2) { box.innerHTML = `<div class="notice">This path walk has no stop spot, so the path can't be placed. Start a new path walk and tap where you stop.</div>`; return; }
    if (!taps.length) { box.innerHTML = `<div class="notice">No capture points were tapped during this walk, so there's nothing to place.</div>`; return; }
    box.innerHTML = `<div class="card" style="padding:16px">
        <ol class="steps-list"><li><b>Insta360 app:</b> open this walk's video → <b>Export</b> as a <b>360° video (MP4)</b>. Don't trim it.</li><li>On a phone, export at <b>4K or 5.7K</b> (8K can be too much for a phone; fine on a laptop).</li><li>Tap <b>Choose video</b> and pick it.</li></ol>
        <label class="btn primary big-btn" style="cursor:pointer">${I.upload} Choose video<input type="file" id="vpick" accept="video/*,.mp4,.mov" hidden></label>
        <p class="card-meta" style="margin-top:10px">Works on a phone or a laptop. The photos are made right here — the video itself isn't stored.</p></div>`;
    document.getElementById("vpick").onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = ""; if (!f) return;
      box.innerHTML = `<div class="card" style="padding:16px"><b>Opening ${esc(f.name)} (${MB(f.size)})…</b><div class="vi-peek" id="vHost" style="margin-top:10px"></div>
        <p class="card-meta" style="margin-top:8px">If it doesn't start in a few seconds, tap the button on the video.</p></div>`;
      try { lineUp(await VideoWalk.open(f, box.querySelector("#vHost")), f); }
      catch (err) { box.innerHTML = `<div class="notice"><b>Couldn't open the video.</b> ${esc(err.message || err)}</div><button class="btn" style="margin-top:10px" id="vAgain">Pick another video</button>`; box.querySelector("#vAgain").onclick = () => videoImportPage(ctx, walk); }
    };
    function lineUp(src, file) {
      const ratio = src.w / src.h;
      if (ratio < 1.9 || ratio > 2.1) { src.close(); box.innerHTML = `<div class="notice"><b>That isn't a 360 video.</b> It's ${src.w}×${src.h}; a 360 export is twice as wide as it is tall. In the Insta360 app, export it as a <b>360° video</b>.</div>`; return; }
      const real = (rec.end - rec.start) / 1000, sync = VideoWalk.syncGuess(real, src.dur), scale = sync.scale; // standard timelapse speed + camera head start
      let offset = walk.video && walk.video.nudged ? walk.video.offset || 0 : sync.offset, nudged = !!(walk.video && walk.video.nudged), every = 3, check = 0, tok = 0;
      const speed = scale > 1.4 ? `timelapse — each second of video covers about ${scale.toFixed(scale < 10 ? 1 : 0)} s of walking` : "normal speed";
      const warn = scale < 0.85 && !sync.snapped ? `<div class="notice" style="margin-bottom:10px">The video (${mmss(src.dur)}) is longer than the recorded walk (${mmss(real)}). The camera was probably started before you tapped “Camera is recording”, or stopped after you ended the walk. Use the nudge buttons to line up the first capture point.</div>` : "";
      box.innerHTML = `${warn}<div class="card" style="padding:16px">
          <label class="field"><span>${isPath ? "Photos along your path" : "Photos between capture points"}</span><select id="vEvery"><option value="2">Every 2 seconds of walking</option><option value="3" selected>Every 3 seconds of walking</option><option value="5">Every 5 seconds of walking</option>${isPath ? "" : `<option value="0">None — capture point photos only</option>`}</select></label>
          <p class="card-meta" id="vEst"></p>
          <button class="btn primary big-btn" id="vGo">${I.check} Make the photos</button>
          <p class="card-meta" style="margin-top:8px">Keep this screen open while it works. Video ${mmss(src.dur)} · walk ${mmss(real)} · ${speed}.${sync.snapped && Math.abs(sync.offset) >= 0.5 ? ` The camera started about ${Math.abs(sync.offset).toFixed(1)} s ${sync.offset > 0 ? "before" : "after"} you tapped “Camera is recording” — lined up automatically.` : ""}</p></div>
        <div class="card" style="padding:16px;margin-top:12px">
          <b>Optional: check the timing</b>
          <p class="card-meta" style="margin:4px 0 10px">Most walks need no change. Looking forward from where you tapped <b id="vLbl"></b>:</p>
          <div class="vi-peek crop" id="vPeek"><span class="vi-load" id="vLoad">Loading frame…</span></div>
          <div class="chips vi-dots">${taps.map((t, k) => `<button class="chip" data-k="${k}" aria-pressed="${k === 0}">${esc(label(t.pointId))}</button>`).join("")}</div>
          <div class="vi-nudge"><button class="btn sm" data-n="-5">−5 s</button><button class="btn sm" data-n="-1">−1 s</button><span id="vOff">on time</span><button class="btn sm" data-n="1">+1 s</button><button class="btn sm" data-n="5">+5 s</button></div>
          <p class="card-meta" style="margin-top:6px">If it shows a spot you hadn't reached yet, tap −. If you'd already walked past it, tap +.</p>
        </div>`;
      const load = box.querySelector("#vLoad");
      box.querySelector("#vPeek").prepend(src.video); // the video itself is the preview (iPhone only reads videos that are on screen)
      const est = () => {
        const n = VideoWalk.plan(planTaps, rec, posOf, every || 1e9, mot).frames.length;
        if (isPath) { box.querySelector("#vEst").textContent = `About ${n} photos along your path · about ${MB(n * 0.7e6)} on this phone.`; return; }
        box.querySelector("#vEst").textContent = `${taps.length} capture point photo${taps.length === 1 ? "" : "s"}${every ? ` + about ${n - taps.length} along the route` : ""} · about ${MB(taps.length * 1.6e6 + (n - taps.length) * 0.7e6)} on this phone.`;
      };
      const show = async () => {
        const my = ++tok; load.hidden = false;
        box.querySelector("#vLbl").textContent = label(taps[check].pointId);
        const o = Math.round(offset * 10) / 10;
        box.querySelector("#vOff").textContent = (o ? `${o > 0 ? "+" : "−"}${Math.abs(o)} s` : "on time") + (!nudged && sync.snapped && o ? " (auto)" : "");
        try { await VideoWalk.show(src, VideoWalk.videoTime(taps[check].t, rec, scale, offset)); if (my === tok) load.hidden = true; }
        catch (err) { if (my === tok) load.textContent = err.message || "Couldn't read that frame"; }
      };
      box.querySelectorAll(".vi-dots .chip").forEach((b) => (b.onclick = () => { check = +b.dataset.k; box.querySelectorAll(".vi-dots .chip").forEach((x) => x.setAttribute("aria-pressed", x === b)); show(); }));
      box.querySelectorAll("[data-n]").forEach((b) => (b.onclick = () => { offset += +b.dataset.n; nudged = true; show(); }));
      box.querySelector("#vEvery").onchange = (e) => { every = +e.target.value; est(); };
      est(); show();
      box.querySelector("#vGo").onclick = () => extract(src, file, scale, offset, every, { nudged, auto: sync.snapped ? sync.offset : undefined });
    }
    async function extract(src, file, scale, offset, every, sy) {
      const planned = VideoWalk.plan(planTaps, rec, posOf, every || 1e9, mot);
      const segs = planned.segs, frames = isPath ? planned.frames.map((f) => (f.kind === "360" ? { ...f, kind: "trail", pointId: undefined, pass: f.pointId } : f)) : planned.frames; // path walks: no capture points, every frame is "along the path"
      let stop = false, lock = null;
      try { if ("wakeLock" in navigator) lock = await navigator.wakeLock.request("screen"); } catch (e) {}
      box.innerHTML = `<div class="card" style="padding:16px"><b id="xMsg">Making photos…</b><div class="vi-peek" id="xPeek" style="margin:10px 0"></div><div class="progress"><i id="xBar"></i></div>
        <p class="card-meta" style="margin-top:8px">Keep this screen open. Up to ${frames.length} photos from the video (the clearest of neighbouring frames; spots where you stood still are skipped).</p><button class="btn" id="xStop" style="margin-top:8px">Cancel</button></div>`;
      const msg = box.querySelector("#xMsg"), bar = box.querySelector("#xBar").style;
      box.querySelector("#xPeek").appendChild(src.video);
      box.querySelector("#xStop").onclick = () => { stop = true; };
      const made = [], profs = [], kept = [];
      let still = 0;
      try {
        const old = (await Store.rawShots(walk.id)).filter((x) => x.kind !== "photo").map((x) => x.id);
        let batch = [], segBuf = [], segNo = -1, lastSig = null;
        // route frames of one stretch are held until it ends; without step data they're re-spaced evenly between the two dots
        // (stops were dropped, so even spacing ≈ where you actually were)
        const flushSeg = async () => {
          if (!segBuf.length) return;
          const sg = segs[segNo];
          if (sg && !sg.useSteps) segBuf.forEach((r, j) => { const f = (j + 1) / (segBuf.length + 1); r.x = Math.round(sg.A.x + (sg.B.x - sg.A.x) * f); r.y = Math.round(sg.A.y + (sg.B.y - sg.A.y) * f); });
          batch.push(...segBuf); segBuf = [];
          await Store.putShotsRaw(walk.id, batch); batch = [];
        };
        for (let k = 0; k < frames.length; k++) {
          if (stop) throw new Error("cancelled");
          const f = frames[k], dot = f.kind === "360", route = f.seg != null;
          if (!route || f.seg !== segNo) { await flushSeg(); segNo = route ? f.seg : -1; }
          const g = await VideoWalk.grab(src, VideoWalk.videoTime(f.t, rec, scale, offset), dot ? 5760 : 2560, dot ? 1024 : 512, true);
          // no step data for this stretch: a frame that looks the same as the last one means you were standing still
          if (route && !(segs[f.seg] && segs[f.seg].useSteps) && VideoWalk.change(lastSig, g.sig) < 4) { still++; continue; }
          lastSig = g.sig;
          const id = Store.uid(); made.push(id); profs.push(g.prof); kept.push(f);
          const rec2 = { id, kind: f.kind, pointId: dot ? f.pointId : undefined, x: f.x, y: f.y, seq: f.seq, src: "video", blob: g.blob, previewBlob: g.previewBlob, w: g.w, h: g.h, takenAt: Math.round(f.t), name: file.name, align: null };
          if (route) segBuf.push(rec2); else batch.push(rec2);
          if (batch.length >= 6) { await Store.putShotsRaw(walk.id, batch); batch = []; }
          bar.width = ((k + 1) / frames.length * 100) + "%"; msg.textContent = `Making photos… ${k + 1} of ${frames.length}`;
        }
        await flushSeg(); if (batch.length) await Store.putShotsRaw(walk.id, batch);
        for (const id of old) await Store._del("shots", id); // replace an earlier import of this walk
        const raw = await Store._get("walks", walk.id);
        const fc = VideoWalk.facing(kept, profs, bearing); // does the picture turn with you, or stay direction-locked?
        const placed = { scaled: segs.filter((x) => x.how === "scaled").length, path: segs.filter((x) => x.how === "path").length, steps: segs.filter((x) => x.how === "steps").length, time: segs.filter((x) => x.how === "time").length };
        await Store.saveWalk({ ...raw, video: { name: file.name, size: file.size, dur: src.dur, scale, offset, nudged: (sy && sy.nudged) || undefined, auto: sy && sy.auto, every, facing: fc.facing, turns: fc.turns, c: fc.c, still, placed, stride: mot.stride }, heading: { mode: "travel", offset: 0 }, changedAt: Date.now() });
        const fits = segs.map((x) => x.strideFit).filter(Boolean); // learn this person's stride from how far the stop spot really was
        if (fits.length && !raw.video) Store.setStride(Store.stride() * 0.7 + (fits.reduce((a, b) => a + b, 0) / fits.length) * 0.3);
        src.close(); if (lock) lock.release().catch(() => {});
        const nRoute = kept.length - taps.length;
        toast(isPath ? `${kept.length} photos placed along your path${still ? ` (${still} skipped — standing still)` : ""}` : `${kept.length} photos placed: ${taps.length} at capture points${nRoute > 0 ? `, ${nRoute} along the route` : ""}${still ? ` (${still} skipped — standing still)` : ""}`, 5000);
        go(`${ctx.base}?w=${walk.id}&backup=1`, true);
      } catch (err) {
        for (const id of made) await Store._del("shots", id).catch(() => {});
        if (lock) lock.release().catch(() => {});
        if (err.message === "cancelled") { lineUp(src, file); return toast("Cancelled — nothing was changed"); }
        src.close();
        box.innerHTML = `<div class="notice"><b>Stopped:</b> ${esc(err.message || err)} Nothing was changed.</div><a class="btn" style="margin-top:10px" href="${ctx.base}/import/${walk.id}">Try again</a>`;
      }
    }
  }

  // ---------- IMPORT + REVIEW ----------
  async function importPage(pid, sid, wid) {
    const ctx = await sheetCtx(pid, sid);
    if (!ctx) return notFound();
    const walk = await Store.walk(wid);
    if (!walk || walk.sample) return notFound();
    if (walk.mode === "video" || walk.mode === "path") return videoImportPage(ctx, walk);
    const pts = ctx.sheet.points, ptById = new Map(pts.map((p) => [p.id, p]));
    shell(`<h1 class="page-title">Import photos</h1>
      <p class="page-sub">${esc(ctx.sheet.number)} · ${esc(ctx.sheet.name)} · walk of ${fmtDate(walk.date)} · ${Match.effectiveTaps(walk.taps).length} capture points logged</p>
      <div id="imp"></div>`, { back: `${ctx.base}?w=${walk.id}` });
    const box = document.getElementById("imp");
    const buf = memory.importBuf && memory.importBuf.walkId === wid ? memory.importBuf : null;
    if (buf) return review(buf);
    box.innerHTML = `<div class="card" style="padding:16px">
        <ol class="steps-list"><li><b>Insta360 app:</b> open Album, select this walk's 360 photos.</li><li>Tap <b>Export</b> (360° photo) so they save to your iPhone's Photos.</li><li>Tap <b>Choose photos</b> below and select them all.</li></ol>
        <label class="btn primary big-btn" style="cursor:pointer">${I.camera} Choose photos<input type="file" id="pick" accept="image/jpeg,image/*" multiple hidden></label>
        <p class="card-meta" style="margin-top:10px">Photos are matched to your taps by capture time. They stay on this device.</p></div>`;
    document.getElementById("pick").onchange = async (e) => {
      const files = [...e.target.files]; e.target.value = "";
      if (files.length) review(await processFiles(files, null));
    };
    async function processFiles(files, prev) {
      box.innerHTML = `<div class="card" style="padding:16px"><b id="pMsg">Reading photo times…</b><div class="progress"><i id="pBar"></i></div><p class="card-meta" id="pSub" style="margin-top:8px"></p></div>`;
      const msg = document.getElementById("pMsg"), bar = document.getElementById("pBar").style, sub = document.getElementById("pSub");
      const infos = [], rejected = prev ? [...prev.rejected] : [];
      for (let i = 0; i < files.length; i++) {
        try { const inf = await ImageIO.inspectPhoto(files[i]); (inf.is360 ? infos : rejected).push(inf); }
        catch (err) { rejected.push({ name: files[i].name, error: true }); }
        bar.width = ((i + 1) / files.length * 20) + "%";
      }
      const photos = prev ? [...prev.photos] : [];
      const seen = new Set(photos.map((p) => p.name + "|" + p.takenAt));
      let n = photos.length;
      for (let i = 0; i < infos.length; i++) {
        if (seen.has(infos[i].name + "|" + infos[i].takenAt)) continue; // same photo picked twice
        msg.textContent = `Preparing photo ${i + 1} of ${infos.length}…`;
        sub.textContent = `${infos[i].name} · ${infos[i].width}×${infos[i].height}`;
        try {
          const out = await ImageIO.processPhoto(infos[i]);
          photos.push({ key: "k" + (n++), name: infos[i].name, takenAt: infos[i].takenAt, width: infos[i].width, ...out, thumb: URL.createObjectURL(out.previewBlob), original: Store.keepOriginals() ? infos[i].file : null });
        } catch (err) { rejected.push({ name: infos[i].name, error: true, msg: err.message }); }
        bar.width = (20 + (i + 1) / infos.length * 80) + "%";
      }
      memory.importBuf = { walkId: wid, photos, rejected, opts: prev ? prev.opts : {} };
      return memory.importBuf;
    }
    function review(B) {
      const photoBy = new Map(B.photos.map((p) => [p.key, p]));
      let res = Match.match(pts, walk.taps, B.photos.map((p) => ({ key: p.key, takenAt: p.takenAt, name: p.name })), B.opts);
      if (!B.assign) {
        B.assign = new Map(res.assignments.map((a) => [a.pointId, a.photo]));
        B.meta = new Map(res.assignments.map((a) => [a.pointId, a]));
        B.res = res;
      } else res = B.res;
      let selected = null;
      const effT = new Map(Match.effectiveTaps(walk.taps).map((t) => [t.pointId, t.t]));
      function draw() {
        const assigned = new Set(B.assign.values());
        const extras = B.photos.filter((p) => !assigned.has(p.key));
        const notTapped = pts.filter((p) => !effT.has(p.id));
        const noPhoto = pts.filter((p) => effT.has(p.id) && !B.assign.has(p.id));
        const low = [...B.assign.keys()].filter((k) => B.meta.get(k) && B.meta.get(k).photo === B.assign.get(k) && B.meta.get(k).flags.includes("time-gap")).length;
        const off = res.offsetSec;
        const offTxt = off == null ? "—" : `${Math.abs(off) >= 3600 ? (off / 3600).toFixed(1) + " h" : Math.abs(off) + " s"} ${off >= 0 ? "ahead of" : "behind"} phone`;
        box.innerHTML = `
          ${B.rejected.length ? `<div class="notice" style="margin-bottom:12px"><b>${B.rejected.length} file${B.rejected.length > 1 ? "s" : ""} skipped:</b> ${B.rejected.map((r) => `${esc(r.name)}${r.error ? " (couldn't read it)" : ` isn't a 360° photo (${r.width}×${r.height}, needs 2:1)`}`).join("; ")}</div>` : ""}
          <div class="review-sum">
            <span class="stat ok"><b>${B.assign.size}</b> placed</span>
            ${notTapped.length ? `<span class="stat warn"><b>${notTapped.length}</b> skipped capture point${notTapped.length > 1 ? "s" : ""}</span>` : ""}
            ${noPhoto.length ? `<span class="stat warn"><b>${noPhoto.length}</b> logged, no photo</span>` : ""}
            ${extras.length ? `<span class="stat warn"><b>${extras.length}</b> extra photo${extras.length > 1 ? "s" : ""}</span>` : ""}
            ${low ? `<span class="stat warn"><b>${low}</b> check time</span>` : ""}
          </div>
          <div class="card offset-card">
            ${res.mode === "order" ? `<div class="notice" style="margin-bottom:10px">${esc(res.reason || "Matched in order.")} Check each row.</div>` : ""}
            <div class="off-row"><div><div class="lbl">Camera clock</div><div class="val">${res.mode === "order" ? "Matched by order" : offTxt}</div></div>
              <div class="off-btns">${res.mode === "order" ? "" : `<button class="btn sm" data-o="-10">−10s</button><button class="btn sm" data-o="-1">−1</button><button class="btn sm" data-o="1">+1</button><button class="btn sm" data-o="10">+10s</button>`}
              <button class="btn sm" id="mode">${res.mode === "order" ? "Match by time" : "Match by order"}</button>${B.opts.offsetSec != null || B.opts.mode ? '<button class="btn sm" id="auto">Auto</button>' : ""}</div></div>
          </div>
          <p class="card-meta" style="margin:10px 2px">${selected ? "<b>Now tap the capture point this photo belongs to.</b>" : "Tap a photo, then tap a capture point to move it there."}</p>
          <div class="review-list">${pts.map((p) => {
            const k = B.assign.get(p.id), ph = k && photoBy.get(k), m = B.meta.get(p.id);
            const flags = [];
            if (!effT.has(p.id)) flags.push('<span class="flag">Skipped</span>');
            else if (!ph) flags.push('<span class="flag">No photo</span>');
            if (ph && m && m.photo === k && m.flags.includes("time-gap")) flags.push('<span class="flag">Check time</span>');
            if (ph && m && m.photo === k && m.flags.includes("order-check")) flags.push('<span class="flag soft">By order</span>');
            const dt = ph && ph.takenAt != null && effT.has(p.id) && res.offsetSec != null ? Math.round((ph.takenAt / 1000 - res.offsetSec) - effT.get(p.id) / 1000) : null;
            return `<div class="rv-row${selected ? " target" : ""}" data-p="${p.id}"><span class="rv-label">${esc(p.label)}</span>
              ${ph ? `<button class="rv-thumb${selected === k ? " sel" : ""}" data-k="${k}" style="background-image:url('${ph.thumb}')" aria-label="Photo ${esc(ph.name)}"></button>` : `<span class="rv-thumb none">—</span>`}
              <span class="rv-meta">${effT.has(p.id) ? `Tapped ${fmtTime(effT.get(p.id))}` : "Not logged"}${dt != null ? ` · photo ${dt >= 0 ? "+" : ""}${dt}s` : ""}<br>${flags.join(" ")}</span>
              ${ph ? `<button class="icon-btn sm" data-rm="${p.id}" aria-label="Remove photo from ${esc(p.label)}">${I.close}</button>` : ""}</div>`;
          }).join("")}</div>
          ${extras.length ? `<div class="section-title">Not placed (${extras.length})</div><div class="extras">${extras.map((p) => `<button class="rv-thumb lg${selected === p.key ? " sel" : ""}" data-k="${p.key}" style="background-image:url('${p.thumb}')"><span>${p.takenAt ? fmtTime(p.takenAt) : esc(p.name)}</span></button>`).join("")}</div><p class="card-meta">Extra photos aren't saved unless you move them onto a capture point.</p>` : ""}
          <div class="save-bar"><button class="btn primary big-btn" id="save" ${B.assign.size ? "" : "disabled"}>${I.check} Save ${B.assign.size} photo${B.assign.size === 1 ? "" : "s"} to the plan</button>
            <label class="btn" style="cursor:pointer">${I.plus} Add more photos<input type="file" id="more" accept="image/jpeg,image/*" multiple hidden></label></div>`;
        box.querySelectorAll("[data-o]").forEach((b) => b.onclick = () => { B.opts = { offsetSec: (res.offsetSec || 0) + +b.dataset.o }; B.assign = null; review(B); });
        const mb = document.getElementById("mode"); if (mb) mb.onclick = () => { B.opts = res.mode === "order" ? { mode: "time" } : { mode: "order" }; B.assign = null; review(B); };
        const ab = document.getElementById("auto"); if (ab) ab.onclick = () => { B.opts = {}; B.assign = null; review(B); };
        box.querySelectorAll("[data-k]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); selected = selected === b.dataset.k ? null : b.dataset.k; draw(); });
        box.querySelectorAll("[data-rm]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); B.assign.delete(b.dataset.rm); draw(); });
        box.querySelectorAll(".rv-row").forEach((r) => r.onclick = () => {
          if (!selected) return;
          const pidTo = r.dataset.p;
          const from = [...B.assign.entries()].find(([, k]) => k === selected);
          const displaced = B.assign.get(pidTo);
          if (from) { if (displaced) B.assign.set(from[0], displaced); else B.assign.delete(from[0]); }
          B.assign.set(pidTo, selected);
          selected = null; draw();
        });
        document.getElementById("save").onclick = async () => {
          const btn = document.getElementById("save"); btn.disabled = true; btn.textContent = "Saving…";
          const shots = [...B.assign.entries()].map(([pointId, k]) => { const p = photoBy.get(k); return { id: Store.uid(), walkId: wid, pointId, blob: p.blob, previewBlob: p.previewBlob, takenAt: p.takenAt, name: p.name, align: null,
            ...(p.original ? { originalBlob: p.original, originalName: p.name, originalType: p.original.type || "image/jpeg", originalSize: p.original.size } : {}) }; });
          let res;
          try { res = await Store.replaceShots(wid, shots); } catch (err) { btn.disabled = false; btn.textContent = "Save"; return toast("Couldn't save — phone storage may be full. " + (err.message || ""), 6000); }
          memory.importBuf = null;
          if (res && res.droppedOriginals) toast("Phone storage is full: photos placed, but the full-size originals weren't kept. Save the originals from the Insta360 app straight to the job's OneDrive folder.", 8000);
          else toast(`${shots.length} photo${shots.length === 1 ? "" : "s"} placed on ${ctx.sheet.number}`);
          go(`${ctx.base}?w=${wid}&backup=1`, true);
        };
        document.getElementById("more").onchange = async (e) => { const files = [...e.target.files]; e.target.value = ""; if (files.length) review(await processFiles(files, B)); };
      }
      draw();
    }
  }

  // ---------- JOB FOLDER (where a project's walks land) ----------
  function jobFolderCard(p) {
    const jf = p.oneDrive && p.oneDrive.jobFolder;
    if (!MS.available()) return jf ? `<div class="section-title">Job folder</div><div class="card jf-card"><b>${esc(jf.name)}</b><small>${esc(jf.path || "")}</small><p class="card-meta">Walks save to its “SiteWalk 360” folder (set in the installed app).</p></div>` : "";
    if (!MS.configured()) return `<div class="section-title">Job folder</div><div class="card jf-card"><p class="card-meta">Microsoft sign-in isn't set up yet (Settings → Microsoft OneDrive), so walks can't go to the job file automatically.</p></div>`;
    if (!jf && p.skipFolder) return `<div class="section-title">Job folder</div><div class="card jf-card"><b>${I.folder} Testing without OneDrive</b><p class="card-meta">Walks stay on this phone. Save them with <b>Save to Files</b>. When Microsoft sign-in works, pick the job folder to switch to OneDrive.</p><button class="btn primary" id="jfPick">${I.folder} Pick the job folder</button></div>`;
    if (!jf) return `<div class="section-title">Job folder</div><div class="card jf-card missing"><b>${I.folder} Job folder required</b><p>Pick this job's folder in OneDrive/Teams. Walks can't be started or saved until it's set.</p><button class="btn primary" id="jfPick">${I.folder} Pick the job folder</button></div>`;
    return `<div class="section-title">Job folder</div><div class="card jf-card ok"><div class="jf-row">${I.folder}<div class="grow"><b>${esc(jf.name)}</b><small>${esc(jf.path || "")}</small></div><span class="jf-badge ${p.oneDrive.checked ? "good" : "warn"}">${p.oneDrive.checked ? "✓ Matches job" : "⚠ Confirmed by hand"}</span></div>
      <p class="card-meta">Walks save to <b>${esc(jf.name)} › SiteWalk 360</b>.</p>
      ${p.shared ? `<p class="card-meta jf-shared">${p.shared.dirty ? `<span style="color:var(--warn,#b26b00)">⚠ Your latest changes aren't shared yet — they'll go up when you have signal.</span> <button class="linkish" id="jfRetryShare">Retry now</button>` : `☁ Team setup — drawings and capture points are shared through this folder.`}<br>Set up by ${esc(p.shared.createdBy || "—")}${p.shared.createdAt ? ` on ${fmtDate(localDate(p.shared.createdAt), true)}` : ""}${p.shared.updatedBy ? ` · last change by ${esc(p.shared.updatedBy)}${p.shared.updatedAt ? ` (${fmtDate(localDate(p.shared.updatedAt), true)})` : ""}` : ""}</p>` : ""}
      <div class="btn-row">${MS.safeUrl(jf.webUrl) ? `<a class="btn sm" href="${esc(MS.safeUrl(jf.webUrl))}" target="_blank" rel="noopener">Open in OneDrive</a>` : ""}<button class="btn sm" id="jfPick">Change job folder</button></div></div>`;
  }
  /** Check the job folder for teammates' changes in the background; re-render if we're still on the same screen. */
  function pullThenRefresh(p, hash) {
    if (!Shared.on(p) || !p.shared) return;
    Shared.pull(p.id).then((changed) => {
      if (Shared.lastError) { toast(Shared.lastError, 5000); Shared.lastError = ""; }
      if (changed && (location.hash || "").split("?")[0] === hash && !document.querySelector(".scrim")) { toast("Updated from the team setup"); route(); }
    }).catch(() => {});
  }
  /** Sniff test: does this folder look like this job? Job # in the name/path, or most of the job name's words. */
  function sniffTest(p, f) {
    const text = `${f.path || ""} ${f.name || ""}`;
    const low = text.toLowerCase();
    const runs = (text.replace(/(\d)[-._ ](?=\d)/g, "$1").match(/\d{3,}/g) || []);
    const jd = String(p.job || "").replace(/\D/g, "");
    const jobOk = jd.length >= 3 && runs.some((r) => r.includes(jd) || (r.length >= 4 && jd.includes(r) && r.length >= jd.length - 2));
    const STOP = new Set(["the", "and", "for", "job", "project", "building", "bldg", "phase", "inc", "llc", "new", "of", "at", "addition", "renovation", "reno"]);
    const words = String(p.name || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
    const toks = low.split(/[^a-z0-9]+/).filter(Boolean);
    const found = words.filter((w) => low.includes(w) || toks.some((t) => t.length >= 4 && (t.startsWith(w.slice(0, 5)) || w.startsWith(t.slice(0, 5)))));
    const nameOk = words.length > 0 && found.length / words.length >= 0.5;
    const reasons = [];
    if (p.job) reasons.push(jobOk ? `✓ Job # ${p.job} is in the folder name` : `✗ Job # ${p.job} isn't in the folder name or its path`);
    if (words.length) reasons.push(`${nameOk ? "✓" : "✗"} ${found.length} of ${words.length} word${words.length > 1 ? "s" : ""} from “${p.name}” found`);
    return { ok: jobOk || nameOk, jobOk, nameOk, reasons };
  }
  async function jobFolderDialog(p, opts) {
    opts = opts || {};
    if (!MS.available() || !MS.configured()) return toast("Set up Microsoft sign-in first (Settings → Microsoft OneDrive).", 4500);
    const label = p.name || p.short || p.job;
    const m = sheetModal(`<h2>${opts.join ? "Find the job folder" : "Pick the job folder"}</h2>
      <p class="card-meta" style="margin:-6px 0 10px">${opts.join ? `Tap the job's folder in OneDrive/Teams. Its “SiteWalk 360” folder holds the job's drawings, capture points and walks.`
        : `Every walk for <b>${esc(label)}</b>${p.job && p.name ? ` (Job # ${esc(p.job)})` : ""} will save into this job's folder, in a “SiteWalk 360” folder the app creates. If a teammate already set the job up there, you'll join their setup.`}</p>
      <div id="jfBody"><p class="card-meta">Checking your Microsoft sign-in…</p></div>
      <details class="jf-paste"><summary>Can't find it? Paste the folder's link</summary>
        <p class="card-meta">In OneDrive or Teams, open the job folder → ⋯ → <b>Copy link</b>, then paste it here.</p>
        <label class="field"><span>Folder link</span><input type="text" id="jfLink" placeholder="https://…sharepoint.com/…" autocomplete="off"></label>
        <button class="btn" id="jfLinkGo">Use this link</button></details>
      ${!p.unsaved && !p.oneDrive ? `<button class="btn" style="width:100%;margin-top:10px" id="jfSkip">Skip for now — test without OneDrive</button>` : ""}
      <button class="btn" style="width:100%;margin-top:10px" data-close>${opts.required ? "Do this later (walks stay blocked)" : "Cancel"}</button>`, "Job folder");
    const sk = m.querySelector("#jfSkip");
    if (sk) sk.onclick = async () => {
      await Store.saveProject({ ...(await Store.project(p.id)), skipFolder: true });
      m.remove();
      toast("OK — walks stay on this phone. Save them with Save to Files.", 4000);
      setTimeout(() => (opts.onSkip || opts.onDone || route)(), 50);
    };
    const finish = (pid, html) => {
      body.innerHTML = html + `<button class="btn primary big-btn" data-close>Done</button>`;
      const pz = m.querySelector(".jf-paste"); if (pz) pz.remove();
      const cx = m.querySelector(".sheet > .btn[data-close]"); if (cx) cx.remove();
      body.querySelector("[data-close]").addEventListener("click", () => setTimeout(() => {
        if (pid !== p.id || p.unsaved) { go(`#/p/${pid}`); route(); } else if (opts.onDone) opts.onDone();
      }, 50));
    };
    const showJoin = async (f, dest, remote, checked) => {
      const rd = remote.data, live = rd.sheets.filter((x) => !x.deleted);
      const pz0 = m.querySelector(".jf-paste"); if (pz0) pz0.hidden = true;
      const nPts = live.reduce((a, x) => a + (x.points || []).length, 0);
      let mine = null;
      if (!p.unsaved) {
        const sh = await Store.sheets(p.id); let walks = 0, unsaved = 0;
        for (const x of sh) for (const w of await Store.walks(x.id)) { walks++; if (w.status === "active" || Store.backedUp(w, 1) === false) unsaved++; }
        mine = { sheets: sh.length, walks, unsaved };
      }
      const when = rd.createdAt ? fmtDate(localDate(rd.createdAt)) : "";
      body.innerHTML = `<div class="jf-check good"><b>✓ This job is already set up</b>
          <p style="margin:6px 0 0"><b>${esc(rd.project.name)}</b>${rd.project.job ? ` · Job # ${esc(rd.project.job)}` : ""}<br>
          <span class="card-meta">Set up by ${esc(rd.createdBy || "a teammate")}${when ? ` on ${when}` : ""} · ${live.length} drawing${live.length === 1 ? "" : "s"} · ${nPts} capture point${nPts === 1 ? "" : "s"}${rd.updatedBy && rd.updatedBy !== rd.createdBy ? ` · last change by ${esc(rd.updatedBy)}` : ""}</span></p></div>
        ${mine && mine.unsaved ? `<div class="notice" style="margin:8px 0"><b>Save first.</b> You have ${mine.unsaved} walk${mine.unsaved > 1 ? "s" : ""} on this phone in “${esc(p.name)}” that ${mine.unsaved > 1 ? "aren't" : "isn't"} saved to OneDrive yet. Joining would replace them, so save ${mine.unsaved > 1 ? "them" : "it"} first (Save to Files works), then come back.</div>`
          : mine && mine.sheets ? `<div class="notice" style="margin:8px 0">Joining replaces the ${mine.sheets} drawing${mine.sheets > 1 ? "s" : ""} you added on this phone with the team's${mine.walks ? `, and removes your ${mine.walks} saved walk${mine.walks > 1 ? "s" : ""} from this phone` : ""}. Everyone uses the same capture points that way.</div>` : ""}
        <p class="card-meta">Join it to get the same drawings and capture points — so your walks line up with everyone else's.</p>
        <div class="btn-row" style="flex-direction:column">${mine && mine.unsaved ? "" : `<button class="btn primary big-btn" id="jfJoin">Join this job</button>`}<button class="btn" id="jfBack">Pick a different folder</button></div>`;
      body.querySelector("#jfBack").onclick = () => search();
      const j = body.querySelector("#jfJoin");
      if (j) j.onclick = async () => {
        body.innerHTML = `<p class="card-meta">Getting the drawings and capture points…</p><div class="progress"><i style="width:40%"></i></div>`;
        try {
          const pid = await Shared.join(remote, dest, checked, p.unsaved ? null : p.id);
          finish(pid, `<div class="jf-check good"><b>✓ Joined ${esc(rd.project.name)}</b><p>You have the team's ${live.length} drawing${live.length === 1 ? "" : "s"} and ${nPts} capture points. Walks save to <b>${esc(f.name)} › SiteWalk 360</b>.</p></div>`);
        } catch (e) { if (!/Signing in/.test(e.message || "")) body.innerHTML = `<p style="color:var(--danger)"><b>Couldn't join:</b> ${esc(e.message || e)}</p><button class="btn" id="jfRetry">Try again</button>`; const r = body.querySelector("#jfRetry"); if (r) r.onclick = () => showJoin(f, dest, remote, checked); }
      };
    };
    const body = m.querySelector("#jfBody");
    const resume = { action: "jobfolder", pid: p.id };
    const pick = async (f) => {
      const chk = sniffTest(p, f);
      const show = (warn) => {
        body.innerHTML = `<div class="jf-check ${warn ? "warn" : "good"}"><b>${warn ? `⚠ This folder doesn't look like ${esc(p.short || p.name)}${p.job ? ` (${esc(p.job)})` : ""}` : "✓ Looks right"}</b>
          <div class="jf-row">${I.folder}<div class="grow"><b>${esc(f.name)}</b><small>${esc(f.path || "")}</small></div></div>
          <ul>${chk.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></div>
          <div class="btn-row" style="flex-direction:column">${warn ? `<button class="btn danger-fill" id="jfUse">Use it anyway</button><button class="btn primary" id="jfBack">Pick a different folder</button>`
            : `<button class="btn primary big-btn" id="jfUse">Use this folder</button><button class="btn" id="jfBack">Pick a different folder</button>`}</div>`;
        body.querySelector("#jfBack").onclick = () => search();
        body.querySelector("#jfUse").onclick = async () => {
          body.innerHTML = `<p class="card-meta">Checking ${esc(f.name)} for a SiteWalk setup…</p>`;
          try {
            const dest = await MS.setupJobFolder(f);
            const remote = await Shared.readSetup(dest);
            const rd = remote && remote.data;
            if (rd && rd.project && rd.project.id !== p.id) return showJoin(f, dest, remote, chk.ok);
            let pid = p.id;
            if (p.unsaved) { // nobody has set this job up: start the project from the folder's name
              const name = f.name.replace(/^\s*\d[\d\s._-]*[-–—:_]\s*/, "").trim() || f.name;
              const job = p.job || ((/(\d{4,})/.exec(f.name) || [])[1] || "");
              pid = (await Store.saveProject({ id: Store.uid(), created: Date.now(), editedAt: Date.now(), name, short: name, address: "", job, gc: "" })).id;
            }
            await Store.saveProject({ ...(await Store.project(pid)), oneDrive: { ...dest, checked: chk.ok, checkedAt: Date.now() } });
            let shared = true;
            try { await Shared.publish(pid); } catch (e) { shared = false; Shared.schedule(pid, 15000); }
            finish(pid, `<div class="jf-check good"><b>✓ Job folder set</b><p>Walks for ${esc((await Store.project(pid)).short)} will save to:<br><b>${esc(f.name)} › SiteWalk 360</b></p></div>
              ${rd ? "" : `<div class="notice blue" style="margin-bottom:10px"><b>You're the first one on this job.</b> The drawings and capture points you add are shared through this folder — anyone who picks it gets the same ones.${shared ? "" : " (Not shared yet — no signal. The app will retry.)"}</div>`}`);
          } catch (e) { if (!/Signing in/.test(e.message || "")) body.innerHTML = `<p style="color:var(--danger)"><b>Couldn't set up the folder:</b> ${esc(e.message || e)}</p><button class="btn" id="jfRetry">Try again</button>`; const r = body.querySelector("#jfRetry"); if (r) r.onclick = () => show(!chk.ok); }
        };
      };
      show(!chk.ok);
    };
    const search = async () => {
      const pz1 = m.querySelector(".jf-paste"); if (pz1) pz1.hidden = false;
      body.innerHTML = `<p class="card-meta">Searching OneDrive and Teams for “${esc(p.job || p.name)}”…</p>`;
      try {
        const found = await MS.searchFolders([p.job, p.name]);
        const ranked = found.map((f) => ({ f, c: sniffTest(p, f) })).sort((a, b) => (b.c.jobOk - a.c.jobOk) || (b.c.ok - a.c.ok));
        body.innerHTML = ranked.length ? `<p class="card-meta">Tap the job's folder:</p><div class="jf-list">${ranked.map(({ f, c }, i) => `<button class="jf-item" data-i="${i}">${I.folder}<div class="grow"><b>${esc(f.name)}</b><small>${esc(f.path || "")}</small></div><span class="jf-badge ${c.ok ? "good" : "warn"}">${c.ok ? "✓ Match" : "?"}</span></button>`).join("")}</div>`
          : `<div class="notice">No folders found for “${esc(p.job || p.name)}”. Use <b>Paste the folder's link</b> below.</div>`;
        body.querySelectorAll(".jf-item").forEach((b) => (b.onclick = () => pick(ranked[+b.dataset.i].f)));
        if (!ranked.length) m.querySelector(".jf-paste").open = true;
      } catch (e) { if (!/Signing in/.test(e.message || "")) { body.innerHTML = `<div class="notice">Search didn't work (${esc(e.message || e)}). Use <b>Paste the folder's link</b> below.</div>`; m.querySelector(".jf-paste").open = true; } }
    };
    m.querySelector("#jfLinkGo").onclick = async () => {
      const link = m.querySelector("#jfLink").value.trim();
      if (!/^https:\/\//.test(link)) return toast("Paste the folder link that starts with https://");
      body.innerHTML = `<p class="card-meta">Checking the link…</p>`;
      try { const f = await MS.resolveLink(link); m.querySelector(".jf-paste").open = false; pick(f); }
      catch (e) { if (!/Signing in/.test(e.message || "")) body.innerHTML = `<p style="color:var(--danger)"><b>Couldn't use that link:</b> ${esc(e.message || e)}</p>`; }
    };
    const u = await MS.user().catch(() => null);
    if (!u) {
      body.innerHTML = `<p>Sign in with your work Microsoft account so the app can find the job folder.</p><button class="btn navy big-btn" id="jfIn">Sign in with Microsoft</button>`;
      body.querySelector("#jfIn").onclick = () => MS.signIn(resume).catch((e) => toast(e.message, 5000));
    } else search();
    return m;
  }
  async function msSection() {
    if (!MS.available()) return `<p>Saving straight to OneDrive works in the installed app (its own web link), not inside this claude.ai preview. Here, use <b>Save to Files</b> and pick OneDrive.</p>`;
    if (!MS.configured()) {
      const c = MS.cfg();
      return `<p>To save walks straight to OneDrive, enter the two IDs from your company's Microsoft app registration (IT or whoever set it up has them — they aren't passwords). One-time setup per phone, or put them in <code>config.js</code> for everyone.</p>
        <label class="field"><span>Application (client) ID</span><input type="text" id="msClient" value="${esc(c.clientId)}" autocomplete="off"></label>
        <label class="field"><span>Directory (tenant) ID</span><input type="text" id="msTenant" value="${esc(c.tenantId)}" autocomplete="off"></label>
        <p><button class="btn navy" id="msSaveCfg">Save</button></p>
        <p class="card-meta">Redirect URI to register: <code>${esc(MS.redirectUri())}</code></p>`;
    }
    const u = await MS.user().catch(() => null);
    return u ? `<p>Signed in to Microsoft as <b>${esc(u.username)}</b>. Walks save straight to OneDrive.</p><p class="btn-row"><button class="btn" id="msTest">Test connection</button><button class="btn" id="msOut">Sign out</button></p><p class="card-meta" id="msTestMsg"></p>`
      : `<p>Sign in once with your work Microsoft account so walks can save straight to OneDrive.</p><p><button class="btn navy" id="msIn">Sign in with Microsoft</button></p>`;
  }
  function msWire() {
    const sv = document.getElementById("msSaveCfg");
    if (sv) sv.onclick = () => { const a = document.getElementById("msClient").value, b = document.getElementById("msTenant").value; if (!a.trim() || !b.trim()) return toast("Enter both IDs"); MS.saveCfg(a, b); toast("Saved — now sign in"); settingsPage(); };
    const si = document.getElementById("msIn"); if (si) si.onclick = () => MS.signIn({ hash: "#/settings" }).catch((e) => toast(e.message, 5000));
    const so = document.getElementById("msOut"); if (so) so.onclick = () => MS.signOut().catch((e) => toast(e.message, 5000));
    const te = document.getElementById("msTest");
    if (te) te.onclick = async () => { const m = document.getElementById("msTestMsg"); m.textContent = "Checking…"; try { const d = await MS.graph("/me/drive?$select=id,driveType,quota"); m.textContent = `✓ Connected to your OneDrive (${d.driveType}${d.quota && d.quota.remaining ? `, ${MB(d.quota.remaining)} free` : ""}).`; } catch (e) { m.textContent = "✗ " + (e.message || e); } };
  }

  async function saveOriginal(shot, label) {
    try {
      const b = await (await fetch(shot.originalUrl)).blob();
      const ext = extOf(shot.originalName, b.type);
      const r = await share(b, `${label}_${localDate(shot.takenAt || Date.now())}_original.${ext}`.replace(/[^A-Za-z0-9_.-]/g, "_"));
      if (r === "downloaded" || r === "saved") toast("Original saved");
    } catch (e) { toast("Couldn't get the original: " + (e.message || e), 4500); }
  }

  // ---------- PHONE PHOTO GALLERY (pinch/drag zoom via PlanView) ----------
  function gallery(host, list, idx) {
    host.classList.add("gallery");
    host.innerHTML = `<div class="g-stage"></div><div class="g-bar"><div class="g-count"></div><button class="g-orig" id="gOrig" hidden>${I.dl} Save full-size original</button><div class="g-strip">${list.map((p, k) => `<button class="g-th" data-k="${k}" style="background-image:url('${p.previewUrl}')" aria-label="Photo ${k + 1}"></button>`).join("")}</div></div>`;
    let pv = null;
    const show = (k) => {
      idx = k; if (pv) pv.destroy();
      const ph = list[k];
      pv = new PlanView(host.querySelector(".g-stage"), { width: ph.w || 1600, height: ph.h || 1200, srcs: [ph.previewUrl, ph.url], cluster: false, pad: 0, maxScale: 3, loadingText: "Loading photo…" });
      host.querySelectorAll(".g-th").forEach((b, j) => b.classList.toggle("on", j === k));
      host.querySelector(".g-count").textContent = `Photo ${k + 1} of ${list.length} · ${fmtTime(ph.takenAt)} · pinch to zoom`;
      const gb = host.querySelector(".g-orig"); gb.hidden = !ph.hasOriginal; gb.onclick = () => saveOriginal(ph, "photo");
    };
    host.querySelectorAll(".g-th").forEach((b) => b.onclick = () => show(+b.dataset.k));
    if (list.length < 2) host.querySelector(".g-strip").hidden = true;
    show(idx || 0);
    return { destroy() { if (pv) pv.destroy(); host.innerHTML = ""; } };
  }

  // ---------- 360 VIEWER ----------
  async function viewerPage(pid, sid, wid, pointId) {
    const ctx = await sheetCtx(pid, sid);
    if (!ctx) return notFound();
    const walk = ctx.done.find((w) => w.id === wid);
    const shotsM = walk && ctx.shots.get(walk.id);
    const trail = (walk && ctx.trails.get(walk.id)) || [];
    const isTrail = String(pointId).startsWith("t~");
    const shot = isTrail ? trail.find((t) => "t~" + t.id === pointId) : shotsM && shotsM.get(pointId);
    const here = (!isTrail && walk && ctx.photos.get(walk.id).get(pointId)) || [];
    if (!shot && !here.length) return notFound();
    document.body.classList.add("fullscreen");
    const { sheet, done } = ctx;
    // video walks: every frame (dots + the ones between) in time order, so ‹ › walks the route
    const at = walk.pointsAt ? new Map(walk.pointsAt.map((q) => [q.id, q])) : null;
    const posP = (p) => (at && at.has(p.id) ? { ...p, x: at.get(p.id).x, y: at.get(p.id).y } : p);
    const frames = trail.length ? [...[...shotsM.values()].map((x) => { const p = sheet.points.find((q) => q.id === x.pointId); return p && { key: p.id, t: x.takenAt, ...posP(p), dot: true }; }).filter(Boolean),
      ...trail.map((t) => ({ key: "t~" + t.id, t: t.takenAt, x: t.x, y: t.y, id: "t~" + t.id }))].sort((a, b) => a.t - b.t) : null;
    if (frames) { let last = null; for (const f of frames) { if (f.dot) last = f.label; else f.from = last; } let nxt = null; for (let k = frames.length - 1; k >= 0; k--) { if (frames[k].dot) nxt = frames[k].label; else frames[k].to = nxt; } }
    const point = isTrail ? (() => { const f = frames.find((x) => x.key === pointId); return { id: pointId, x: f.x, y: f.y, label: f.from && f.to ? `${f.from} → ${f.to}` : "Along the route" }; })() : sheet.points.find((p) => p.id === pointId);
    const seq = frames ? frames.map((f) => ({ id: f.key })) : sheet.points.filter((p) => ctx.has(walk.id, p.id));
    const i = frames ? frames.findIndex((f) => f.key === pointId) : seq.indexOf(point);
    // direction of travel at this frame (camera front faces the way you walk)
    const frameBearing = (k) => { for (let d = 1; d < 6; d++) { const a = frames[k], b = frames[k + d], c = frames[k - d]; if (b && Math.hypot(b.x - a.x, b.y - a.y) > 2) return bearing(a, b); if (c && Math.hypot(a.x - c.x, a.y - c.y) > 2) return bearing(c, a); } return 0; };
    // video walks: "follow" = the picture's front turns with you (front = way you walk); otherwise the picture is
    // direction-locked: its front keeps facing the direction you started walking (c). Align → Whole walk corrects either.
    const vFollow = !!(walk.video && walk.video.facing === "follow");
    const vC = walk.video && walk.video.c != null ? walk.video.c : frames ? frameBearing(0) : 0;
    const vBase = (k) => (vFollow ? frameBearing(k) : vC);
    let off = !shot ? 0 : shot.align != null ? shot.align : frames ? norm(vBase(i) + ((walk.heading && walk.heading.offset) || 0)) : headingOffset(sheet, walk, pointId, shot);
    const startHeading = memory.savedHeading != null ? memory.savedHeading.heading : (memory.lastView[ctx.base] && memory.lastView[ctx.base].pointId === pointId ? memory.lastView[ctx.base].heading : frames ? frameBearing(i) : travelBearing(sheet, pointId));
    const startHfov = memory.savedHeading != null ? memory.savedHeading.hfov : undefined; // undefined = a natural view for this screen (see panoFov)
    memory.savedHeading = null;
    const canGyro = !!shot && !EMBEDDED && "DeviceOrientationEvent" in window && matchMedia("(pointer: coarse)").matches;
    $app.innerHTML = `<div class="viewer">${shot && shot.url ? `<button class="glass-btn v-mark" id="markBtn" aria-label="Mark up: draw on what you're looking at"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19z"/><path d="M14 7l3 3"/></svg></button>` : ""}${shot ? `<button class="glass-btn v-bright" id="brightBtn" aria-pressed="false" aria-label="Brighten dark photo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6"/></svg></button>` : ""}
      <div class="pano-host" id="panoHost" style="position:absolute;inset:0"></div>
      <div class="v-top">
        <div class="v-row">
          <a class="glass-btn" href="${ctx.base}?w=${walk.id}" aria-label="Close 360 view">${I.close}</a>
          <div class="v-title"><div class="t1">${esc(point.label)}${sheet.sample ? '<span class="sample-tag">SAMPLE</span>' : ""}</div>
            <div class="t2">${esc(sheet.number)} · ${walkLabel(walk, done)} · ${fmtTime((shot || here[0]).takenAt)}${shot ? "" : ` · ${here.length} phone photo${here.length > 1 ? "s" : ""}`}</div></div>
          ${canGyro ? `<button class="glass-btn" id="gyro" aria-pressed="false" aria-label="Look around by moving your phone">${I.gyro}</button>` : ""}
          ${shot && here.length ? `<button class="glass-btn" id="photosBtn" aria-label="Phone photos at this capture point">${I.camera}<span>${here.length}</span></button>` : ""}
          ${!isTrail && done.filter((w2) => ctx.has(w2.id, pointId)).length > 1 ? `<button class="glass-btn" id="tlBtn" aria-label="Timeline: every date at this capture point"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span>${done.filter((w2) => ctx.has(w2.id, pointId)).length}</span></button>` : ""}
          ${isTrail && !sheet.sample && !walk.sample ? `<button class="glass-btn" id="fixBtn" aria-label="Wrong spot? Move or hide this photo">${I.pin}<span>Fix</span></button>` : ""}
          ${shot && (!isTrail || walk.mode === "path") ? `<button class="glass-btn" id="alignBtn" aria-label="Align view direction">${I.align}</button>` : ""}
          ${shot && shot.url ? `<button class="glass-btn" id="shareView" aria-label="Share this view (a photo of what you're looking at)">${I.share}</button>` : ""}
          ${shot && shot.hasOriginal ? `<button class="glass-btn" id="origBtn" aria-label="Save the full-size original">${I.dl}</button>` : ""}
        </div>
        ${done.length > 1 ? `<div class="v-dates" role="group" aria-label="Walk">${done.map((w) => `<button class="glass-btn" data-w="${w.id}" aria-pressed="${w.id === walk.id}" ${(ctx.count(w.id) || (ctx.trails.get(w.id) || []).length) ? "" : 'data-none="1"'}>${walkLabel(w, done)}</button>`).join("")}</div>` : ""}
      </div>
      <div class="align-ui" id="alignUi" hidden></div>
      <div class="v-bottom">
        <div class="minimap" id="mm" role="button" aria-label="Mini-map: tap to expand"><span class="mm-n">N</span><span class="mm-expand" id="mmX">${I.expand}</span></div>
        <div class="v-nav">
          <div class="heading-read" id="hdg"${shot ? "" : " hidden"}><svg class="compass" viewBox="0 0 24 24"><g id="hdgNeedle"><path d="M12 2l4 10h-8z" fill="#f26b1d"/><path d="M12 22l-4-10h8z" fill="#fff"/></g></svg><span>Facing N · 0°</span></div>
          <div class="stepper">
            <button class="glass-btn" id="prev" aria-label="${frames ? "Step back" : "Previous capture point"}" ${i === 0 ? "disabled" : ""}>${I.prev}</button>
            <div class="count">${i + 1} / ${seq.length}</div>
            <button class="glass-btn" id="next" aria-label="${frames ? "Step forward" : "Next capture point"}" ${i === seq.length - 1 ? "disabled" : ""}>${I.next}</button>
          </div>
        </div>
      </div></div>`;
    let gal = null;
    const pano = !shot ? (gal = gallery(document.getElementById("panoHost"), here, 0), { yaw: 0, pitch: 0, hfov: 100, viewer: null, destroy() { gal.destroy(); } })
      : createPano(document.getElementById("panoHost"), { src: shot.url, preview: shot.previewUrl, keys: false, yaw: norm(startHeading - off + 180) - 180, hfov: startHfov,
      onLoad: (api, low) => { if (low) { const n = document.createElement("div"); n.className = "offline-note"; n.textContent = "Offline — showing low-res copy"; $app.querySelector(".viewer").appendChild(n); } } });
    const heading = () => norm(pano.yaw + off);
    window.__viewer = { yaw: () => pano.yaw, heading: () => heading() }; // read-only, for tests
    // mini-map
    const mm = document.getElementById("mm");
    const mv = new PlanView(mm, {
      width: sheet.w, height: sheet.h, srcs: [sheet.srcs[0]], interactive: false, cluster: false, pad: 8, coneR: 44, labels: false,
      initial: (v) => v.centerOn(point.x, point.y, Math.max(v.fitScale(), sheet.pxPerMeter ? (mm.clientWidth / 132) * 0.32 * 70 / sheet.pxPerMeter : (mm.clientWidth / 132) * Math.max(0.08, 260 / Math.max(sheet.w, sheet.h) * 4))),
      onPin: (p) => { const key = p.trail ? "t~" + p.id : p.id; if (key !== pointId && (p.trail || ctx.has(walk.id, p.id))) { const k = frames ? frames.findIndex((f) => f.key === key) : -1; memory.savedHeading = { heading: k >= 0 ? frameBearing(k) : heading(), hfov: pano.hfov }; go(`${ctx.base}/v/${walk.id}/${key}`, true); } }
    });
    mv.setTrail(trail.map((t) => ({ id: t.id, x: t.x, y: t.y, on: "t~" + t.id === pointId })));
    mm.insertBefore(mv.el, mm.firstChild);
    mv.setPins(sheet.points.map((p, k) => ({ id: p.id, x: p.x, y: p.y, n: k + 1, label: p.label, door: !!p.door, style: ctx.has(walk.id, p.id) ? undefined : "empty" })));
    mv.setRoute(sheet.points.map((p) => [p.x, p.y]), "#f26b1d");
    const smallS = mv.s;
    let expanded = false;
    const setExpanded = (on) => {
      expanded = on; mm.classList.toggle("expanded", on); mv.setInteractive(on); mv.o.labels = on ? "zoom" : false;
      document.getElementById("mmX").innerHTML = on ? I.shrink : I.expand;
      setTimeout(() => { if (on) mv.fitBounds(...bounds(sheet.points, Math.max(sheet.w, sheet.h) * 0.03), true, 0.5); else mv.centerOn(point.x, point.y, smallS, true); }, 260);
    };
    mm.addEventListener("click", (e) => { if (!expanded) setExpanded(true); else if (e.target.closest("#mmX")) setExpanded(false); });
    const needle = document.getElementById("hdgNeedle"), hdgTxt = document.querySelector("#hdg span"), gyroBtn = document.getElementById("gyro");
    let raf, lastH = null;
    const loop = () => {
      const h = heading(), hf = pano.hfov;
      if (lastH === null || Math.abs(h - lastH) > 0.2 || hf !== mv._hf) {
        lastH = h; mv._hf = hf;
        mv.setSelected({ id: point.id, x: point.x, y: point.y, yaw: shot ? h : null, hfov: Math.min(110, hf), color: "#f26b1d" });
        needle.setAttribute("transform", `rotate(${-h} 12 12)`);
        hdgTxt.textContent = `Facing ${card(h)} · ${Math.round(h)}°`;
        memory.lastView[ctx.base] = { walkId: walk.id, pointId, heading: h, hfov: hf };
      }
      if (gyroBtn && pano.viewer) { const on = pano.viewer.isOrientationActive(); if (String(on) !== gyroBtn.getAttribute("aria-pressed")) gyroBtn.setAttribute("aria-pressed", on); }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    // video walks: each step faces the way you were walking (like walking forward); dot walks keep your view direction
    const step = (d) => { const p = seq[i + d]; if (!p) return; memory.savedHeading = { heading: frames ? frameBearing(i + d) : heading(), hfov: pano.hfov }; go(`${ctx.base}/v/${walk.id}/${p.id}`, true); };
    // Brighten: lifts the shadows of dark (early construction) photos. Automatic for photos that look dark until the
    // person chooses; then their choice sticks for every photo.
    const brBtn = document.getElementById("brightBtn");
    if (brBtn && shot && pano.setBright) {
      const pref = Store.bright(); let on = pref === "on";
      const ui = () => { brBtn.setAttribute("aria-pressed", on); brBtn.classList.toggle("on", on); };
      ui(); if (on) pano.setBright(true);
      if (pref == null && window.panoIsDark) panoIsDark(shot.previewUrl || shot.url).then((dark) => {
        if (!dark || on || !brBtn.isConnected) return;
        on = true; ui(); pano.setBright(true);
        if (!memory.brightTold) { memory.brightTold = true; toast("Dark photo, so it's brightened. Tap ☀ to turn it off.", 3500); }
      });
      brBtn.onclick = () => { on = !on; Store.setBright(on ? "on" : "off"); ui(); pano.setBright(on); };
    }
    const viewInfo = () => ({
      title: `${sheet.number}${sheet.name ? " · " + sheet.name : ""}`,
      sub: `${ctx.project.name}${ctx.project.job ? " · Job " + ctx.project.job : ""}`,
      when: `${fmtDate(walk.date)} · ${fmtTime(shot.takenAt, false)} · Facing ${card(heading())}` });
    const viewName = (tag = "") => { // no capture point label: it means nothing to whoever gets the picture
      const safe = (t) => String(t || "").replace(/[^A-Za-z0-9-]+/g, "_").replace(/^_|_$/g, "");
      const tk = new Date(shot.takenAt || Date.now()), hm = String(tk.getHours()).padStart(2, "0") + String(tk.getMinutes()).padStart(2, "0");
      return `${safe(ctx.project.job || ctx.project.short || "job")}_${safe(sheet.number)}_${walk.date}_${hm}${tag}.jpg`;
    };
    // Share this view: a still of exactly what's on screen (redrawn from the 360, so no buttons in it) with a PCM strip
    const svBtn = document.getElementById("shareView");
    if (svBtn) svBtn.onclick = async () => {
      svBtn.disabled = true; toast("Making the picture…");
      try {
        // the picture is landscape: use the screen's long-side view (a phone held upright sees ~90° top to bottom)
        const ph = document.getElementById("panoHost"), pw = ph.clientWidth || 1, phh = ph.clientHeight || 1;
        const longFov = pw >= phh ? pano.hfov : 2 * Math.atan(Math.tan(pano.hfov * Math.PI / 360) * phh / pw) * 180 / Math.PI;
        const blob = await viewImage(pano.src || shot.url, pano.yaw, pano.pitch, Math.max(55, Math.min(95, longFov)), viewInfo());
        await share(blob, viewName());
      } catch (e) { toast("Couldn't make the picture: " + (e.message || e), 5000); }
      svBtn.disabled = false;
    };
    // Mark up: hold the view still and draw on it — circle the pump while you talk it through on a Teams screen share.
    // The 360 stays put underneath (the drawing layer takes every touch), the buttons and bars get out of the way, and
    // Share saves the marked-up picture. Nothing is stored with the walk: Done clears it.
    const mkBtn = document.getElementById("markBtn");
    if (mkBtn) mkBtn.onclick = () => {
      const vr = pano.viewer; if (vr && vr.isOrientationActive && vr.isOrientationActive()) vr.stopOrientation();
      const viewerEl = $app.querySelector(".viewer"), view = { yaw: pano.yaw, pitch: pano.pitch, hfov: pano.hfov, src: pano.src || shot.url };
      const COLORS = [["#ff3b30", "Red"], ["#ffcc00", "Yellow"], ["#ffffff", "White"]];
      const ov = document.createElement("div"); ov.className = "markup";
      ov.innerHTML = `<canvas aria-label="Drawing layer"></canvas><div class="mk-hint">Draw on the photo</div>
        <div class="mk-bar" role="toolbar" aria-label="Mark up">
          ${COLORS.map(([c, n], k) => `<button class="mk-color" data-c="${c}" aria-label="${n} pen" aria-pressed="${k === 0}" style="--c:${c}"></button>`).join("")}
          <span class="mk-sep"></span>
          <button class="glass-btn" id="mkUndo" aria-label="Undo" disabled><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/></svg></button>
          <button class="glass-btn" id="mkClear" disabled>Clear</button>
          <button class="glass-btn" id="mkShare" aria-label="Share the marked-up picture">${I.share}</button>
          <button class="glass-btn mk-done" id="mkDone">Done</button>
        </div>`;
      viewerEl.appendChild(ov); viewerEl.classList.add("marking");
      const cv = ov.querySelector("canvas"), g = cv.getContext("2d"), strokes = []; let color = COLORS[0][0], cur = null;
      const size = () => { const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); paint(); };
      const lineW = () => { const r = cv.getBoundingClientRect(); return Math.max(4, Math.min(r.width, r.height) / 95) / r.width; }; // as a share of the width
      function drawAll(ctx2, W, H) {
        ctx2.lineCap = "round"; ctx2.lineJoin = "round";
        for (const st of strokes) {
          const pts = st.pts.map(([x, y]) => [x * W, y * H]), lw = st.w * W;
          ctx2.save(); ctx2.shadowColor = "rgba(0,0,0,.55)"; ctx2.shadowBlur = lw * 0.9; ctx2.strokeStyle = ctx2.fillStyle = st.c; ctx2.lineWidth = lw;
          if (pts.length === 1) { ctx2.beginPath(); ctx2.arc(pts[0][0], pts[0][1], lw / 2, 0, Math.PI * 2); ctx2.fill(); ctx2.restore(); continue; }
          ctx2.beginPath(); ctx2.moveTo(pts[0][0], pts[0][1]);
          for (let k = 1; k < pts.length - 1; k++) ctx2.quadraticCurveTo(pts[k][0], pts[k][1], (pts[k][0] + pts[k + 1][0]) / 2, (pts[k][1] + pts[k + 1][1]) / 2);
          ctx2.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]); ctx2.stroke(); ctx2.restore();
        }
      }
      function paint() { g.clearRect(0, 0, cv.width, cv.height); drawAll(g, cv.width, cv.height); ov.querySelector("#mkUndo").disabled = ov.querySelector("#mkClear").disabled = !strokes.length; }
      const at = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
      cv.addEventListener("pointerdown", (e) => {
        e.preventDefault(); cv.setPointerCapture(e.pointerId); ov.querySelector(".mk-hint")?.remove();
        cur = { c: color, w: lineW(), pts: [at(e)] }; strokes.push(cur); paint();
      });
      cv.addEventListener("pointermove", (e) => {
        if (!cur) return; for (const ce of (e.getCoalescedEvents ? e.getCoalescedEvents() : [e])) cur.pts.push(at(ce)); paint();
      });
      const up = () => { cur = null; }; cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
      ov.querySelectorAll(".mk-color").forEach((b) => b.onclick = () => { color = b.dataset.c; ov.querySelectorAll(".mk-color").forEach((x) => x.setAttribute("aria-pressed", x === b)); });
      const undo = () => { strokes.pop(); paint(); };
      ov.querySelector("#mkUndo").onclick = undo;
      ov.querySelector("#mkClear").onclick = () => { strokes.length = 0; paint(); };
      const close = () => { window.removeEventListener("keydown", keys); window.removeEventListener("resize", size); ov.remove(); viewerEl.classList.remove("marking"); };
      ov.querySelector("#mkDone").onclick = close;
      const keys = (e) => {
        if (e.key === "Escape") { e.preventDefault(); close(); }
        else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
      };
      window.addEventListener("keydown", keys); window.addEventListener("resize", size);
      ov.querySelector("#mkShare").onclick = async () => {
        const b = ov.querySelector("#mkShare"); b.disabled = true; toast("Making the picture…");
        try {
          const r = cv.getBoundingClientRect(), W = r.width >= r.height ? 1600 : 1200, H = Math.min(2600, Math.round(W * r.height / r.width));
          const blob = await viewImage(view.src, view.yaw, view.pitch, view.hfov, viewInfo(), { W, H, draw: (c2, w2, h2) => drawAll(c2, w2, h2) });
          await share(blob, viewName("_markup"));
        } catch (e) { toast("Couldn't make the picture: " + (e.message || e), 5000); }
        b.disabled = false;
      };
      size(); setTimeout(() => { const h = ov.querySelector(".mk-hint"); if (h) h.classList.add("fade"); }, 2200);
    };
    // A photo between capture points landed in the wrong spot (its place is an estimate): move it to where it really was, or hide it.
    const fixBtn = document.getElementById("fixBtn");
    if (fixBtn) fixBtn.onclick = async () => {
      const c = await choose("Wrong spot for this photo?", "Photos between capture points are placed by estimate. Put this one where it was really taken, or hide it. (Capture point photos are always exact.)",
        [["move", "Move it on the drawing", "primary"], ["hide", "Hide this photo"]]);
      if (c === "hide") {
        await Store.patchShot(shot.id, { hidden: true }); toast("Photo hidden");
        const nb = seq[i + 1] || seq[i - 1];
        return go(nb ? `${ctx.base}/v/${walk.id}/${nb.id}` : `${ctx.base}?w=${walk.id}`, true);
      }
      if (c !== "move") return;
      const m = sheetModal(`<h2>Tap where this photo was taken</h2><p class="card-meta" style="margin:-6px 0 10px">Orange = where it is now. Pinch to zoom.</p>
        <div class="fix-map" id="fixMap"></div>
        <div class="btn-row" style="margin-top:12px"><button class="btn primary" id="fixSave" style="flex:1" disabled>Save this spot</button><button class="btn" data-close>Cancel</button></div>`, "Move photo");
      let spot = null;
      const fv = new PlanView(m.querySelector("#fixMap"), { width: sheet.w, height: sheet.h, srcs: sheet.srcs, mdWidth: sheet.mdWidth, deferFull: true, labels: "zoom", cluster: false,
        initial: (v) => v.centerOn(shot.x, shot.y, Math.max(v.fitScale() * 2.5, 0.2)),
        onTap: (x, y) => { spot = [Math.round(x), Math.round(y)]; paint(); m.querySelector("#fixSave").disabled = false; } });
      m.querySelector("#fixMap").appendChild(fv.el);
      const paint = () => {
        fv.setPins([...sheet.points.map((p) => ({ id: p.id, x: posP(p).x, y: posP(p).y, label: p.label, door: !!p.door, style: "empty" })),
          { id: "now", x: shot.x, y: shot.y, style: spot ? "skip" : "next" }, ...(spot ? [{ id: "new", x: spot[0], y: spot[1], label: "New spot", style: "next" }] : [])]);
        fv.setTrail(trail.filter((t) => t.id !== shot.id).map((t) => ({ id: t.id, x: t.x, y: t.y })));
      };
      paint();
      const gone = new MutationObserver(() => { if (!m.isConnected) { gone.disconnect(); fv.destroy(); } }); gone.observe(document.body, { childList: true });
      m.querySelector("#fixSave").onclick = async () => {
        await Store.patchShot(shot.id, { x: spot[0], y: spot[1], moved: true }); m.remove(); toast("Photo moved");
        go(`${ctx.base}/v/${walk.id}/${pointId}`, true); route();
      };
    };
    document.getElementById("prev").onclick = () => step(-1);
    document.getElementById("next").onclick = () => step(1);
    // computer: ← → step through the photos (drag with the mouse to look around), Esc closes the viewer
    const onKey = (e) => {
      if (document.querySelector(".scrim") || document.querySelector(".markup") || /INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || "")) return;
      if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); } if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
      if (e.key === "Escape") { const ov = $app.querySelector(".g-overlay"); if (ov) return ov.remove(); go(`${ctx.base}?w=${walk.id}`); }
    };
    window.addEventListener("keydown", onKey);
    $app.querySelectorAll(".v-dates .glass-btn").forEach((b) => b.onclick = () => {
      if (b.dataset.w === walk.id) return;
      const w2 = done.find((w) => w.id === b.dataset.w);
      if (b.dataset.none) return toast(`No photo ${isTrail ? "near here" : "at " + point.label} on ${walkLabel(w2, done)}`);
      memory.savedHeading = { heading: heading(), hfov: pano.hfov };
      // from a between-dots frame: the other walk's closest dot photo
      // same capture point if that walk has it; otherwise its photo closest to this spot (capture point or along the path)
      const near = () => [...sheet.points.filter((p) => ctx.has(w2.id, p.id)).map((p) => ({ k: p.id, x: p.x, y: p.y })), ...(ctx.trails.get(w2.id) || []).map((t) => ({ k: "t~" + t.id, x: t.x, y: t.y }))]
        .sort((a, c) => Math.hypot(a.x - point.x, a.y - point.y) - Math.hypot(c.x - point.x, c.y - point.y))[0];
      const target = !isTrail && ctx.has(w2.id, pointId) ? pointId : (near() || {}).k;
      if (!target) return toast(`No photos on ${walkLabel(w2, done)}`);
      go(`${ctx.base}/v/${w2.id}/${target}`, true);
    });
    if (gyroBtn) gyroBtn.onclick = () => {
      const v = pano.viewer; if (!v) return;
      if (v.isOrientationActive()) v.stopOrientation();
      else { v.startOrientation(); setTimeout(() => { if (!v.isOrientationActive()) toast("Motion look-around isn't available here (needs HTTPS + motion permission)."); }, 1500); }
    };
    // align view
    const alignUi = document.getElementById("alignUi");
    const pIdx = sheet.points.indexOf(point);
    const ref = sheet.points[pIdx + 1] || sheet.points[pIdx - 1];
    const ob = document.getElementById("origBtn");
    if (ob) ob.onclick = () => saveOriginal(shot, point.label);
    // timeline: every walk's photo at this dot, newest first — tap to jump there (keeps the direction you're looking)
    const tlBtn = document.getElementById("tlBtn");
    if (tlBtn) tlBtn.onclick = () => {
      const list = done.filter((w2) => ctx.has(w2.id, pointId)).slice().reverse();
      // each date's picture: a normal-looking slice of its 360 facing the same way you're looking now (not the whole warped panorama)
      const thumb = (w2) => {
        const s3 = ctx.shots.get(w2.id).get(pointId), ph = ctx.photos.get(w2.id).get(pointId);
        if (!s3 || !s3.previewUrl) return ph && ph[0] && ph[0].previewUrl ? `background-image:url('${ph[0].previewUrl}')` : "";
        const o2 = s3.align != null ? s3.align : headingOffset(sheet, w2, pointId, s3);
        const f = (norm(heading() - o2 + 180) + 360) % 360 / 360; // where that direction sits across the panorama (0..1)
        return `background-image:url('${s3.previewUrl}');background-size:400% auto;background-repeat:repeat-x;background-position:${((4 * f - 0.5) / 3 * 100).toFixed(2)}% 50%`;
      };
      const ov = document.createElement("div"); ov.className = "g-overlay tl-overlay";
      ov.innerHTML = `<div class="g-top"><button class="glass-btn" id="tlClose" aria-label="Close timeline">${I.close}</button><b>${esc(point.label)} · every date</b></div>
        <div class="tl-list">${list.map((w2) => `<button class="tl-item${w2.id === walk.id ? " on" : ""}" data-w="${w2.id}"><span class="tl-img" style="${thumb(w2)}"></span><span class="tl-date">${walkLabel(w2, done)}${w2.id === walk.id ? " · viewing" : ""}</span></button>`).join("")}</div>`;
      $app.querySelector(".viewer").appendChild(ov);
      ov.querySelector("#tlClose").onclick = () => ov.remove();
      ov.querySelectorAll("[data-w]").forEach((b) => (b.onclick = () => {
        if (b.dataset.w === walk.id) return ov.remove();
        memory.savedHeading = { heading: heading(), hfov: pano.hfov };
        go(`${ctx.base}/v/${b.dataset.w}/${pointId}`, true);
      }));
    };
    const phBtn = document.getElementById("photosBtn");
    if (phBtn) phBtn.onclick = () => {
      const ov = document.createElement("div"); ov.className = "g-overlay";
      ov.innerHTML = `<div class="g-top"><button class="glass-btn" id="gClose" aria-label="Close photos">${I.close}</button><b>${esc(point.label)} · phone photos</b></div><div class="g-host"></div>`;
      $app.querySelector(".viewer").appendChild(ov);
      const g = gallery(ov.querySelector(".g-host"), here, 0);
      ov.querySelector("#gClose").onclick = () => { g.destroy(); ov.remove(); };
    };
    if (shot && (!isTrail || walk.mode === "path")) document.getElementById("alignBtn").onclick = () => {
      if (sheet.sample || walk.sample) return toast("Sample photos are already aligned to the drawing.");
      if (walk.mode === "path") { // no capture points to aim at: face the way you were walking
        alignUi.hidden = false;
        alignUi.innerHTML = `<div class="crosshair"></div><div class="align-card"><b>Turn the view to face the way you were walking</b><span>Center the crosshair on where you were heading (the orange view on the map), then set it.</span>
          <div class="btn-row"><button class="btn navy sm" data-al="walk">Whole walk</button><button class="btn sm" data-al="cancel">Cancel</button></div></div>`;
        return;
      }
      if (!ref) return toast("Add a second capture point to align against.");
      mv.setPins(sheet.points.map((p, k) => ({ id: p.id, x: p.x, y: p.y, n: k + 1, label: p.label, door: !!p.door, style: p.id === ref.id ? "next" : shotsM.has(p.id) ? undefined : "empty" })));
      alignUi.hidden = false;
      alignUi.innerHTML = `<div class="crosshair"></div><div class="align-card"><b>Turn the view to face ${esc(ref.label)}</b><span>Center the crosshair on where ${esc(ref.label)} is (orange on the map), then set it.</span>
        <div class="btn-row"><button class="btn primary sm" data-al="photo">This photo</button><button class="btn navy sm" data-al="walk">Whole walk</button><button class="btn sm" data-al="cancel">Cancel</button></div></div>`;
    };
    alignUi.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-al]"); if (!b) return;
      const how = b.dataset.al;
      alignUi.hidden = true;
      mv.setPins(sheet.points.map((p, k) => ({ id: p.id, x: p.x, y: p.y, n: k + 1, label: p.label, door: !!p.door, style: ctx.has(walk.id, p.id) ? undefined : "empty" })));
      if (how === "cancel") return;
      const desired = walk.mode === "path" ? frameBearing(i) : bearing(point, ref);
      const total = norm(desired - pano.yaw);
      if (how === "photo") { await Store.patchShot(shot.id, { align: total }); off = total; shot.align = total; toast(`${point.label} aligned`); }
      else {
        const mode = (walk.heading && walk.heading.mode) || "travel";
        const base = frames ? vBase(i) : mode === "travel" ? travelBearing(sheet, pointId) : 0;
        const heading2 = { mode, offset: norm(total - base) };
        const raw = await Store.walk(walk.id);
        await Store.saveWalk({ ...raw, heading: heading2 });
        for (const s of await Store.rawShots(walk.id)) if (s.align != null) await Store.saveShot({ ...s, align: null });
        if (!frames) await Store.updateSheet(sheet.id, { heading: heading2 }).catch(() => {});
        walk.heading = heading2; shot.align = null; off = total;
        toast("Whole walk aligned — also used as the default for new walks");
      }
      lastH = null;
    });
    // Back to the app after a while: iPhone may have thrown away the 360's graphics while the app was in the background
    // (black screen until something redraws). Rebuild this view at the same spot and direction.
    let hiddenAt = 0, keep = null;
    const onVis = () => {
      if (document.visibilityState === "hidden") { hiddenAt = Date.now(); keep = { heading: heading(), hfov: pano.hfov }; return; }
      if (hiddenAt && Date.now() - hiddenAt > 1500 && keep) { hiddenAt = 0; memory.savedHeading = keep; route(); }
    };
    document.addEventListener("visibilitychange", onVis);
    cleanup = () => { cancelAnimationFrame(raf); window.removeEventListener("keydown", onKey); document.removeEventListener("visibilitychange", onVis); pano.destroy(); mv.destroy(); };
  }

  // ---------- COMPARE ----------
  async function comparePage(pid, sid) {
    const ctx = await sheetCtx(pid, sid);
    if (!ctx || ctx.done.length < 2) return notFound();
    document.body.classList.add("fullscreen");
    const { sheet, done } = ctx;
    const q = qs();
    const st = {
      a: Math.max(0, done.findIndex((w) => w.id === q.a)), b: q.b ? Math.max(0, done.findIndex((w) => w.id === q.b)) : done.length - 1,
      mode: q.m === "swipe" ? "swipe" : "split", link: true, ratio: 0.5
    };
    if (st.a === st.b) st.a = Math.max(0, st.b - 1);
    const withBoth = sheet.points.filter((p) => ctx.has(done[st.a].id, p.id) && ctx.has(done[st.b].id, p.id));
    st.pt = sheet.points.find((p) => p.id === q.pt) || withBoth[Math.floor(withBoth.length / 2)] || sheet.points[0];
    const opts = (sel) => done.map((w, k) => `<option value="${k}" ${k === sel ? "selected" : ""}>${walkLabel(w, done)}</option>`).join("");
    $app.innerHTML = `<div class="cmp">
      <div class="tool-bar">
        <a class="icon-btn" href="${ctx.base}" aria-label="Back to drawing">${I.back}</a>
        <div class="tool-title"><div class="t1">Compare · <span id="ptLbl"></span></div><div class="t2">${esc(sheet.number)} · ${esc(sheet.name)}</div></div>
      </div>
      <div class="cmp-controls">
        <label class="date-select" data-l="A" style="--c:var(--date-a)"><span class="sr-only">Walk A</span><select id="selA">${opts(st.a)}</select></label>
        <label class="date-select" data-l="B" style="--c:var(--date-b)"><span class="sr-only">Walk B</span><select id="selB">${opts(st.b)}</select></label>
        <div class="seg" role="group" aria-label="Layout"><button data-m="split" aria-pressed="${st.mode === "split"}">Split</button><button data-m="swipe" aria-pressed="${st.mode === "swipe"}">Swipe</button></div>
        <button class="pill-btn" id="linkBtn" aria-pressed="true" style="flex:none">${I.link}<span>Linked</span></button>
      </div>
      <div class="cmp-body">
        <div class="cmp-views" id="views">
          <div class="cmp-pane" id="paneA"><div class="cmp-label" style="--c:var(--date-a)"><i>A</i><span class="txt"></span></div></div>
          <div class="cmp-pane" id="paneB"><div class="cmp-label" style="--c:var(--date-b)"><i>B</i><span class="txt"></span></div></div>
          <div class="cmp-divider" id="div" role="slider" aria-label="Divider" aria-valuemin="0" aria-valuemax="100"><div class="knob"></div></div>
        </div>
        <div class="cmp-plan" id="cplan"><div class="hint"><span>Tap a capture point to compare it</span></div></div>
      </div></div>`;
    const views = document.getElementById("views"), paneA = document.getElementById("paneA"), paneB = document.getElementById("paneB"), div = document.getElementById("div");
    const panos = { A: null, B: null }, offs = { A: 0, B: 0 }, gals = { A: null, B: null };
    let master = "A", raf;
    const head = (k) => norm(panos[k].yaw + offs[k]);
    function load(k, heading, pitch, hfov) {
      const pane = k === "A" ? paneA : paneB;
      const w = done[k === "A" ? st.a : st.b];
      const shot = ctx.shots.get(w.id).get(st.pt.id);
      const phs = ctx.photos.get(w.id).get(st.pt.id) || [];
      const key = w.id + "/" + st.pt.id;
      if ((panos[k] && panos[k].key === key) || (gals[k] && gals[k].key === key)) return;
      if (panos[k]) panos[k].destroy();
      if (gals[k]) { gals[k].destroy(); gals[k].el.remove(); gals[k] = null; }
      panos[k] = null;
      pane.querySelectorAll(".pano-preview,.loader,.no-photo").forEach((e) => e.remove());
      pane.querySelector(".txt").textContent = `${walkLabel(w, done)}${shot ? " · " + fmtTime(shot.takenAt, false) : phs.length ? ` · ${phs.length} phone photo${phs.length > 1 ? "s" : ""}` : ""}`;
      if (!shot && phs.length) {
        const el = document.createElement("div"); el.className = "pane-gallery"; pane.insertBefore(el, pane.firstChild);
        gals[k] = gallery(el, phs, 0); gals[k].el = el; gals[k].key = key;
        return;
      }
      if (!shot) { const n = document.createElement("div"); n.className = "no-photo"; n.innerHTML = `<b>No photo at ${esc(st.pt.label)}</b><span>on ${walkLabel(w, done)}</span>`; pane.appendChild(n); return; }
      offs[k] = headingOffset(sheet, w, st.pt.id, shot);
      const p = createPano(pane, { src: shot.url, preview: shot.previewUrl, yaw: norm(heading - offs[k] + 180) - 180, pitch, hfov, compact: true });
      p.key = key; panos[k] = p;
      pane.insertBefore(p.el, pane.firstChild);
    }
    function loadAll() {
      const ref = panos[master] || panos.A || panos.B;
      const h = ref ? head(ref === panos.A ? "A" : "B") : travelBearing(sheet, st.pt.id);
      const pi = ref ? ref.pitch : 0, hf = ref ? ref.hfov : undefined;
      load("A", h, pi, hf); load("B", h, pi, hf);
      document.getElementById("ptLbl").textContent = st.pt.label;
      const ia = done[st.a].id, ib = done[st.b].id;
      plan.setPins(sheet.points.map((p, k) => ({ id: p.id, x: p.x, y: p.y, n: k + 1, label: p.label, door: !!p.door, style: p.id === st.pt.id ? "sel" : ctx.has(ia, p.id) && ctx.has(ib, p.id) ? undefined : "empty" })));
      history.replaceState(null, "", `${ctx.base}/compare?a=${done[st.a].id}&b=${done[st.b].id}&pt=${st.pt.id}${st.mode === "swipe" ? "&m=swipe" : ""}`);
    }
    function layout() {
      const W = views.clientWidth, H = views.clientHeight;
      const vertical = st.mode === "swipe" || W > H * 1.05;
      div.className = "cmp-divider " + (vertical ? "v" : "h");
      div.querySelector(".knob").innerHTML = vertical ? I.swap : I.swapv;
      const r = st.ratio, lb = paneB.querySelector(".cmp-label");
      if (st.mode === "swipe") {
        Object.assign(paneA.style, { left: 0, top: 0, width: W + "px", height: H + "px", clipPath: "" });
        Object.assign(paneB.style, { left: 0, top: 0, width: W + "px", height: H + "px", clipPath: `inset(0 0 0 ${r * 100}%)` });
        lb.style.left = "auto"; lb.style.right = "10px"; div.style.left = r * W + "px"; div.style.top = "";
      } else if (vertical) {
        Object.assign(paneA.style, { left: 0, top: 0, width: r * W + "px", height: H + "px", clipPath: "" });
        Object.assign(paneB.style, { left: r * W + "px", top: 0, width: (1 - r) * W + "px", height: H + "px", clipPath: "" });
        lb.style.right = ""; lb.style.left = "10px"; div.style.left = r * W + "px"; div.style.top = "";
      } else {
        Object.assign(paneA.style, { left: 0, top: 0, width: W + "px", height: r * H + "px", clipPath: "" });
        Object.assign(paneB.style, { left: 0, top: r * H + "px", width: W + "px", height: (1 - r) * H + "px", clipPath: "" });
        lb.style.right = ""; lb.style.left = "10px"; div.style.top = r * H + "px"; div.style.left = "";
      }
      div.setAttribute("aria-valuenow", Math.round(r * 100));
      for (const k of ["A", "B"]) if (panos[k] && panos[k].viewer) try { panos[k].viewer.resize(); } catch (e) {}
    }
    div.addEventListener("pointerdown", (e) => {
      div.setPointerCapture(e.pointerId);
      const move = (ev) => { const r = views.getBoundingClientRect(), v = div.classList.contains("v"); st.ratio = Math.max(0.08, Math.min(0.92, v ? (ev.clientX - r.left) / r.width : (ev.clientY - r.top) / r.height)); layout(); };
      const up = () => { div.removeEventListener("pointermove", move); div.removeEventListener("pointerup", up); div.removeEventListener("pointercancel", up); };
      div.addEventListener("pointermove", move); div.addEventListener("pointerup", up); div.addEventListener("pointercancel", up);
    });
    div.tabIndex = 0;
    div.addEventListener("keydown", (e) => { if (/Left|Up/.test(e.key)) { st.ratio = Math.max(0.08, st.ratio - 0.05); layout(); } if (/Right|Down/.test(e.key)) { st.ratio = Math.min(0.92, st.ratio + 0.05); layout(); } });
    for (const [k, pane] of [["A", paneA], ["B", paneB]]) for (const ev of ["pointerdown", "touchstart", "wheel", "mousedown"]) pane.addEventListener(ev, () => (master = k), { capture: true, passive: true });
    const sync = () => {
      const mk = panos[master] ? master : (panos.A ? "A" : "B"), ok = mk === "A" ? "B" : "A";
      const m = panos[mk], o = panos[ok];
      if (st.link && m && o && m.viewer && o.viewer) {
        const target = norm(head(mk) - offs[ok] + 180) - 180;
        const dy = Math.abs(norm(o.yaw - target + 180) - 180);
        if (dy > 0.05 || Math.abs(m.pitch - o.pitch) > 0.05 || Math.abs(m.hfov - o.hfov) > 0.05) o.set(target, m.pitch, m.hfov);
      }
      if (m) { const h = head(mk); if (plan._ly == null || Math.abs(plan._ly - h) > 0.3) { plan._ly = h; plan.setSelected({ id: st.pt.id, x: st.pt.x, y: st.pt.y, yaw: h, hfov: Math.min(110, m.hfov), color: "#f26b1d" }); } }
      raf = requestAnimationFrame(sync);
    };
    const pickNearest = (x, y) => { let best = null, bd = Infinity; for (const p of sheet.points) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } } return best; };
    const plan = new PlanView(document.getElementById("cplan"), {
      width: sheet.w, height: sheet.h, srcs: sheet.srcs, mdWidth: sheet.mdWidth, deferFull: true, coneR: 40, labels: "zoom", cluster: false,
      initial: (v) => v.centerOn(st.pt.x, st.pt.y, Math.max(v.fitScale(), sheet.pxPerMeter ? 0.16 : v.fitScale() * 2)),
      onTap: (x, y) => { st.pt = pickNearest(x, y); plan._ly = null; loadAll(); },
      onPin: (p) => { st.pt = sheet.points.find((z) => z.id === p.id); plan._ly = null; loadAll(); }
    });
    plan.el.parentNode.insertBefore(plan.el, plan.el.parentNode.firstChild);
    plan.setRoute(sheet.points.map((p) => [p.x, p.y]), "#f26b1d");
    document.getElementById("selA").onchange = (e) => { st.a = +e.target.value; loadAll(); };
    document.getElementById("selB").onchange = (e) => { st.b = +e.target.value; loadAll(); };
    $app.querySelectorAll(".seg button").forEach((b) => b.onclick = () => {
      st.mode = b.dataset.m; st.ratio = 0.5;
      $app.querySelectorAll(".seg button").forEach((x) => x.setAttribute("aria-pressed", x === b));
      if (st.mode === "swipe" && !st.link) document.getElementById("linkBtn").click();
      layout(); loadAll();
    });
    document.getElementById("linkBtn").onclick = (e) => {
      if (st.mode === "swipe" && st.link) { toast("Swipe mode keeps views linked"); return; }
      st.link = !st.link; const b = e.currentTarget; b.setAttribute("aria-pressed", st.link); b.querySelector("span").textContent = st.link ? "Linked" : "Unlinked";
    };
    const ro = new ResizeObserver(layout); ro.observe(views);
    layout(); loadAll();
    raf = requestAnimationFrame(sync);
    cleanup = () => { cancelAnimationFrame(raf); ro.disconnect(); panos.A && panos.A.destroy(); panos.B && panos.B.destroy(); gals.A && gals.A.destroy(); gals.B && gals.B.destroy(); plan.destroy(); };
  }

  // ---------- WALK FILES (back up to OneDrive / open) ----------
  // A walk file is one .zip: walk.json (project, sheet, dots, taps) + drawing + viewing photos
  // (+ untouched full-size originals when "Include full-size originals" is ticked).
  async function blobOf(src) {
    if (src instanceof Blob) return src;
    const r = await fetch(src); if (!r.ok) throw new Error("Couldn't read a photo (check your connection) — " + src); return r.blob();
  }
  const MB = (b) => b >= 1e9 ? (b / 1e9).toFixed(1) + " GB" : Math.max(1, Math.round(b / 1e6)) + " MB";
  const extOf = (name, type) => (/\.([a-z0-9]{2,5})$/i.exec(name || "") || [, /png/.test(type || "") ? "png" : /heic/.test(type || "") ? "heic" : "jpg"])[1].toLowerCase();
  async function walkSizes(ctx, w) {
    const list = w.sample ? await Store.shots(w.id) : await Store.rawShots(w.id);
    let view = 0, orig = 0, nOrig = 0, missing = 0;
    for (const s of list) {
      view += (s.blob ? s.blob.size : 1.5e6) + (s.previewBlob ? s.previewBlob.size : 1e5);
      if (s.originalBlob) { orig += s.originalBlob.size; nOrig++; }
      else if (s.originalDropped || s.originalRemoved) missing++;
    }
    return { count: list.length, view: view + 1.5e6, orig, nOrig, missing };
  }
  /** The guided "Back up this walk" sheet. opts.afterWalk = shown automatically as the last step of a walk. */
  async function backupDialog(ctx, w, opts) {
    opts = opts || {};
    const sz = await walkSizes(ctx, w);
    const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const project = await Store.project(ctx.project.id) || ctx.project;
    // straight to OneDrive via Microsoft sign-in (unless this project is a no-OneDrive test)
    const direct = MS.available() && MS.configured() && !(project.skipFolder && !project.oneDrive);
    const user = direct ? await MS.user().catch(() => null) : null;
    const needFolder = direct && !project.sample && !(project.oneDrive && project.oneDrive.driveId);
    const destName = project.oneDrive && project.oneDrive.name ? project.oneDrive.name : needFolder ? "No job folder picked yet" : `My OneDrive › SiteWalk 360 › ${project.short || project.name}`;
    const s = sheetModal(`<h2>${opts.afterWalk ? "Last step: save this walk" : "Save this walk"}</h2>
      <p class="card-meta" style="margin:-6px 0 12px">${esc(ctx.sheet.number)} · ${walkLabel(w, ctx.done.length ? ctx.done : [w])} · ${sz.count} photo${sz.count === 1 ? "" : "s"}. This saves <b>one file</b> with the drawing, the capture points and the photos ${direct ? "to OneDrive" : "for the <b>job's OneDrive or Teams folder</b>"} — that copy is the official record.</p>
      ${sz.nOrig ? `<label class="check-row"><input type="checkbox" id="incOrig" ${opts.noOriginals ? "" : "checked"}><span><b>Include full-size originals</b><small>Recommended for the archive · file about <b id="szWith">${MB(sz.view + sz.orig)}</b> (without: ${MB(sz.view)})</small></span></label>` : ""}
      ${sz.missing ? `<div class="notice blue" style="margin:8px 0">${sz.missing} full-size original${sz.missing > 1 ? "s aren't" : " isn't"} on this phone — ${sz.missing > 1 ? "they're" : "it's"} already in an earlier walk file in OneDrive (or on the camera's memory card).</div>` : ""}
      ${direct ? `<div class="dest-row">${I.folder}<div class="grow"><small>Saves to</small><b>${esc(destName)}</b></div>${ctx.project.sample ? "" : `<a class="linkish" href="#/p/${ctx.project.id}" data-close>Change</a>`}</div>
        ${user ? `<p class="card-meta">Signed in as ${esc(user.username)}</p>` : `<p class="card-meta">You'll sign in with your work Microsoft account the first time.</p>`}`
        : isIOS ? `<ol class="steps-list small"><li>Tap <b>Save walk file</b></li><li>Tap <b>Save to Files</b></li><li>Pick <b>OneDrive</b> → the job folder → <b>Save</b></li></ol>` : `<p class="card-meta">The file downloads; move it to the job's OneDrive or Teams folder.</p>`}
      <div class="progress" id="bkBar" hidden><i></i></div><p class="card-meta" id="bkMsg"></p>
      <div class="btn-row" style="flex-direction:column">
        ${direct && needFolder ? `<button class="btn primary big-btn" id="bkFolder">${I.folder} Pick the job folder first</button>
          <button class="btn" id="bkGo">${I.share} Save to Files instead</button>` : direct ? `<button class="btn primary big-btn" id="bkUp">${I.upload} ${user ? "Save to OneDrive" : "Sign in & save to OneDrive"}</button>
          <button class="btn" id="bkGo">${I.share} Save to Files instead</button>` : `<button class="btn primary big-btn" id="bkGo">${I.share} Save walk file</button>`}
        <button class="btn" data-close>${opts.afterWalk ? "Later (not saved yet)" : "Cancel"}</button></div>
      ${!direct && MS.available() ? `<p class="card-meta" style="margin-top:8px">${project.skipFolder ? "Testing without OneDrive. Once Microsoft sign-in works, pick this job's folder on the project page to save straight to OneDrive." : "Tip: walks can save straight to OneDrive once Microsoft sign-in is set up (Settings → Microsoft OneDrive)."}</p>` : ""}`, "Save walk");
    const bar = s.querySelector("#bkBar"), msg = s.querySelector("#bkMsg");
    const inc = () => !!(s.querySelector("#incOrig") && s.querySelector("#incOrig").checked);
    const busy = (on, label) => { s.querySelectorAll("#bkUp,#bkGo").forEach((b) => (b.disabled = on)); if (label) msg.textContent = label; };
    const pack = async () => {
      bar.hidden = false;
      return buildWalkFile(ctx, w, inc(), (k, n) => { bar.firstElementChild.style.width = (k / n * 100) + "%"; msg.textContent = `Packing ${k} of ${n} files…`; });
    };
    const finished = async (how, name, size, extra) => {
      if (!w.sample) await Store.markExported(w.id, inc());
      // originals are now in the saved file (and X4 ones on the camera card): free the phone automatically
      const freed = !w.sample && inc() ? await Store.dropOriginals(w.id, "360") : 0;
      const where = how === "uploaded" ? `Saved <b>${esc(name)}</b> (${MB(size)}) to <b>${esc(extra.dest)}</b>.${MS.safeUrl(extra.webUrl) ? ` <a href="${esc(MS.safeUrl(extra.webUrl))}" target="_blank" rel="noopener">Open in OneDrive</a>` : ""}`
        : how === "downloaded" ? `Downloaded <b>${esc(name)}</b> — move it into the job's OneDrive or Teams folder.`
        : `Saved <b>${esc(name)}</b> (${MB(size)}). Make sure you picked the job's OneDrive folder.`;
      s.querySelector(".sheet").innerHTML = `<div class="grab"></div><h2>${I.check} Saved</h2>
        <p class="card-meta" style="margin:-4px 0 12px">${where}</p>
        ${freed ? `<div class="notice blue" style="margin-bottom:12px"><b>Phone space freed:</b> the ${freed} full-size X4 original${freed > 1 ? "s were" : " was"} removed from this phone. ${freed > 1 ? "They're" : "It's"} in the walk you just saved, and still on the camera's memory card.</div>` : ""}
        ${w.mode !== "photo" && !w.sample ? `<div class="notice blue" style="margin-bottom:12px"><b>Tip:</b> you can now delete this walk's X4 photos from your iPhone's Photos app${inc() ? "" : ", but keep the camera's memory card until the originals are saved too"}.</div>` : ""}
        <button class="btn primary big-btn" data-close>Done</button>`;
      if (opts.onDone) opts.onDone();
    };
    const bf = s.querySelector("#bkFolder");
    if (bf) bf.onclick = () => { s.remove(); jobFolderDialog(project, { required: true, onDone: () => backupDialog(ctx, w, opts) }); };
    const up = s.querySelector("#bkUp");
    if (up) up.onclick = async () => {
      const resume = { action: "backup", pid: ctx.project.id, sid: ctx.sheet.id, wid: w.id };
      busy(true, "Connecting to OneDrive…");
      try {
        if (!(await MS.user())) { msg.textContent = "Opening Microsoft sign-in…"; await MS.signIn(resume); return; }
        const dest = await MS.destination(project);
        if (w.jobFolderId && w.jobFolderId !== dest.id && !(await ask("This walk was started under a different job folder.", "Save to the new folder", false, `The job folder for ${project.short || project.name} was changed after this walk started. Save it to ${dest.name}?`))) { busy(false, ""); return; }
        const { blob, name } = await pack();
        msg.textContent = `Saving ${MB(blob.size)} to OneDrive… keep this screen open`;
        const item = await MS.upload(blob, name, dest, (sent, total) => { bar.firstElementChild.style.width = (sent / total * 100) + "%"; msg.textContent = `Saving to OneDrive: ${MB(sent)} of ${MB(total)}… keep this screen open`; }, resume);
        if (item && item.id && !w.sample) { const cur = await Store._get("walks", w.id); if (cur) await Store._put("walks", { ...cur, remoteItemIds: [...(cur.remoteItemIds || []), item.id] }); }
        await finished("uploaded", (item && item.name) || name, blob.size, { dest: dest.name, webUrl: item && item.webUrl });
      } catch (e) {
        busy(false); bar.hidden = true;
        if (/Signing in/.test(e.message || "")) return;
        msg.innerHTML = `<b style="color:var(--danger)">Not saved:</b> ${esc(e.message || e)} Nothing was lost — try again, or use “Save to Files instead”.`;
      }
    };
    s.querySelector("#bkGo").onclick = async () => {
      busy(true, "Packing…");
      try {
        const { blob, name } = await pack();
        msg.textContent = `${name} · ${MB(blob.size)}`;
        const r = await share(blob, name);
        if (r === "shared" || r === "downloaded" || r === "saved") await finished(r, name, blob.size);
        else { busy(false); msg.textContent = r === "cancelled" ? "Not saved — tap again when you're ready." : "Couldn't save here — try again."; }
      } catch (e) { busy(false); msg.textContent = "Couldn't build the file: " + (e.message || e); }
    };
    return s;
  }
  // ---------- AUTO-UPLOAD ----------
  // Finished walks go to the job folder's "SiteWalk 360" by themselves when Microsoft sign-in works and the job folder is set.
  // Never opens a sign-in page in the background; retries when the app opens, comes back to the front, or gets signal.
  const autoState = { busy: false, again: false };

  // ---------- SAVE-STATUS LIGHT: one signal for "is everything saved to OneDrive?" ----------
  //   green ✓ = every walk saved · blue spinning = saving now · amber + number = walks only on this phone · amber ! = a problem
  const light = { show: false, pending: [], walks: 0, busy: false, label: "", pct: null, err: "" };
  const L_CLOUD = '<path d="M7 18.5a4.5 4.5 0 0 1-.7-8.95A6 6 0 0 1 17.8 9a4.2 4.2 0 0 1-.3 9.5z"/>';
  function paintLight() {
    // green check only when there ARE walks and every one is saved; no walks yet = plain grey cloud (nothing to claim)
    const n = light.pending.length, st = light.busy ? "busy" : n ? "wait" : light.err ? "warn" : light.walks ? "ok" : "none";
    const say = st === "busy" ? `Saving ${light.label} to OneDrive${light.pct != null ? ` (${light.pct}%)` : ""}` : st === "wait" ? `${n} walk${n > 1 ? "s" : ""} not saved yet` : st === "warn" ? "Saving problem — tap for details" : st === "none" ? "No walks to save yet" : "Every walk is saved";
    const mark = st === "busy" ? '<path class="spin" d="M12 10.5a2.5 2.5 0 1 0 2.4 1.8" />' : st === "ok" ? '<path d="M9.3 13.6l1.9 1.9 3.6-3.9"/>' : st === "warn" ? '<path d="M12 10.5v3M12 16h.01"/>' : "";
    document.querySelectorAll(".save-light").forEach((b) => {
      b.hidden = !light.show; b.className = "save-light " + st; b.setAttribute("aria-label", say); b.title = say;
      b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${L_CLOUD}${mark}</svg>${st === "wait" ? `<span class="n">${n}</span>` : ""}`;
    });
  }
  function lightBusy(label, pct) { light.busy = true; light.label = label; light.pct = pct; light.err = ""; paintLight(); }
  async function updateLight() {
    const pend = []; let own = false, walks = 0;
    for (const p of await Store.projects()) {
      if (p.sample) continue; own = true;
      for (const sh of await Store.sheets(p.id)) for (const w of await Store.walks(sh.id)) {
        if (w.status !== "done") continue;
        walks++;
        if (Store.backedUp(w, (await Store.rawShots(w.id)).length) === false) pend.push({ p, sh, w });
      }
    }
    light.pending = pend; light.walks = walks; light.show = own; paintLight();
  }
  let lightT = null;
  const lightSoon = () => { clearTimeout(lightT); lightT = setTimeout(() => updateLight().catch(() => {}), 250); };
  async function lightPanel() {
    await updateLight();
    const ms = MS.available() && MS.configured(), signed = ms ? await MS.user().catch(() => null) : null;
    const why = !MS.available() ? "This copy of the app can't reach Microsoft — save each walk with its drawing's ⋯ → Save this walk."
      : !ms ? "Microsoft sign-in isn't set up yet (Menu → Settings)."
      : !signed ? `<button class="btn navy" id="lpSign">Sign in to Microsoft</button> to save walks to OneDrive automatically.`
      : !Store.autoUpload() ? "Automatic saving is off (Menu → Settings). Tap a walk to save it." : "";
    const n = light.pending.length;
    const s = sheetModal(`<h2>Saving to OneDrive</h2>
      ${light.busy ? `<p><b>Saving ${esc(light.label)}…</b>${light.pct != null ? ` ${light.pct}%` : ""}</p>` : ""}
      ${light.err ? `<div class="notice" style="margin-bottom:10px">${esc(light.err)}</div>` : ""}
      ${n ? `<p class="card-meta" style="margin-bottom:8px">${n} walk${n > 1 ? "s are" : " is"} only on this phone so far. Tap one to save it now.</p>
        <div class="jf-list">${light.pending.map((x, i) => `<button class="jf-item" data-i="${i}">${I.walk}<div class="grow"><b>${esc(x.sh.number)} · ${fmtDate(x.w.date)}</b><small>${esc(x.p.name)}${x.p.oneDrive || x.p.sample ? "" : " · no job folder picked yet"}</small></div><span class="jf-badge warn">Save</span></button>`).join("")}</div>`
        : light.busy ? "" : light.walks ? `<p>✓ Every walk on this phone is saved.</p>` : `<p>No walks yet. Finished walks show up here until they're saved.</p>`}
      ${why ? `<p class="card-meta" style="margin-top:10px">${why}</p>` : ""}
      <button class="btn" style="width:100%;margin-top:12px" data-close>Close</button>`, "Saving status");
    s.querySelectorAll("[data-i]").forEach((b) => (b.onclick = () => { const x = light.pending[+b.dataset.i]; s.remove(); go(`#/p/${x.p.id}/s/${x.sh.id}?w=${x.w.id}&backup=1`); }));
    const sg = s.querySelector("#lpSign"); if (sg) sg.onclick = () => MS.signIn({ hash: location.hash }).catch((e) => toast(e.message, 5000));
  }
  async function canAutoUpload(project) {
    if (!project || project.sample || !(project.oneDrive && project.oneDrive.driveId) || !Store.autoUpload()) return false;
    if (!MS.available() || !MS.configured()) return false;
    return !!(await MS.user().catch(() => null));
  }
  async function autoUpload() {
    if (autoState.busy) { autoState.again = true; return; }
    if (/\/(walk|import)\//.test((location.hash || "") + "/")) return; // not while walking or importing
    autoState.busy = true; let done = 0;
    try {
      for (const p of await Store.projects()) {
        if (!(await canAutoUpload(p))) continue;
        for (const sh of await Store.sheets(p.id)) for (const w of await Store.walks(sh.id)) {
          if (w.sample || w.status !== "done") continue;
          const n = (await Store.shots(w.id)).length;
          if (Store.backedUp(w, n) !== false) continue;
          const ctx = await sheetCtx(p.id, sh.id); if (!ctx) continue;
          lightBusy(`${sh.number} · ${fmtDate(w.date, true)}`, 0);
          MS.quiet = true;
          try {
            const dest = await MS.destination(p);
            const inc = (await Store.rawShots(w.id)).some((x) => x.originalBlob);
            const { blob, name } = await buildWalkFile(ctx, w, inc, () => {});
            const item = await MS.upload(blob, name, dest, (sent, total) => lightBusy(`${sh.number} · ${fmtDate(w.date, true)}`, Math.round(sent / total * 100)));
            await Store.markExported(w.id, inc);
            if (inc) await Store.dropOriginals(w.id, "360");
            const cur = await Store._get("walks", w.id); if (cur && item && item.id) await Store._put("walks", { ...cur, remoteItemIds: [...(cur.remoteItemIds || []), item.id] });
            done++;
          } finally { MS.quiet = false; }
        }
      }
      if (!done && MS.available() && MS.configured() && MS.remembered() && !(await MS.user().catch(() => null))) {
        await updateLight();
        if (light.pending.length) light.err = "Microsoft signed you out when the app closed. Tap “Sign in to Microsoft” below — usually no typing needed.";
      }
      if (done) {
        light.busy = false; light.err = ""; await updateLight();
        const h = (location.hash || "#/").split("?")[0];
        if (/^#\/?$|^#\/p\/[^/]+(\/s\/[^/]+)?$/.test(h) && !document.querySelector(".scrim")) refreshScreen(h);
      }
    } catch (e) {
      light.err = e.code === "signin" ? "Walks can't save to OneDrive: sign in to Microsoft (Menu → Settings)." : `Not saved yet (${e.message || e}). The app tries again when it opens or gets signal.`;
    } finally {
      autoState.busy = false; light.busy = false; updateLight().catch(() => {});
      if (autoState.again) { autoState.again = false; setTimeout(autoUpload, 1500); }
    }
  }

  async function buildWalkFile(ctx, w, includeOriginals, onProgress) {
    const files = [];
    const raw = ctx.sheet.sample ? null : await Store.rawSheet(ctx.sheet.id);
    const sheetMeta = { id: ctx.sheet.id, number: ctx.sheet.number, name: ctx.sheet.name, prefix: ctx.sheet.prefix, w: ctx.sheet.w, h: ctx.sheet.h, points: ctx.sheet.points, heading: ctx.sheet.heading, scale: ctx.sheet.scale || undefined, pxPerIn: ctx.sheet.pxPerIn || undefined, sample: !!ctx.sheet.sample };
    if (raw) {
      files.push({ name: "plan.jpg", blob: raw.planBlob });
      files.push({ name: "plan-md.jpg", blob: raw.planMdBlob || raw.planBlob });
      files.push({ name: "thumb.jpg", blob: raw.thumbBlob });
      sheetMeta.mdW = raw.mdW;
    }
    const shots = [];
    const list = w.sample ? await Store.shots(w.id) : await Store.rawShots(w.id);
    for (const s of list) {
      const label = (ctx.sheet.points.find((p) => p.id === s.pointId) || {}).label || s.pointId;
      const tag = s.kind === "photo" ? `phone-${s.id}` : "360";
      const tn = `trail/${String(s.seq == null ? 0 : s.seq).padStart(4, "0")}-${s.id}`; // video frames between dots
      const f = s.kind === "trail" ? `${tn}.jpg` : `photos/${label}-${tag}.jpg`, pf = s.kind === "trail" ? `${tn}-preview.jpg` : `photos/${label}-${tag}-preview.jpg`;
      files.push({ name: f, blob: await blobOf(s.blob || s.url) });
      files.push({ name: pf, blob: await blobOf(s.previewBlob || s.previewUrl) });
      const rec = { id: s.id, pointId: s.pointId, kind: s.kind || "360", w: s.w || null, h: s.h || null, takenAt: s.takenAt, name: s.name || null, align: s.align == null ? null : s.align, file: f, preview: pf,
        ...(s.x != null ? { x: s.x, y: s.y, seq: s.seq } : {}), ...(s.src ? { src: s.src } : {}), ...(s.hidden ? { hidden: true } : {}), ...(s.moved ? { moved: true } : {}) };
      if (includeOriginals && s.originalBlob) {
        const ext = extOf(s.originalName, s.originalType || (s.originalBlob && s.originalBlob.type));
        const of = `originals/${label}-${tag}.${ext}`;
        files.push({ name: of, blob: s.originalBlob });
        rec.original = { file: of, name: s.originalName || null, type: s.originalType || (s.originalBlob && s.originalBlob.type) || "image/jpeg", size: s.originalSize || (s.originalBlob && s.originalBlob.size) || null };
      }
      shots.push(rec);
    }
    const p = (await Store.project(ctx.project.id)) || ctx.project;
    const manifest = { format: "pcm-sitewalk-walk", version: 2, exportedAt: new Date().toISOString(), app: CFG.productName, includesOriginals: !!includeOriginals,
      project: { id: p.id, name: p.name, short: p.short || p.name, address: p.address || "", job: p.job || "", gc: p.gc || "", sample: !!p.sample,
        ...(p.oneDrive && p.oneDrive.driveId ? { oneDrive: { driveId: p.oneDrive.driveId, id: p.oneDrive.id, name: p.oneDrive.name, webUrl: p.oneDrive.webUrl, jobFolder: p.oneDrive.jobFolder } } : {}) },
      sheet: sheetMeta, walk: { id: w.id, date: w.date, mode: w.mode || "360", startedAt: w.startedAt, endedAt: w.endedAt || null, taps: w.taps, log: w.log || [], heading: w.heading || null, by: w.by || undefined, pointsAt: w.pointsAt || undefined, rec: w.rec || undefined, video: w.video || undefined,
        anchors: w.anchors || undefined, steps: w.steps || undefined, gyro: w.gyro || undefined, orient: w.orient || undefined, compass: w.compass || undefined, accel: w.accel || undefined }, shots };
    files.unshift({ name: "walk.json", data: new TextEncoder().encode(JSON.stringify(manifest, null, 1)) });
    const blob = await Zip.writeBlob(files, onProgress);
    const job = (p.job || p.short || "").toString().replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const name = `${job ? job + "_" : ""}${ctx.sheet.number}_${w.date}${includeOriginals ? "_with-originals" : ""}_walk.zip`.replace(/[^A-Za-z0-9_.-]/g, "_");
    return { blob, name };
  }
  /** Explains where the file is, then opens the picker (the picker itself opens on the button tap). */
  function openWalkHelp() {
    const m = sheetModal(`<h2>Open a walk file</h2>
      <ol class="steps-list small"><li>Tap <b>Choose walk file</b></li><li>Tap <b>Browse</b> → <b>OneDrive</b> (or Teams/SharePoint) → the job folder</li><li>Tap the file ending in <b>_walk.zip</b></li></ol>
      <p class="card-meta" style="margin-bottom:12px">It opens on its drawing with the capture points filled in, and stays in this app afterward. Big walk files can take a minute on cell signal.</p>
      <label class="btn primary big-btn" style="cursor:pointer">${I.file} Choose walk file<input type="file" id="wfPick" accept=".zip,application/zip" hidden></label>
      <button class="btn" style="width:100%;margin-top:8px" data-close>Cancel</button>`, "Open a walk file");
    m.querySelector("#wfPick").onchange = (e) => { const f = e.target.files[0]; m.remove(); if (f) importWalkFile(f); };
  }
  async function importWalkFile(file) {
    const t = document.createElement("div"); t.className = "toast"; t.textContent = `Opening walk file (${MB(file.size)})…`; document.body.appendChild(t);
    try { await importWalkZip(await Zip.readBlob(file), {}, t); }
    catch (e) { t.remove(); toast(e.message || "Couldn't open that file", 5000); }
  }
  /** Before adding a walk whose project isn't on this phone: offer to join its job (same drawings + dots as the team). */
  async function checkWalkProject(m) {
    if (m.sheet.sample || (await Store.project(m.project.id))) return true;
    const od = m.project.oneDrive;
    const jobLbl = `${m.project.name}${m.project.job ? ` (Job # ${m.project.job})` : ""}`;
    if (od && od.driveId && MS.available() && MS.configured()) {
      if (await ask(`This walk is for ${jobLbl}.`, "Join that job", false, "You haven't joined that job on this phone. Joining gets the team's drawings and capture points, then adds this walk to it.")) {
        try {
          const remote = await Shared.readSetup(od);
          if (remote && remote.data && remote.data.project.id === m.project.id) { await Shared.join(remote, od, true, null); toast(`Joined ${m.project.name}`); return true; }
        } catch (e) { if (/Signing in/.test(e.message || "")) return false; toast("Couldn't reach the job folder — adding the walk from the file instead", 4500); }
        return true;
      }
      return false;
    }
    const same = (await Store.projects()).find((p) => !p.sample && p.job && m.project.job && String(p.job).replace(/\W/g, "") === String(m.project.job).replace(/\W/g, ""));
    if (same) return ask(`You already have ${same.name} (Job # ${same.job}) on this phone.`, "Add as a separate project", false, "This walk was shot on a different setup of that job (someone else's drawings and capture points), so it can't go into yours. It will show up as its own project.");
    return true;
  }
  /** z: Map(name → Blob) from a walk file on the phone, or the parts of one read from OneDrive. */
  async function importWalkZip(z, opts, t) {
    {
      const mj = z.get("walk.json");
      const m = mj ? JSON.parse(await mj.text()) : null;
      if (!m || m.format !== "pcm-sitewalk-walk") throw new Error("That isn't a SiteWalk walk file. Pick the .zip that ends in “_walk.zip”.");
      if (!(await checkWalkProject(m))) { if (t) t.remove(); return; }
      const blob = (n, type) => { const d = z.get(n); if (!d) throw new Error("This walk file is missing " + n + " (it may not have finished downloading)."); return new Blob([d], { type: type || "image/jpeg" }); };
      let pid = m.project.id, sid = m.sheet.id;
      if (!m.sheet.sample) {
        if (!(await Store.project(pid))) await Store.saveProject({ id: pid, name: m.project.name, short: m.project.short, address: m.project.address, job: m.project.job, gc: m.project.gc, created: Date.now() });
        const existing = await Store.rawSheet(sid);
        if (!existing || existing.deleted) await Store.saveSheet({ id: sid, projectId: pid, number: m.sheet.number, name: m.sheet.name, prefix: m.sheet.prefix, w: m.sheet.w, h: m.sheet.h, mdW: m.sheet.mdW,
          points: m.sheet.points, heading: m.sheet.heading, scale: m.sheet.scale, pxPerIn: m.sheet.pxPerIn, planBlob: blob("plan.jpg"), planMdBlob: blob("plan-md.jpg"), thumbBlob: blob("thumb.jpg"), created: Date.now() });
        else {
          const ids = new Set(existing.points.map((p) => p.id));
          const add = m.sheet.points.filter((p) => !ids.has(p.id));
          if (add.length) { await Store.updateSheet(sid, { points: [...existing.points, ...add], editedAt: Date.now() }); Shared.schedule(pid); }
        }
      } else if (!(await Store.sheet(sid))) throw new Error("This walk is for a sample drawing that isn't in this version of the app.");
      else pid = (await Store.sheet(sid)).projectId;
      let wid = m.walk.id;
      const prior = await Store.walk(wid);
      if (prior && prior.sample) wid = Store.uid();
      else if (prior && opts.remoteItemId) { // already on this phone (probably walked here): just link it to the OneDrive copy
        const cur = await Store._get("walks", wid); await Store._put("walks", { ...cur, remoteItemIds: [...new Set([...(cur.remoteItemIds || []), opts.remoteItemId])] });
        if (t) t.remove(); toast("That walk is already on this phone"); go(`#/p/${pid}/s/${sid}?w=${wid}`); route(); return;
      }
      else if (prior && !(await ask("Replace the copy of this walk on this phone?", "Replace", false, `${fmtDate(m.walk.date)} on ${m.sheet.number}`))) { if (t) t.remove(); return; }
      await Store.saveWalk({ id: wid, sheetId: sid, date: m.walk.date, startedAt: m.walk.startedAt, endedAt: m.walk.endedAt, status: "done", mode: m.walk.mode || "360", taps: m.walk.taps, log: m.walk.log, cursor: 0, heading: m.walk.heading || { mode: "travel", offset: 0 },
        ...(opts.remoteItemId ? { remoteItemIds: [opts.remoteItemId] } : {}), by: m.walk.by || undefined, pointsAt: m.walk.pointsAt || undefined, rec: m.walk.rec || undefined, video: m.walk.video || undefined,
        anchors: m.walk.anchors || undefined, steps: m.walk.steps || undefined, gyro: m.walk.gyro || undefined, orient: m.walk.orient || undefined, compass: m.walk.compass || undefined, accel: m.walk.accel || undefined }, true);
      if (prior && !prior.sample) for (const s of await Store.rawShots(wid)) await Store._del("shots", s.id);
      const res = await Store.replaceShots(wid, m.shots.map((s) => ({ id: s.id + (prior && prior.sample ? "-c" : ""), pointId: s.pointId, kind: s.kind || "360", w: s.w || undefined, h: s.h || undefined, takenAt: s.takenAt, name: s.name, align: s.align,
        ...(s.x != null ? { x: s.x, y: s.y, seq: s.seq } : {}), ...(s.src ? { src: s.src } : {}), ...(s.hidden ? { hidden: true } : {}), ...(s.moved ? { moved: true } : {}),
        blob: blob(s.file), previewBlob: blob(s.preview),
        // X4 originals stay in the walk file (OneDrive) — don't fill this phone with them; small phone-photo originals come along
        ...(s.original && z.get(s.original.file) && (s.kind || "360") === "photo" ? { originalBlob: blob(s.original.file, s.original.type), originalName: s.original.name, originalType: s.original.type, originalSize: s.original.size } : {}) })));
      await Store.markExported(wid, !!m.includesOriginals); // it came from the backup file, so it's backed up
      if (t) t.remove();
      toast(`Walk added: ${m.sheet.number} · ${fmtDate(m.walk.date)} · ${m.shots.length} photos${res && res.droppedOriginals ? " (phone storage is full — originals not kept)" : ""}`, 4500);
      go(`#/p/${pid}/s/${sid}?w=${wid}`); route();
    }
  }
  function teamWalksDialog(ctx, list) {
    const s = sheetModal(`<h2>Team walks in OneDrive</h2>
      <p class="card-meta" style="margin:-6px 0 10px">${esc(ctx.sheet.number)} walks in the job folder that aren't on this phone. Tap one to view it — only the viewing copies download.</p>
      <div class="jf-list">${list.map((it, i) => `<button class="jf-item" data-i="${i}">${I.walk}<div class="grow"><b>${fmtDate(it.date)}</b><small>${it.by ? `Saved by ${esc(it.by)} · ` : ""}${MB(it.size || 0)}${it.withOriginals ? " (with originals)" : ""}</small></div><span class="chev">${I.chev}</span></button>`).join("")}</div>
      <button class="btn" style="width:100%;margin-top:10px" data-close>Close</button>`, "Team walks");
    s.querySelectorAll(".jf-item").forEach((b) => (b.onclick = () => { s.remove(); openRemoteWalk(ctx.project, list[+b.dataset.i]); }));
  }
  /** A teammate's walk in the job folder → download only what's needed to view it (originals stay in OneDrive). */
  async function openRemoteWalk(p, it) {
    const m = sheetModal(`<h2>Walk in OneDrive</h2>
      <p class="card-meta" style="margin:-6px 0 8px">${esc(it.sheetNumber)} · ${fmtDate(it.date)}${it.by ? ` · saved by ${esc(it.by)}` : ""}</p>
      <p class="card-meta" id="rwMsg">Reading the walk file…</p><div class="progress" id="rwBar" hidden><i></i></div>
      <div class="btn-row" style="flex-direction:column" id="rwBtns"></div>
      <button class="btn" style="width:100%;margin-top:8px" data-close>Cancel</button>`, "Team walk");
    const msg = m.querySelector("#rwMsg"), bar = m.querySelector("#rwBar"), btns = m.querySelector("#rwBtns");
    try {
      const rz = await MS.remoteZip(p.oneDrive.driveId, it.id);
      const man = JSON.parse(await (await rz.get(["walk.json"])).get("walk.json").text());
      if (man.format !== "pcm-sitewalk-walk") throw new Error("That file isn't a SiteWalk walk.");
      const need = ["walk.json", ...man.shots.flatMap((x) => [x.file, x.preview])];
      const sh = await Store.rawSheet(man.sheet.id);
      if (!sh || sh.deleted) need.push("plan.jpg", "plan-md.jpg", "thumb.jpg");
      const bytes = need.reduce((a, n) => a + rz.sizeOf(n), 0);
      const orig = man.shots.reduce((a, x) => a + (x.original ? rz.sizeOf(x.original.file) : 0), 0);
      msg.innerHTML = `${man.shots.length} photo${man.shots.length === 1 ? "" : "s"} · <b>${MB(bytes)}</b> to download for viewing.${orig ? ` The full-size originals (${MB(orig)}) stay in OneDrive.` : ""}`;
      btns.innerHTML = `<button class="btn primary big-btn" id="rwGo">${I.dl} Download to view</button>`;
      btns.querySelector("#rwGo").onclick = async () => {
        btns.innerHTML = ""; bar.hidden = false;
        try {
          const z = await rz.get(need, (d, n) => { bar.firstElementChild.style.width = (d / n * 100) + "%"; msg.textContent = `Downloading ${MB(d)} of ${MB(n)}…`; });
          m.remove();
          await importWalkZip(z, { remoteItemId: it.id, remoteName: it.name });
        } catch (e) { if (!/Signing in/.test(e.message || "")) { msg.innerHTML = `<b style="color:var(--danger)">Didn't download:</b> ${esc(e.message || e)}`; bar.hidden = true; } }
      };
    } catch (e) { if (!/Signing in/.test(e.message || "")) msg.innerHTML = `<b style="color:var(--danger)">Couldn't read it:</b> ${esc(e.message || e)}`; }
  }

  // ---------- HOW IT WORKS ----------
  function howArt(n, cls) {
    const navy = "#0e4b8d", or = "#f26b1d";
    if (n === 0) return `<svg class="${cls || ""}" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="rgba(255,255,255,.12)"/><circle cx="32" cy="22" r="9" fill="none" stroke="#fff" stroke-width="3"/><path d="M32 31v20M24 51h16" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="32" cy="22" r="3" fill="${or}"/></svg>`;
    const plan = `<rect x="40" y="24" width="240" height="152" rx="6" fill="#fff" stroke="#c3ccd8" stroke-width="2"/><g stroke="#9aa5b3" stroke-width="2" fill="none"><rect x="56" y="40" width="208" height="120"/><path d="M56 96h208M56 110h208M110 40v56M170 40v56M210 110v50"/></g><rect x="56" y="99" width="208" height="8" fill="#bcd6ff"/>`;
    const P = [[76, 140], [80, 103], [130, 103], [180, 103], [230, 103], [244, 70]];
    if (n === 1) return `<svg viewBox="0 0 320 200"><rect width="320" height="200" fill="#eef2f7"/>${plan}
      <path d="M${P.map((p) => p.join(",")).join(" L")}" fill="none" stroke="${or}" stroke-width="3" stroke-dasharray="1 7" stroke-linecap="round"/>
      ${P.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="7" fill="${navy}" stroke="#fff" stroke-width="2"/><rect x="${x + 9}" y="${y - 21}" width="34" height="15" rx="4" fill="#13171c"/><text x="${x + 26}" y="${y - 10}" font-size="10" font-weight="800" text-anchor="middle" fill="#fff" font-family="system-ui">L1-0${i + 1}</text>`).join("")}</svg>`;
    if (n === 2) return `<svg viewBox="0 0 320 200"><rect width="320" height="200" fill="#eef2f7"/>
      <rect x="58" y="14" width="110" height="176" rx="16" fill="#1b2430"/><rect x="65" y="28" width="96" height="148" rx="6" fill="#fff"/>
      <g stroke="#c3ccd8" stroke-width="1.5" fill="none"><rect x="72" y="36" width="82" height="70"/><path d="M72 70h82M110 36v34"/></g>
      <circle cx="118" cy="84" r="8" fill="${or}" stroke="#fff" stroke-width="2"/><rect x="72" y="118" width="82" height="40" rx="8" fill="${or}"/><text x="113" y="142" font-size="12" font-weight="800" text-anchor="middle" fill="#fff" font-family="system-ui">I'm at L1-03</text>
      <g transform="translate(206 40)"><rect x="18" y="0" width="34" height="100" rx="14" fill="#222"/><circle cx="35" cy="26" r="11" fill="#3a3f47"/><circle cx="35" cy="26" r="6" fill="#7fb3ff"/><rect x="31" y="100" width="8" height="56" fill="#555"/><circle cx="35" cy="66" r="6" fill="${or}"/></g>
      <path d="M176 120 h20" stroke="${navy}" stroke-width="3" stroke-dasharray="3 4"/><text x="186" y="112" font-size="11" font-weight="800" text-anchor="middle" fill="${navy}" font-family="system-ui">then</text></svg>`;
    return `<svg viewBox="0 0 320 200"><rect width="320" height="200" fill="#eef2f7"/>${plan}
      ${P.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7" fill="${navy}" stroke="#fff" stroke-width="2"/><path d="M${x - 3},${y} l2,2.4 l4.5,-4.8" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`).join("")}
      <path d="M180 103 L166 72 A34 34 0 0 1 194 72 Z" fill="${or}" opacity=".55"/><circle cx="180" cy="103" r="9" fill="${or}" stroke="#fff" stroke-width="3"/>
      <g transform="translate(236 136)"><rect width="66" height="44" rx="6" fill="#26364a"/><path d="M6 36 L22 20 L32 28 L46 14 L60 30 V38 H6z" fill="#8fb3dd"/></g></svg>`;
  }
  async function howPage() {
    const first = (await Store.projects()).find((p) => p.sample);
    const fs = first ? (await Store.sheets(first.id))[0] : null;
    shell(`
      <h1 class="page-title">How it works</h1>
      <p class="page-sub">Fixed capture points on your drawing. Exact placement, same spot every walk.</p>
      <div class="steps">
        <div class="card step"><div class="art">${howArt(1)}</div><h3><span class="step-num">1</span>Drop capture points (once)</h3>
          <p>Add the drawing and tap where photos should be taken: L1-01, L1-02… in walking order. Put one at every turn and doorway. Teammates who join the job get the same ones.</p>
          <p style="margin-top:8px"><b>Rooms you walk into and back out of:</b> tap the capture point in the doorway and mark it <b>Doorway</b>. On the walk, the app reminds you to tap it again on the way out, so the photos in between go through the door, not the wall.</p></div>
        <div class="card step"><div class="art">${howArt(2)}</div><h3><span class="step-num">2</span>Walk: record, tap as you pass</h3>
          <p>Start a <b>360 video walk</b>, press record on the X4 (timelapse) and tap <b>“Camera is recording.”</b> Tap <b>“I'm at L1-07”</b> as you pass each capture point — no stopping. Works with no signal.</p>
          <p style="margin-top:8px"><b>No 360 camera?</b> Pick <b>iPhone photos</b>: your phone's camera opens at each capture point and the photo is saved there instantly.</p></div>
        <div class="card step"><div class="art">${howArt(3)}</div><h3><span class="step-num">3</span>Pick the video — photos land on the drawing</h3>
          <p>Export the video from the Insta360 app, tap <b>Import video</b> and pick it. You get a 360 at every capture point plus frames along your route.</p>
          <p style="margin-top:8px"><b>Saved to OneDrive by itself:</b> once you're signed in and the job folder is set, the finished walk saves to the job's folder automatically. The cloud light at the top shows if anything isn't saved yet.</p></div>
      </div>
      <div class="notice blue" style="margin-top:18px">The sample jobs already have walks so you can see the result. To try it for real, create a project, add a drawing and drop a few capture points.</div>
      <div class="btn-row" style="margin-top:18px">${fs ? `<a class="btn primary" href="#/p/${first.id}/s/${fs.id}">Open a sample drawing</a>` : ""}<a class="btn" href="#/">All projects</a></div>
    `, { back: "#/" });
  }

  // ---------- ABOUT ----------
  async function aboutPage() {
    shell(`
      <div class="about-logo" role="img" aria-label="${esc(CFG.companyName)} logo"></div>
      <h1 class="page-title" style="text-align:center">${esc(CFG.productName)}</h1>
      <p class="page-sub" style="text-align:center">Version ${esc(CFG.version)}</p>
      <div class="prose">
        <p>360° photos at fixed capture points on your drawings: walk the job, and every photo lands on the drawing. Compare any capture point across dates.</p>
        <p>Your own jobs are real data, saved to each job's OneDrive folder. The sample jobs are fictional.</p>
        <p><a class="btn" href="#/settings">${I.info} Settings</a> <a class="btn" href="#/how">${I.steps} How it works</a></p>
        <h3>Field tips</h3>
        <ul><li>iPhone: add this app to your Home Screen and always open it from there.</li><li>Don't delete the Home Screen icon to update — that erases the walks saved on this phone. The app updates itself.</li><li>If the screen locks mid-walk, just reopen the app — the walk resumes where you left off.</li></ul>
        <h3>Open-source components</h3>
        <p style="color:var(--text-muted);font-size:14px">Pannellum 360 viewer (MIT) · PDF.js (Apache-2.0) · MSAL (MIT)</p>
      </div>`, { back: "#/" });
  }

  // ---------- SETTINGS ----------
  async function settingsPage() {
    let usage = "";
    try { if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); usage = `${(e.usage / 1e6).toFixed(0)} MB used on this phone`; } } catch (e) {}
    shell(`
      <h1 class="page-title">Settings</h1>
      <div class="prose">
        <h3>Microsoft OneDrive</h3>
        ${await msSection()}
        <h3>Saving to OneDrive</h3>
        <label class="check-row"><input type="checkbox" id="autoUp" ${Store.autoUpload() ? "checked" : ""}><span><b>Save finished walks automatically</b><small>When you're signed in to Microsoft and the job folder is set, each finished walk saves to the job folder by itself (and tries again later if there's no signal). Turn off to only save by hand, e.g. to save cellular data.</small></span></label>
        <h3>Full-size originals</h3>
        <label class="check-row"><input type="checkbox" id="keepOrig" ${Store.keepOriginals() ? "checked" : ""}><span><b>Keep full-size originals</b><small>Off by default: the app keeps viewing copies only (4096×2048 for 360s), which keeps phones and OneDrive small. Turn on to also keep the untouched camera file in the walk saved to OneDrive (about 25–30 MB per X4 photo). The originals are always still on the camera's memory card.</small></span></label>
        <h3>App version</h3>
        <p>Version ${esc(CFG.version)} · <button class="linkish" id="updBtn">Check for updates</button></p>
        <p class="card-meta">The app updates itself when it opens. Don't delete the Home Screen icon to update — that erases the walks saved on this phone.</p>
        <h3>This phone</h3>
        ${usage ? `<p class="card-meta">${usage}</p>` : ""}
        <p class="card-meta">Once a walk is saved to OneDrive, you can free up space from its drawing's ⋯ menu.</p>
        <p><button class="btn danger" id="wipe">${I.trash} Delete all my projects from this phone</button></p>
      </div>`, { back: "#/" });
    msWire();
    document.getElementById("updBtn").onclick = async (e) => {
      const b = e.target; b.disabled = true; b.textContent = "Checking…";
      try {
        const txt = await (await fetch("config.js?check=" + Date.now(), { cache: "no-store" })).text();
        const latest = (/version:\s*"([^"]+)"/.exec(txt) || [])[1];
        const reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
        if (reg) await reg.update().catch(() => {});
        if (latest && latest !== CFG.version) { b.textContent = `Updating to ${latest}…`; setTimeout(() => location.reload(), 800); }
        else { b.disabled = false; b.textContent = "Check for updates"; toast(latest ? `You have the latest version (${latest})` : "Couldn't check — no signal?"); }
      } catch (err) { b.disabled = false; b.textContent = "Check for updates"; toast("Couldn't check — no signal?"); }
    };
    document.getElementById("autoUp").onchange = (e) => { Store.setAutoUpload(e.target.checked); toast(e.target.checked ? "Finished walks will save to OneDrive by themselves" : "Walks save to OneDrive only when you tap Save"); if (e.target.checked) autoUpload(); else updateLight(); };
    document.getElementById("keepOrig").onchange = (e) => { Store.setKeepOriginals(e.target.checked); toast(e.target.checked ? "Full-size originals will be kept" : "New photos won't keep full-size originals"); };
    document.getElementById("wipe").onclick = async () => { if (await ask("Delete all your projects from this phone?", "Delete everything", true, "Sample jobs stay. Walks already saved to OneDrive are not affected.")) { await Store.clearAll(); toast("Deleted from this phone"); go("#/"); } };
  }

  function notFound() {
    shell(`<div class="empty"><div class="big">Not found</div>That page doesn't exist (it may have been deleted).<div style="margin-top:14px"><a class="btn" href="#/">Back to projects</a></div></div>`);
  }

  // ---------- router ----------
  // One screen draw at a time: if another is asked for while one is running, it runs right after —
  // so the screen you end up on is always the last one asked for (no older screen painting over a newer one).
  let routing = null, routeAgain = false;
  function route() {
    if (routing) { routeAgain = true; return routing; }
    routing = (async () => { try { do { routeAgain = false; await routeOnce(); } while (routeAgain); } finally { routing = null; } })();
    return routing;
  }
  async function routeOnce() {
    document.querySelectorAll(".scrim").forEach((x) => x.remove()); // never leave a dialog over the next screen
    if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
    const h = (location.hash || "#/").split("?")[0];
    const p = h.replace(/^#\/?/, "").split("/").filter(Boolean);
    try {
      if (!p.length) return await home();
      if (p[0] === "how") return await howPage();
      if (p[0] === "about") return await aboutPage();
      if (p[0] === "settings") return await settingsPage();
      if (p[0] === "p" && p[1]) {
        if (p.length === 2) return await projectPage(p[1]);
        if (p[2] === "s" && p[3]) {
          const [pid, sid] = [p[1], p[3]];
          if (!p[4]) return await sheetPage(pid, sid);
          if (p[4] === "edit") return await editPage(pid, sid);
          if (p[4] === "walk") return await capturePage(pid, sid, p[5]);
          if (p[4] === "import") return await importPage(pid, sid, p[5]);
          if (p[4] === "v") return await viewerPage(pid, sid, p[5], p[6]);
          if (p[4] === "compare") return await comparePage(pid, sid);
        }
      }
      notFound();
    } catch (e) {
      console.error(e);
      shell(`<div class="empty"><div class="big">Something went wrong</div>${esc(e.message || e)}<div style="margin-top:14px"><a class="btn" href="#/">Back to projects</a></div></div>`);
    } finally { paintLight(); lightSoon(); } // the save-status light on every screen
  }
  /** Re-draw the current screen after background work — and if the person moved to another screen meanwhile, draw that one last. */
  async function refreshScreen(onlyIf) {
    if (onlyIf && (location.hash || "#/").split("?")[0] !== onlyIf) return; // the person already moved on: nothing to refresh
    const h0 = location.hash; await route(); if (location.hash !== h0) await route();
  }
  window.SiteWalk = { route, importWalkFile };

  async function boot() {
    if (CFG.instance) document.body.classList.add("inst-test"); // the test copy says so on every screen
    try { await Store.init(); }
    catch (e) { $app.innerHTML = `<div class="empty" style="padding-top:80px"><div class="big">Can't load the app data</div>Check your connection and reload.</div>`; return; }
    if (!Store.ok) toast(Store.error || "On-device storage is unavailable — only sample projects will work.", 5000);
    window.addEventListener("hashchange", route);
    document.addEventListener("click", (e) => { if (e.target.closest(".save-light")) lightPanel(); });
    window.addEventListener("unhandledrejection", (e) => { const m = (e.reason && (e.reason.message || String(e.reason))) || ""; if (m && !/Signing in|AbortError: The play|play\(\) request/i.test(m)) toast("Something didn't work: " + m, 6000); });
    const resume = await MS.init().catch((e) => { toast("Microsoft sign-in didn't finish: " + (e.message || e), 6000); return null; });
    if (resume && resume.action === "backup") location.replace(`#/p/${resume.pid}/s/${resume.sid}?w=${resume.wid}&backup=1`);
    if (resume && resume.action === "jobfolder") location.replace(`#/p/${resume.pid}?jobfolder=1`);
    if (MS.lastError) toast("Microsoft sign-in: " + MS.lastError, 6000);
    Shared.onChange((pid, what) => { if (what === "error" && Shared.lastError) { toast("Team setup not updated yet: " + Shared.lastError + " — will retry.", 5000); Shared.lastError = ""; } });
    window.addEventListener("online", async () => { for (const p of await Store.projects()) if (p.shared && p.shared.dirty) Shared.schedule(p.id, 500); setTimeout(autoUpload, 2000); });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") setTimeout(autoUpload, 2500); });
    $app.classList.add("app-in"); // first screen fades in (once; later screens switch instantly)
    await route();
    setTimeout(() => $app.classList.remove("app-in"), 700);
    setTimeout(autoUpload, 3000); // anything finished but not backed up yet
    if ("serviceWorker" in navigator && location.protocol !== "file:" && !EMBEDDED) {
      // a new version finished downloading in the background → switch to it now (not in the middle of a walk or an import)
      // Never pull the screen out from under a tap: switch only if nothing has been touched since the app opened or came
      // back to the front, otherwise the next time it goes to the background (invisible). Not during a walk/import/edit.
      const hadController = !!navigator.serviceWorker.controller;
      let reloaded = false, pending = false, touched = false;
      document.addEventListener("pointerdown", () => { touched = true; }, true);
      const busy = () => /\/(walk|import|edit)\//.test((location.hash || "") + "/") || !!document.querySelector(".scrim, .markup");
      const switchNow = () => { if (reloaded) return; reloaded = true; location.reload(); };
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!hadController || reloaded) return;
        if (busy()) { toast("App updated — it'll switch to the new version next time you open it.", 4000); return; }
        if (document.visibilityState === "hidden" || !touched) switchNow(); else pending = true;
      });
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") { if (pending && !busy()) switchNow(); }
        else touched = false; // back at the front: a fresh start until the next tap
      });
      navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((r) => {
        r.update().catch(() => {});
        // Home Screen apps are often resumed, not reopened: check for updates whenever it comes back to the front
        document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") r.update().catch(() => {}); });
      }).catch(() => {});
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }
  boot();
})();
