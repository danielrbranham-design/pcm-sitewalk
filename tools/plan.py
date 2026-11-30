"""Generate mechanical plan sheets as SVG (rasterized to PNG by rasterize.js)."""
import math
from xml.sax.saxutils import escape

import scene as S

IN = 0.0254
SW, SH = 4800, 3200
FONT = "Liberation Sans, Arial, Helvetica, sans-serif"
GREY = "#8c8c8c"


class Sheet:
    def __init__(self, sd, proj):
        self.sd = sd
        self.proj = proj
        self.s = sd["s"]
        self.ox = sd["ox"]
        self.oy = sd["oy"]
        self.out = []

    def P(self, x, y):
        return (self.ox + x * self.s, self.oy - y * self.s)

    def a(self, s):
        self.out.append(s)

    def text(self, x, y, t, size=22, anchor="middle", weight="normal", fill="#111", rot=0, family=FONT, extra=""):
        tr = f' transform="rotate({rot} {x:.1f} {y:.1f})"' if rot else ""
        self.a(f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" font-family="{family}" text-anchor="{anchor}" '
               f'font-weight="{weight}" fill="{fill}"{tr}{extra}>{escape(t)}</text>')

    def line(self, x0, y0, x1, y1, w=2, c="#111", dash=None, cap="butt"):
        d = f' stroke-dasharray="{dash}"' if dash else ""
        self.a(f'<line x1="{x0:.1f}" y1="{y0:.1f}" x2="{x1:.1f}" y2="{y1:.1f}" stroke="{c}" stroke-width="{w}"{d} stroke-linecap="{cap}"/>')

    def rect(self, x0, y0, x1, y1, fill="none", stroke="#111", w=2, extra=""):
        self.a(f'<rect x="{min(x0,x1):.1f}" y="{min(y0,y1):.1f}" width="{abs(x1-x0):.1f}" height="{abs(y1-y0):.1f}" fill="{fill}" stroke="{stroke}" stroke-width="{w}" {extra}/>')


def cloud(x0, y0, x1, y1, r=26):
    """Revision cloud path around rectangle (sheet px)."""
    pts = []
    per = 2 * ((x1 - x0) + (y1 - y0))
    n = max(8, int(per / (r * 1.6)))
    def pt(t):
        t = t % per
        if t < x1 - x0:
            return (x0 + t, y0)
        t -= x1 - x0
        if t < y1 - y0:
            return (x1, y0 + t)
        t -= y1 - y0
        if t < x1 - x0:
            return (x1 - t, y1)
        t -= x1 - x0
        return (x0, y1 - t)
    d = ""
    p0 = pt(0)
    d += f"M{p0[0]:.1f},{p0[1]:.1f} "
    for i in range(1, n + 1):
        p = pt(per * i / n)
        d += f"A{r},{r} 0 0,1 {p[0]:.1f},{p[1]:.1f} "
    return d


def draw_sheet(sd, proj, L):
    sh = Sheet(sd, proj)
    s = sh.s
    rx0, ry0, rx1, ry1 = sd["region"]
    cx0, cy1 = sh.P(rx0, ry0)
    cx1, cy0 = sh.P(rx1, ry1)
    enlarged = sd["id"] == "m201"
    lw = 1.0 if not enlarged else 1.6  # line weight multiplier
    sh.a(f'<svg xmlns="http://www.w3.org/2000/svg" width="{SW}" height="{SH}" viewBox="0 0 {SW} {SH}">')
    sh.a('<defs>')
    sh.a(f'<clipPath id="clip"><rect x="{max(cx0,70)}" y="{max(cy0,70)}" width="{min(cx1,4150)-max(cx0,70)}" height="{min(cy1,3130)-max(cy0,70)}"/></clipPath>')
    sh.a('<marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#111"/></marker>')
    sh.a('<pattern id="hatch" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="14" stroke="#bdbdbd" stroke-width="3"/></pattern>')
    sh.a('</defs>')
    sh.a(f'<rect width="{SW}" height="{SH}" fill="#ffffff"/>')
    # border
    sh.rect(40, 40, SW - 40, SH - 40, w=6)
    sh.rect(60, 60, SW - 60, SH - 60, w=2)
    sh.a('<g clip-path="url(#clip)">')
    gx, gy = L["grid"]
    bx0, by0, bx1, by1 = L["bbox"]
    # grid lines
    for lab, x in gx.items():
        if not (rx0 - 0.1 <= x <= rx1 + 0.1):
            continue
        X0, Y0 = sh.P(x, by1 + 1.8)
        X1, Y1 = sh.P(x, by0 - 1.8)
        sh.line(X0, Y0, X1, Y1, 1.6 * lw, "#777", "60 12 10 12")
    for lab, y in gy.items():
        if not (ry0 - 0.1 <= y <= ry1 + 0.1):
            continue
        X0, Y0 = sh.P(bx0 - 1.8, y)
        X1, Y1 = sh.P(bx1 + 1.8, y)
        sh.line(X0, Y0, X1, Y1, 1.6 * lw, "#777", "60 12 10 12")
    # walls (screened architectural background)
    for w in L["walls"]:
        t = w["t"]
        horiz = abs(w["y0"] - w["y1"]) < 1e-6
        a0, a1 = (w["x0"], w["x1"]) if horiz else (w["y0"], w["y1"])
        c = w["y0"] if horiz else w["x0"]
        ops = sorted(w["openings"])
        cur = a0
        segs = []
        for (o0, o1, k, sw) in ops:
            segs.append((cur, o0))
            cur = o1
            # door swing
            if k in ("door", "door2"):
                if horiz:
                    hx, hy = sh.P(o0, c)
                    r = (o1 - o0) * s
                    sgn = 1 if sw > 0 else -1
                    ex, ey = hx, hy - sgn * r
                    sh.a(f'<path d="M{hx:.1f},{hy:.1f} L{ex:.1f},{ey:.1f} A{r:.1f},{r:.1f} 0 0,{1 if sgn>0 else 0} {hx + r:.1f},{hy:.1f}" fill="none" stroke="{GREY}" stroke-width="{1.4*lw}"/>')
                else:
                    hx, hy = sh.P(c, o0)
                    r = (o1 - o0) * s
                    sh.a(f'<path d="M{hx:.1f},{hy:.1f} L{hx + r:.1f},{hy:.1f} A{r:.1f},{r:.1f} 0 0,0 {hx:.1f},{hy - r:.1f}" fill="none" stroke="{GREY}" stroke-width="{1.4*lw}"/>')
        segs.append((cur, a1))
        for (p0, p1) in segs:
            if p1 - p0 < 1e-3:
                continue
            if horiz:
                X0, Y0 = sh.P(p0, c + t / 2)
                X1, Y1 = sh.P(p1, c - t / 2)
            else:
                X0, Y0 = sh.P(c - t / 2, p1)
                X1, Y1 = sh.P(c + t / 2, p0)
            fill = "url(#hatch)" if w["kind"] in ("ext", "cmu") else "#d6d6d6"
            sh.rect(X0, Y0, X1, Y1, fill=fill, stroke="#9a9a9a", w=1.5 * lw)
    # windows on exterior walls
    for wd in L["windows"]:
        if wd.get("door"):
            continue
        if wd["side"] in ("S", "N"):
            yy = by0 - 0.15 if wd["side"] == "S" else by1 + 0.15
            X0, Y0 = sh.P(wd["c"] - wd["w"] / 2, yy + 0.15)
            X1, Y1 = sh.P(wd["c"] + wd["w"] / 2, yy - 0.15)
        else:
            xx = bx1 + 0.15 if wd["side"] == "E" else bx0 - 0.15
            X0, Y0 = sh.P(xx - 0.15, wd["c"] + wd["w"] / 2)
            X1, Y1 = sh.P(xx + 0.15, wd["c"] - wd["w"] / 2)
        sh.rect(X0, Y0, X1, Y1, fill="#ffffff", stroke="#9a9a9a", w=1.2 * lw)
        if wd["side"] in ("S", "N"):
            sh.line(X0, (Y0 + Y1) / 2, X1, (Y0 + Y1) / 2, 1.2 * lw, "#9a9a9a")
        else:
            sh.line((X0 + X1) / 2, Y0, (X0 + X1) / 2, Y1, 1.2 * lw, "#9a9a9a")
    # columns
    cs = 0.36 if not L.get("gym") else 0.42
    for yl, y in gy.items():
        for xl, x in gx.items():
            if L.get("gym") and not (x in (bx0, bx1) or y in (by0, by1)):
                continue
            X0, Y0 = sh.P(x - cs / 2, y + cs / 2)
            X1, Y1 = sh.P(x + cs / 2, y - cs / 2)
            sh.rect(X0, Y0, X1, Y1, fill="#7d7d7d", stroke="#555", w=1.5)
    # room names
    for num, name, x, y in L["rooms"]:
        if not (rx0 <= x <= rx1 and ry0 <= y <= ry1):
            continue
        X, Y = sh.P(x, y)
        fs = 30 if not enlarged else 44
        sh.text(X, Y, name, fs, fill="#7a7a7a", weight="bold")
        sh.rect(X - fs * 1.2, Y + fs * 0.45, X + fs * 1.2, Y + fs * 1.55, fill="#fff", stroke="#9a9a9a", w=1.5)
        sh.text(X, Y + fs * 1.3, num, fs * 0.82, fill="#7a7a7a")
    # --- MECHANICAL (dark) ---
    hl = []  # highlighter markups (drawn later, under linework)
    # ducts
    for du in L["ducts"]:
        w = du["w"] * IN
        pts = du["pts"]
        for (p0, p1) in zip(pts[:-1], pts[1:]):
            ax = 0 if abs(p0[1] - p1[1]) < 1e-6 else 1
            lo, hi = min(p0[ax], p1[ax]), max(p0[ax], p1[ax])
            cc = p0[1 - ax]
            if ax == 0:
                X0, Y0 = sh.P(lo, cc + w / 2)
                X1, Y1 = sh.P(hi, cc - w / 2)
            else:
                X0, Y0 = sh.P(cc - w / 2, hi)
                X1, Y1 = sh.P(cc + w / 2, lo)
            hl.append((du["kind"], X0, Y0, X1, Y1, ax))
            sh.rect(X0, Y0, X1, Y1, fill="#ffffff", stroke="#111", w=2.6 * lw)
            if du["shape"] == "round":
                # centerline for round duct
                if ax == 0:
                    sh.line(X0, (Y0 + Y1) / 2, X1, (Y0 + Y1) / 2, 1 * lw, "#111", "30 10 6 10")
                else:
                    sh.line((X0 + X1) / 2, Y0, (X0 + X1) / 2, Y1, 1 * lw, "#111", "30 10 6 10")
            # size tag
            if du["label"] and (hi - lo) > 3:
                mx, my = (X0 + X1) / 2, (Y0 + Y1) / 2
                lab = (f'{du["w"]:.0f}x{du["h"]:.0f}' if du["shape"] == "rect" else f'{du["w"]:.0f}"Ø') + f' {du["kind"]}'
                fs = 24 * lw
                tw = len(lab) * fs * 0.58
                if ax == 0:
                    sh.rect(mx - tw / 2, my - fs * 0.7, mx + tw / 2, my + fs * 0.55, fill="#fff", stroke="none", w=0)
                    sh.text(mx, my + fs * 0.35, lab, fs, weight="bold")
                else:
                    sh.rect(mx - fs * 0.7, my - tw / 2, mx + fs * 0.55, my + tw / 2, fill="#fff", stroke="none", w=0)
                    sh.text(mx + fs * 0.35, my, lab, fs, weight="bold", rot=-90)
                # flow arrow
                d = 1 if p1[ax] > p0[ax] else -1
                if ax == 0:
                    ax0 = mx + d * (tw / 2 + 30)
                    sh.a(f'<line x1="{ax0:.1f}" y1="{my:.1f}" x2="{ax0 + d*60:.1f}" y2="{my:.1f}" stroke="#111" stroke-width="{2*lw}" marker-end="url(#arr)"/>')
                else:
                    ay0 = my - d * (tw / 2 + 30)
                    sh.a(f'<line x1="{mx:.1f}" y1="{ay0:.1f}" x2="{mx:.1f}" y2="{ay0 - d*60:.1f}" stroke="#111" stroke-width="{2*lw}" marker-end="url(#arr)"/>')
    # VAV boxes, flex + diffusers
    for v in L["vavs"]:
        X0, Y0 = sh.P(v["x"] - 0.28, v["y"] + 0.45)
        X1, Y1 = sh.P(v["x"] + 0.28, v["y"] - 0.45)
        sh.rect(X0, Y0, X1, Y1, fill="#fff", stroke="#111", w=3)
        sh.line(X0, Y0, X1, Y1, 1.5, "#111")
        X, Y = sh.P(v["x"] + 0.9, v["y"])
        sh.rect(X - 5, Y - 26, X + 170, Y + 14, fill="#fff", stroke="#111", w=2, extra='rx="18"')
        sh.text(X + 82, Y + 4, v["tag"], 22, weight="bold")
        sh.line(X - 5, Y - 6, (X0 + X1) / 2 + 20, (Y0 + Y1) / 2, 1.5)
    for df in L["diffusers"]:
        X, Y = sh.P(df["x"], df["y"])
        r = 0.3 * s
        sh.rect(X - r, Y - r, X + r, Y + r, fill="#fff", stroke="#111", w=2)
        sh.line(X - r, Y - r, X + r, Y + r, 1.5)
        sh.line(X - r, Y + r, X + r, Y - r, 1.5)
        v = next((v for v in L["vavs"] if v["tag"] == df["vav"]), None)
        if v:
            vx, vy = sh.P(v["x"], v["y"] - 0.45 if df["y"] < v["y"] else v["y"] + 0.45)
            mx = (vx + X) / 2
            sh.a(f'<path d="M{vx:.1f},{vy:.1f} C{vx:.1f},{(vy+Y)/2:.1f} {X:.1f},{(vy+Y)/2:.1f} {X:.1f},{Y - (r if Y > vy else -r):.1f}" fill="none" stroke="#111" stroke-width="2" stroke-dasharray="14 6"/>')
        sh.text(X + r + 8, Y - r + 4, "S-1", 18, anchor="start")
        sh.text(X + r + 8, Y - r + 24, "180", 18, anchor="start")
    # pipes
    pc = {"HWS": "HWS", "HWR": "HWR", "SPK": "SPK", "G": "G", "FLUE": "FLUE"}
    for pp in L["pipes"]:
        if pp["svc"] == "SPK":
            continue  # by others (fire protection)
        pts = pp["pts"]
        for (p0, p1) in zip(pts[:-1], pts[1:]):
            if abs(p0[0] - p1[0]) < 1e-6 and abs(p0[1] - p1[1]) < 1e-6:
                # riser symbol
                X, Y = sh.P(p0[0], p0[1])
                sh.a(f'<circle cx="{X:.1f}" cy="{Y:.1f}" r="{9*lw:.1f}" fill="#fff" stroke="#111" stroke-width="{2*lw}"/>')
                continue
            X0, Y0 = sh.P(p0[0], p0[1])
            X1, Y1 = sh.P(p1[0], p1[1])
            dash = "40 10" if pp["svc"] == "HWR" else ("8 8" if pp["svc"] == "G" else None)
            sh.line(X0, Y0, X1, Y1, 3 * lw, "#111", dash)
            hl.append(("PIPE" if pp["svc"] in ("HWS", "HWR") else pp["svc"], X0, Y0, X1, Y1, None))
            if pp["label"] and math.hypot(X1 - X0, Y1 - Y0) > 400:
                n = int(math.hypot(X1 - X0, Y1 - Y0) / 700) + 1
                for k in range(n):
                    t = (k + 0.5) / n
                    mx, my = X0 + (X1 - X0) * t, Y0 + (Y1 - Y0) * t
                    lab = f'{pp["dia"]:g}" {pc[pp["svc"]]}'
                    fs = 20 * lw
                    tw = len(lab) * fs * 0.56
                    if abs(Y1 - Y0) < 1:
                        sh.rect(mx - tw / 2, my - fs * 0.6, mx + tw / 2, my + fs * 0.6, fill="#fff", stroke="none", w=0)
                        sh.text(mx, my + fs * 0.35, lab, fs)
                    else:
                        sh.rect(mx - fs * 0.6, my - tw / 2, mx + fs * 0.6, my + tw / 2, fill="#fff", stroke="none", w=0)
                        sh.text(mx + fs * 0.35, my, lab, fs, rot=-90)
    # equipment
    for e in L["equip"]:
        x0, y0, x1, y1 = e["box"]
        X0, Y0 = sh.P(x0, y1)
        X1, Y1 = sh.P(x1, y0)
        dash = ' stroke-dasharray="20 10"' if e["z0"] > L["H"] else ""
        if e["shape"] == "vcyl":
            r = (X1 - X0) / 2
            sh.a(f'<circle cx="{(X0+X1)/2:.1f}" cy="{(Y0+Y1)/2:.1f}" r="{r:.1f}" fill="#fff" stroke="#111" stroke-width="{4*lw}"/>')
        else:
            sh.a(f'<rect x="{X0:.1f}" y="{Y0:.1f}" width="{X1-X0:.1f}" height="{Y1-Y0:.1f}" fill="#fff" stroke="#111" stroke-width="{4*lw}"{dash}/>')
            sh.line(X0, Y0, X1, Y1, 1.2 * lw, "#111")
            sh.line(X0, Y1, X1, Y0, 1.2 * lw, "#111")
        fs = (30 if not enlarged else 40)
        tx, ty = (X0 + X1) / 2, (Y0 + Y1) / 2
        tw = len(e["tag"]) * fs * 0.62 + 30
        sh.a(f'<rect x="{tx-tw/2:.1f}" y="{ty-fs*0.8:.1f}" width="{tw:.1f}" height="{fs*1.5:.1f}" rx="{fs*0.4:.1f}" fill="#fff" stroke="#111" stroke-width="2.5"/>')
        sh.text(tx, ty + fs * 0.32, e["tag"], fs, weight="bold")
    sh.a('</g>')  # end clip
    # highlighter markups (colored, translucent) - inserted under linework by putting at start of mech group? draw multiply on top
    sh.a('<g style="mix-blend-mode:multiply" opacity="0.55" clip-path="url(#clip)">')
    for kind, X0, Y0, X1, Y1, ax in hl:
        colr = {"SA": "#2f8cff", "RA": "#25b45a", "OA": "#a05bd6", "PIPE": "#ff3b6b", "G": "#e2b400", "FLUE": "#999"}.get(kind, "#999")
        if ax is None:
            sh.line(X0, Y0, X1, Y1, 16 * lw, colr, cap="round")
        else:
            pad = 4
            sh.rect(min(X0, X1) - pad, min(Y0, Y1) - pad, max(X0, X1) + pad, max(Y0, Y1) + pad, fill=colr, stroke="none", w=0)
    sh.a('</g>')
    # grid bubbles (outside clip region check)
    br = 40 if not enlarged else 50
    for lab, x in gx.items():
        if not (rx0 - 0.1 <= x <= rx1 + 0.1):
            continue
        for yy in ((by1 + 1.8, -1), (by0 - 1.8, 1)) if not enlarged else ((min(by1 + 1.2, ry1 - 0.4), -1),):
            X, Y = sh.P(x, yy[0])
            Y += yy[1] * -br
            if 70 < Y < 3130:
                sh.a(f'<circle cx="{X:.1f}" cy="{Y:.1f}" r="{br}" fill="#fff" stroke="#111" stroke-width="3"/>')
                sh.text(X, Y + br * 0.38, lab, br * 1.05, weight="bold")
    for lab, y in gy.items():
        if not (ry0 - 0.1 <= y <= ry1 + 0.1):
            continue
        for xx in ((bx0 - 1.8, 1), (bx1 + 1.8, -1)) if not enlarged else ((max(bx0, rx0 + 0.6), 1),):
            X, Y = sh.P(xx[0], y)
            X -= xx[1] * br
            if 70 < X < 4150:
                sh.a(f'<circle cx="{X:.1f}" cy="{Y:.1f}" r="{br}" fill="#fff" stroke="#111" stroke-width="3"/>')
                sh.text(X, Y + br * 0.38, lab, br * 1.05, weight="bold")
    # markups: revision clouds + RFI
    marks = MARKUPS.get(sd["id"], [])
    for mk in marks:
        X0, Y0 = sh.P(mk["r"][0], mk["r"][3])
        X1, Y1 = sh.P(mk["r"][2], mk["r"][1])
        sh.a(f'<path d="{cloud(X0, Y0, X1, Y1, 22 if not enlarged else 30)}" fill="none" stroke="#e0201b" stroke-width="5"/>')
        tx, ty = X1 + 20, Y0 - 20
        if mk.get("delta"):
            sh.a(f'<path d="M{tx:.1f},{ty+30:.1f} L{tx+34:.1f},{ty-30:.1f} L{tx+68:.1f},{ty+30:.1f} z" fill="#fff" stroke="#e0201b" stroke-width="4"/>')
            sh.text(tx + 34, ty + 22, mk["delta"], 32, weight="bold", fill="#e0201b")
        if mk.get("note"):
            lines = mk["note"].split("|")
            for i, ln in enumerate(lines):
                sh.text(tx + 80, ty + 8 + i * 34, ln, 28, anchor="start", weight="bold", fill="#e0201b")
    # keynotes
    for kn in KEYNOTES.get(sd["id"], []):
        X, Y = sh.P(kn[1], kn[2])
        r = 26
        pts = " ".join(f"{X + r*math.cos(math.radians(60*i)):.1f},{Y + r*math.sin(math.radians(60*i)):.1f}" for i in range(6))
        sh.a(f'<polygon points="{pts}" fill="#fff" stroke="#111" stroke-width="2.5"/>')
        sh.text(X, Y + 9, str(kn[0]), 26, weight="bold")
    # drawing title + north arrow + scale
    tx, ty = (130, 2860) if not enlarged else (130, 3060)
    if sd["id"] == "m101g":
        tx, ty = 130, 3050
    sh.a(f'<circle cx="{tx+50}" cy="{ty}" r="50" fill="#fff" stroke="#111" stroke-width="4"/>')
    sh.line(tx, ty, tx + 100, ty, 3)
    sh.text(tx + 50, ty - 12, "1", 34, weight="bold")
    sh.text(tx + 50, ty + 38, sd["number"], 22)
    title = sd["title"].upper()
    sh.text(tx + 130, ty - 6, title, 50, anchor="start", weight="bold")
    sh.line(tx + 130, ty + 10, tx + 130 + len(title) * 30, ty + 10, 5)
    scale = 'SCALE: 1/8" = 1\'-0"' if not enlarged else 'SCALE: 1/4" = 1\'-0"'
    if sd["id"] == "m101g":
        scale = 'SCALE: 3/16" = 1\'-0"'
    sh.text(tx + 130, ty + 50, scale, 28, anchor="start")
    # north arrow
    nx_, ny_ = tx + 130 + len(title) * 30 + 140, ty - 10
    sh.a(f'<circle cx="{nx_}" cy="{ny_}" r="58" fill="#fff" stroke="#111" stroke-width="3"/>')
    sh.a(f'<path d="M{nx_},{ny_-56} L{nx_-26},{ny_+30} L{nx_},{ny_+14} z" fill="#111"/><path d="M{nx_},{ny_-56} L{nx_+26},{ny_+30} L{nx_},{ny_+14} z" fill="#fff" stroke="#111" stroke-width="2"/>')
    sh.text(nx_, ny_ - 66, "N", 36, weight="bold")
    # notes / schedules area
    notes_and_schedules(sh, sd, L, enlarged)
    title_block(sh, sd, proj)
    sh.a('</svg>')
    return "\n".join(sh.out)


MARKUPS = {
    "m101": [dict(r=(23.0, 7.6, 24.0, 9.9), delta="2", note="VAV-1-04 RELOCATED|PER RFI-014"),
             dict(r=(42.8, 13.5, 51.0, 20.0), delta="2", note="")],
    "m102": [dict(r=(1.8, 5.2, 18.2, 6.9), delta="1", note="16\" SPIRAL - HOLD|FOR BEAM PENETRATION")],
    "m201": [dict(r=(45.7, 14.0, 47.1, 16.8), delta="1", note="PUMP BASES PER|SUBMITTAL REV B"),
             dict(r=(47.7, 13.3, 48.7, 14.3), delta="2", note="")],
    "m101g": [dict(r=(1.5, 7.4, 6.0, 8.6), delta="1", note="FIELD VERIFY|BASKETBALL GOAL|CLEARANCE")],
}
KEYNOTES = {
    "m101": [(1, 45.9, 19.8), (2, 21.0, 11.0), (3, 6.5, 12.9), (4, 44.4, 12.6)],
    "m102": [(1, 33.6, 9.0), (2, 18.4, 6.9), (3, 3.0, 12.6)],
    "m201": [(1, 44.0, 22.8), (2, 49.9, 18.0), (3, 46.4, 17.0), (4, 48.2, 15.2), (5, 50.6, 20.9)],
    "m101g": [(1, 29.0, 9.2), (2, 2.5, 1.9), (3, 15.0, 22.8)],
}
KEYNOTE_TEXT = {
    "m101": ["SUPPLY MAIN FROM AHU-1 DISCHARGE. SEE M-201.", "TRANSITION 24x14 TO 18x12 AT GRID 4.",
             "MAINTAIN 8'-6\" A.F.F. CLEAR IN CORRIDOR.", "HW SUPPLY/RETURN TO MECH ROOM 110. SEE M-201."],
    "m102": ["SUPPLY RISER FROM SHAFT. TRANSITION TO 22\" SPIRAL.", "16\" SPIRAL DUCT, EXPOSED, PAINT READY FINISH.",
             "HW PIPING ABOVE CORRIDOR. COORDINATE WITH SPRINKLER MAIN."],
    "m201": ["AHU-1 ON 4\" HOUSEKEEPING PAD BY GC.", "HWS/HWR HEADERS AT 10'-0\" A.F.F.",
             "BASE MOUNTED PUMPS ON INERTIA BASES.", "EXPANSION TANK, PRE-CHARGE 12 PSIG.",
             "GAS TO BOILERS, PROVIDE DIRT LEG & SHUT-OFF VALVE."],
    "m101g": ["SUPPLY DUCT DROP FROM RTU-G1 ON ROOF.", "UNIT HEATER UH-1 AT 10'-0\" A.F.F. TO BOTTOM.",
              "DOORS TO EXISTING SCHOOL - KEEP CLEAR."],
}


def notes_and_schedules(sh, sd, L, enlarged):
    # area for keyed notes + schedule
    if sd["id"] in ("m101", "m102"):
        x0, y0 = 1650, 2560
        width = 2450
    elif sd["id"] == "m201":
        x0, y0 = 3000, 160
        width = 1120
    else:
        x0, y0 = 3700, 160
        width = 420
    def heading(x, y, t):
        sh.text(x, y, t, 30, anchor="start", weight="bold")
        sh.line(x, y + 8, x + len(t) * 19, y + 8, 3)
    # keyed notes
    heading(x0, y0, "KEYED NOTES")
    y = y0 + 50
    for i, t in enumerate(KEYNOTE_TEXT.get(sd["id"], []), 1):
        sh.text(x0 + 20, y, f"{i}.", 22, anchor="start", weight="bold")
        # wrap
        words, ln, lines = t.split(), "", []
        maxc = int((width - 60) / 12.5) if sd["id"] != "m101g" else 30
        for wd in words:
            if len(ln) + len(wd) + 1 > maxc:
                lines.append(ln)
                ln = wd
            else:
                ln = (ln + " " + wd).strip()
        lines.append(ln)
        for l2 in lines:
            sh.text(x0 + 55, y, l2, 22, anchor="start")
            y += 30
        y += 6
    # schedule
    rows = []
    if L["vavs"]:
        hdr = ["TAG", "MAX CFM", "MIN CFM", "INLET", "HW GPM", "SERVES"]
        for i, v in enumerate(L["vavs"]):
            mx = 400 + (i * 137) % 900
            rows.append([v["tag"], str(mx), str(int(mx * 0.3)), "8\"Ø" if mx < 700 else "10\"Ø", f"{0.8 + (i%4)*0.3:.1f}",
                         next((r[0] for r in L["rooms"] if abs(r[2] - v["x"]) < 4.3 and (r[3] < 10.8) == (v["y"] < 10.8)), "-")])
        title = "VAV BOX SCHEDULE"
    else:
        hdr = ["TAG", "DESCRIPTION", "CAPACITY", "ELEC."]
        cap = {"AHU-1": ("8,500 CFM", "460/3"), "B-1": ("750 MBH", "120/1"), "B-2": ("750 MBH", "120/1"), "P-1": ("120 GPM", "460/3"),
               "P-2": ("120 GPM", "460/3"), "ET-1": ("40 GAL", "-"), "AS-1": ("4\" CONN.", "-"), "VFD-1": ("10 HP", "460/3"),
               "VFD-2": ("10 HP", "460/3"), "CP-1": ("BAS PANEL", "120/1"), "UH-1": ("45 MBH", "120/1"), "UH-2": ("45 MBH", "120/1"),
               "RTU-G1": ("12,000 CFM", "460/3")}
        for e in L["equip"]:
            c, el = cap.get(e["tag"], ("-", "-"))
            rows.append([e["tag"], e["desc"] or "-", c, el])
        title = "EQUIPMENT SCHEDULE"
    if sd["id"] in ("m101", "m102"):
        sx, sy = x0 + 1350, y0
        colw = [200, 160, 160, 130, 130, 120]
    elif sd["id"] == "m201":
        sx, sy = x0, y + 60
        colw = [170, 380, 300, 170]
    else:
        sx, sy = x0, y + 60
        colw = [120, 300] if False else [110, 310]
        hdr = hdr[:2]
        rows = [r[:2] for r in rows]
    heading(sx, sy, title)
    rh = 38
    ty = sy + 30
    tw = sum(colw)
    sh.rect(sx, ty, sx + tw, ty + rh * (len(rows) + 1), fill="#fff", stroke="#111", w=3)
    sh.rect(sx, ty, sx + tw, ty + rh, fill="#eeeeee", stroke="#111", w=2)
    cx = sx
    for i, (h, cw) in enumerate(zip(hdr, colw)):
        sh.text(cx + cw / 2, ty + 27, h, 20, weight="bold")
        if i:
            sh.line(cx, ty, cx, ty + rh * (len(rows) + 1), 1.5)
        cx += cw
    for r, row in enumerate(rows):
        yy = ty + rh * (r + 1)
        sh.line(sx, yy, sx + tw, yy, 1.2)
        cx = sx
        for val, cw in zip(row, colw):
            sh.text(cx + cw / 2, yy + 27, val, 20)
            cx += cw
    # general notes (L1/L2)
    if sd["id"] in ("m101", "m102"):
        gx0, gy0 = 130, 2560
    else:
        return
    heading(gx0 + 1400 - 1400, gy0 + 360 - 360 + 380 - 380 + 0, "") if False else None


def title_block(sh, sd, proj):
    x0, x1 = 4180, 4740
    sh.line(x0, 60, x0, SH - 60, 4)
    cx = (x0 + x1) / 2
    y = 120
    sh.text(cx, y, "PAULSON-CHEEK", 40, weight="bold", fill="#0e4b8d")
    sh.text(cx, y + 44, "MECHANICAL", 30, weight="bold", fill="#b0875a", extra=' letter-spacing="10"')
    sh.text(cx, y + 90, "MECHANICAL CONTRACTOR", 18)
    sh.text(cx, y + 116, "COORDINATION DRAWINGS", 18)
    sh.line(x0, 280, x1, 280, 2)
    sh.text(cx, 330, "SAMPLE DATA", 34, weight="bold", fill="#e0201b")
    sh.text(cx, 368, "NOT FOR CONSTRUCTION", 22, weight="bold", fill="#e0201b")
    sh.text(cx, 398, "fictional demo project", 18, fill="#555")
    sh.line(x0, 430, x1, 430, 2)
    sh.text(x0 + 20, 475, "PROJECT", 18, anchor="start", fill="#555")
    words = proj["name"].upper().replace(" - ", " – ").split(" ")
    lines, ln = [], ""
    for w in words:
        if len(ln) + len(w) + 1 > 22:
            lines.append(ln)
            ln = w
        else:
            ln = (ln + " " + w).strip()
    lines.append(ln)
    for i, l in enumerate(lines):
        sh.text(x0 + 20, 515 + i * 38, l, 30, anchor="start", weight="bold")
    yy = 515 + len(lines) * 38 + 10
    sh.text(x0 + 20, yy, proj["address"], 18, anchor="start")
    sh.text(x0 + 20, yy + 30, f'PCM JOB # {proj["job"]}', 20, anchor="start", weight="bold")
    sh.text(x0 + 20, yy + 58, f'GC: {proj["gc"]}', 18, anchor="start")
    # key plan
    ky = 860
    sh.line(x0, ky - 40, x1, ky - 40, 2)
    sh.text(x0 + 20, ky, "KEY PLAN", 18, anchor="start", fill="#555")
    sh.rect(x0 + 60, ky + 30, x1 - 60, ky + 230, fill="#fff", stroke="#111", w=3)
    if sd["id"] == "m201":
        sh.rect(x1 - 60 - 74, ky + 30, x1 - 60, ky + 128, fill="url(#hatch)", stroke="#111", w=2)
    else:
        sh.rect(x0 + 60, ky + 30, x1 - 60, ky + 230, fill="url(#hatch)", stroke="#111", w=2)
    # revisions
    ry = 1160
    sh.line(x0, ry - 40, x1, ry - 40, 2)
    sh.text(x0 + 20, ry, "REVISIONS", 18, anchor="start", fill="#555")
    revs = [("0", "08/14/26", "ISSUED FOR COORDINATION"), ("1", "09/30/26", "SUBMITTAL COMMENTS"), ("2", "11/04/26", "RFI-014 / FIELD CHANGES")]
    for i, (n, d, t) in enumerate(revs):
        y = ry + 40 + i * 36
        sh.text(x0 + 30, y, n, 20, anchor="start", weight="bold")
        sh.text(x0 + 70, y, d, 20, anchor="start")
        sh.text(x0 + 190, y, t, 18, anchor="start")
    # stamp-ish box
    sy = 1340
    sh.line(x0, sy, x1, sy, 2)
    sh.rect(x0 + 40, sy + 40, x1 - 40, sy + 380, fill="#fafafa", stroke="#bbb", w=2, extra='stroke-dasharray="10 8"')
    sh.text(cx, sy + 200, "SAMPLE", 70, weight="bold", fill="#dddddd")
    # bottom info
    by = 2500
    sh.line(x0, by, x1, by, 2)
    info = [("DRAWN BY", "PCM VDC"), ("CHECKED", "PM"), ("DATE", "11/04/2026"), ("SCALE", "AS NOTED")]
    for i, (k, v) in enumerate(info):
        y = by + 40 + i * 44
        sh.text(x0 + 20, y, k, 18, anchor="start", fill="#555")
        sh.text(x1 - 20, y, v, 22, anchor="end", weight="bold")
    sh.line(x0, 2720, x1, 2720, 2)
    title_lines = sd["title"].upper().replace(" - ", "|").split("|")
    for i, t in enumerate(title_lines):
        sh.text(cx, 2775 + i * 40, t, 30 if len(t) < 24 else 24, weight="bold")
    sh.line(x0, 2870, x1, 2870, 2)
    sh.text(cx, 2900, "SHEET", 18, fill="#555")
    sh.text(cx, 3060, sd["number"], 120, weight="bold")
