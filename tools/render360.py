"""Procedural equirectangular 360 renderer (numpy ray caster, axis-aligned boxes + cylinders).

Image center (yaw 0) = NORTH, yaw increases clockwise (east = +90), matching the plan sheets.
"""
import math
import sys
import numpy as np
import numexpr as ne
from PIL import Image, ImageFilter

import scene as S
import textures as T

IN = 0.0254


class Prims:
    def __init__(self):
        self.p = []
        self.decals = []

    def box(self, x0, y0, z0, x1, y1, z1, mat, **kw):
        self.p.append(dict(t="box", b=(min(x0, x1), min(y0, y1), min(z0, z1), max(x0, x1), max(y0, y1), max(z0, z1)), mat=mat, **kw))

    def cyl(self, axis, c1, c2, r, s0, s1, mat, **kw):
        kw.setdefault("cap", True)
        self.p.append(dict(t="cyl", axis=axis, c1=c1, c2=c2, r=r, s0=min(s0, s1), s1=max(s0, s1), mat=mat, **kw))

    def decal(self, c, n, w, h, img, emissive=False):
        """n: '+x','-x','+y','-y'. Plane through c with that outward normal."""
        self.decals.append(dict(c=c, n=n, w=w, h=h, img=img, em=emissive))


NV = {"+x": (1, 0, 0), "-x": (-1, 0, 0), "+y": (0, 1, 0), "-y": (0, -1, 0)}


def build(L, d):
    P = Prims()
    H = L["H"]
    bx0, by0, bx1, by1 = L["bbox"]
    P.box(bx0 - 1, by0 - 1, -0.2, bx1 + 1, by1 + 1, 0.0, "floor")
    P.box(bx0 - 1, by0 - 1, H, bx1 + 1, by1 + 1, H + 0.2, "deck")
    gx, gy = L["grid"]
    gym = L.get("gym")
    # beams
    for xl, x in gx.items():
        if gym and x not in (bx0, bx1):
            continue
        P.box(x - 0.11, by0, H - 0.45, x + 0.11, by1, H, "beam")
    for yl, y in gy.items():
        if gym and y not in (by0, by1):
            pass
        P.box(bx0, y - 0.11, H - (0.45 if not gym else 0.7), bx1, y + 0.11, H, "beam")
    # columns + painted grid labels
    cs = 0.36 if not gym else 0.42
    for yl, y in gy.items():
        for xl, x in gx.items():
            perim = x in (bx0, bx1) or y in (by0, by1)
            if gym and not perim:
                continue
            P.box(x - cs / 2, y - cs / 2, 0, x + cs / 2, y + cs / 2, H, "column")
            img, w, h = T.spray(f"{yl}-{xl}", 0.32, 0.16)
            for n in ("+x", "-x", "+y", "-y"):
                v = NV[n]
                P.decal((x + v[0] * cs / 2, y + v[1] * cs / 2, 1.75), n, w, h, img)
            # grid line text up high
            img2, w2, h2 = T.spray(f"{yl}/{xl}", 0.3, 0.13, color=(30, 110, 255))
            for n in ("+x", "-x", "+y", "-y"):
                v = NV[n]
                P.decal((x + v[0] * cs / 2, y + v[1] * cs / 2, 2.6), n, w2, h2, img2)
    # walls
    for wdef in L["walls"]:
        kind = wdef["kind"]
        if kind == "part":
            mat = L["stage_walls"][min(d, len(L["stage_walls"]) - 1)]
        else:
            mat = L["stage_ext"][min(d, len(L["stage_ext"]) - 1)]
        t = wdef["t"]
        horiz = abs(wdef["y0"] - wdef["y1"]) < 1e-6
        a0, a1 = (wdef["x0"], wdef["x1"]) if horiz else (wdef["y0"], wdef["y1"])
        c = wdef["y0"] if horiz else wdef["x0"]
        ops = sorted(wdef["openings"])
        segs = []
        cur = a0
        for (s0, s1, k, _) in ops:
            segs.append((cur, s0, 0.0))
            segs.append((s0, s1, 2.2 if k in ("door", "door2") else 3.1))
            cur = s1
        segs.append((cur, a1, 0.0))
        for (s0, s1, z0) in segs:
            if s1 - s0 < 1e-3:
                continue
            if horiz:
                P.box(s0, c - t / 2, z0, s1, c + t / 2, H, mat)
            else:
                P.box(c - t / 2, s0, z0, c + t / 2, s1, H, mat)
    # windows (decals on interior face of exterior walls)
    for i, wd in enumerate(L["windows"]):
        side = wd["side"]
        zc = (wd["z0"] + wd["z1"]) / 2
        h = wd["z1"] - wd["z0"]
        img = T.window_img(wd["w"], h, door=wd.get("door", False), seed=i)
        if side == "S":
            P.decal((wd["c"], by0, zc), "+y", wd["w"], h, img, True)
        elif side == "N":
            P.decal((wd["c"], by1, zc), "-y", wd["w"], h, img, True)
        elif side == "E":
            P.decal((bx1, wd["c"], zc), "-x", wd["w"], h, img, True)
        else:
            P.decal((bx0, wd["c"], zc), "+x", wd["w"], h, img, True)
    # ducts
    for du in L["ducts"]:
        installed = d >= du["ph"]
        rods = d >= du["rods_ph"]
        if not rods:
            continue
        w = du["w"] * IN
        h = du["h"] * IN
        zb = du["zb"]
        pts = du["pts"]
        for (p0, p1) in zip(pts[:-1], pts[1:]):
            ax = 0 if abs(p0[1] - p1[1]) < 1e-6 else 1
            lo, hi = min(p0[ax], p1[ax]), max(p0[ax], p1[ax])
            cc = p0[1 - ax]
            if installed:
                if du["shape"] == "rect":
                    e = w / 2
                    if ax == 0:
                        P.box(lo, cc - w / 2, zb, hi, cc + w / 2, zb + h, "galv_x")
                    else:
                        P.box(cc - w / 2, lo, zb, cc + w / 2, hi, zb + h, "galv_y")
                else:
                    P.cyl(ax, cc, zb + w / 2, w / 2, lo, hi, "galv_round")
            # hangers
            L_ = hi - lo
            n = max(1, int(L_ / 2.4))
            ztop = zb + h if installed else zb - 0.05
            for k in range(n + 1):
                s = lo + 0.5 + k * (L_ - 1.0) / max(n, 1)
                if du["shape"] == "rect" or not installed:
                    for sgn in (-1, 1):
                        off = cc + sgn * (w / 2 + 0.04)
                        if ax == 0:
                            P.box(s - 0.007, off - 0.007, ztop, s + 0.007, off + 0.007, H, "rod")
                        else:
                            P.box(off - 0.007, s - 0.007, ztop, off + 0.007, s + 0.007, H, "rod")
                    zs = zb - 0.045 if installed else zb - 0.09
                    if ax == 0:
                        P.box(s - 0.022, cc - w / 2 - 0.08, zs, s + 0.022, cc + w / 2 + 0.08, zs + 0.042, "strut")
                    else:
                        P.box(cc - w / 2 - 0.08, s - 0.022, zs, cc + w / 2 + 0.08, s + 0.022, zs + 0.042, "strut")
                    if installed and du["shape"] == "rect":
                        # rods continue down to strut
                        for sgn in (-1, 1):
                            off = cc + sgn * (w / 2 + 0.04)
                            if ax == 0:
                                P.box(s - 0.007, off - 0.007, zs, s + 0.007, off + 0.007, zb + h, "rod")
                            else:
                                P.box(off - 0.007, s - 0.007, zs, off + 0.007, s + 0.007, zb + h, "rod")
                else:
                    if ax == 0:
                        P.box(s - 0.007, cc - 0.007, zb + w, s + 0.007, cc + 0.007, H, "rod")
                        P.box(s - 0.02, cc - w / 2 - 0.01, zb + w * 0.5, s + 0.02, cc + w / 2 + 0.01, zb + w * 0.5 + 0.03, "strut")
                    else:
                        P.box(cc - 0.007, s - 0.007, zb + w, cc + 0.007, s + 0.007, H, "rod")
            # labels
            if installed and du["label"] and du["kind"] in ("SA", "RA", "OA") and d >= 1 and L_ > 2.5:
                fdir = 1 if p1[ax] > p0[ax] else -1
                text = {"SA": "SUPPLY AIR", "RA": "RETURN AIR", "OA": "OUTSIDE AIR"}[du["kind"]]
                bg = {"SA": (20, 80, 170), "RA": (30, 130, 60), "OA": (110, 60, 160)}[du["kind"]]
                nlab = max(1, int(L_ / 6.0))
                for k in range(nlab):
                    s = lo + (k + 0.5) * L_ / nlab
                    if du["shape"] == "rect":
                        zc = zb + h / 2
                        for sgn in (-1, 1):
                            if ax == 0:
                                n = "+y" if sgn > 0 else "-y"
                                c = (s, cc + sgn * w / 2, zc)
                                right = -sgn  # viewer right along x
                            else:
                                n = "+x" if sgn > 0 else "-x"
                                c = (cc + sgn * w / 2, s, zc)
                                right = sgn
                            arrow = "→" if fdir * right > 0 else "←"
                            lab = f"{text} {arrow}" if arrow == "→" else f"{arrow} {text}"
                            img, lw, lh = T.plate([lab], 0.62, min(0.11, h * 0.6), bg=bg, fg=(255, 255, 255), border=False)
                            P.decal(c, n, lw, lh, img)
    # VAVs
    for v in L["vavs"]:
        if d < v["ph"]:
            continue
        x, y, zb = v["x"], v["y"], v["zb"]
        P.box(x - 0.28, y - 0.45, zb, x + 0.28, y + 0.45, zb + 0.42, "galv")
        P.box(x + 0.28, y - 0.17, zb + 0.04, x + 0.43, y + 0.17, zb + 0.36, "vav_ctrl")
        for sx in (-1, 1):
            for sy in (-1, 1):
                P.box(x + sx * 0.32 - 0.007, y + sy * 0.35 - 0.007, zb + 0.42, x + sx * 0.32 + 0.007, y + sy * 0.35 + 0.007, H, "rod")
        img, w, h = T.plate([v["tag"]], 0.4, 0.12)
        P.decal((x - 0.28, y, zb + 0.22), "-x", w, h, img)
        P.decal((x + 0.43, y, zb + 0.2), "+x", 0.26, 0.08, T.plate([v["tag"]], 0.26, 0.08)[0])
    # pipes
    for pp in L["pipes"]:
        if d < pp["ph"]:
            continue
        ins = pp["ins_ph"] is not None and d >= pp["ins_ph"]
        svc = pp["svc"]
        r = pp["dia"] * IN / 2 + (0.032 if ins else 0.004)
        if svc == "SPK":
            mat = "pipe_red"
        elif svc == "G":
            mat = "pipe_yellow" if ins else "pipe_steel"
        elif svc == "FLUE":
            mat = "pipe_ss"
        else:
            mat = "pipe_ins" if ins else "pipe_steel"
        pts = pp["pts"]
        for (p0, p1) in zip(pts[:-1], pts[1:]):
            ax = [i for i in range(3) if abs(p0[i] - p1[i]) > 1e-6]
            if not ax:
                continue
            ax = ax[0]
            others = [i for i in range(3) if i != ax]
            lo, hi = min(p0[ax], p1[ax]) - r, max(p0[ax], p1[ax]) + r
            P.cyl(ax, p0[others[0]], p0[others[1]], r, lo, hi, mat)
            if ax in (0, 1) and hi - lo > 2.0 and p0[2] < H - 0.3:
                L_ = hi - lo
                n = int(L_ / 3.0)
                for k in range(n + 1):
                    s = lo + 0.4 + k * (L_ - 0.8) / max(n, 1)
                    cx, cy = (s, p0[1]) if ax == 0 else (p0[0], s)
                    P.box(cx - 0.006, cy - 0.006, p0[2] + r, cx + 0.006, cy + 0.006, H, "rod")
            if ins and pp["label"] and ax in (0, 1) and hi - lo > 3:
                text = {"HWS": "HOT WATER SUPPLY", "HWR": "HOT WATER RETURN", "G": "NATURAL GAS"}.get(svc)
                if text:
                    bg, fg = ((40, 140, 60), (255, 255, 255)) if svc != "G" else ((240, 200, 20), (0, 0, 0))
                    L_ = hi - lo
                    nlab = max(1, int(L_ / 5.0))
                    fdir = 1 if p1[ax] > p0[ax] else -1
                    if svc == "HWR":
                        fdir = -fdir
                    for k in range(nlab):
                        s = lo + (k + 0.5) * L_ / nlab
                        for sgn in (-1, 1):
                            if ax == 0:
                                n = "+y" if sgn > 0 else "-y"
                                c = (s, p0[1] + sgn * (r + 0.002), p0[2])
                                right = -sgn
                            else:
                                n = "+x" if sgn > 0 else "-x"
                                c = (p0[0] + sgn * (r + 0.002), s, p0[2])
                                right = sgn
                            arrow = "→" if fdir * right > 0 else "←"
                            lab = f"{text} {arrow}" if arrow == "→" else f"{arrow} {text}"
                            img, lw, lh = T.plate([lab], 0.5, 0.055, bg=bg, fg=fg, border=False, px_per_m=1400)
                            if ax == 0:
                                P.box(s - lw / 2, p0[1] + sgn * r - 0.001, p0[2] - lh / 2, s + lw / 2, p0[1] + sgn * (r + 0.002), p0[2] + lh / 2, "plate")
                            else:
                                P.box(p0[0] + sgn * r - 0.001, s - lw / 2, p0[2] - lh / 2, p0[0] + sgn * (r + 0.002), s + lw / 2, p0[2] + lh / 2, "plate")
                            P.decal(c, n, lw, lh, img)
    # equipment
    for e in L["equip"]:
        if d < e["ph"] or e["z0"] > H:
            continue
        x0, y0, x1, y1 = e["box"]
        z0, z1 = e["z0"], e["z0"] + e["h"]
        if e["shape"] == "vcyl":
            r = min(x1 - x0, y1 - y0) / 2
            P.cyl(2, (x0 + x1) / 2, (y0 + y1) / 2, r, z0, z1, e["mat"], cap=True)
        else:
            P.box(x0, y0, z0, x1, y1, z1, e["mat"])
        if e["mat"] == "pump":
            P.cyl(1, (x0 + x1) / 2, z1 + 0.16, 0.16, y0 + 0.05, y1 - 0.05, "motor")
        if d >= e["label_ph"]:
            lines = [e["tag"]] + ([e["desc"]] if e["desc"] else [])
            if e["shape"] == "vcyl":
                continue
            wbig = min(1.1, (x1 - x0) * 0.8, (y1 - y0) * 0.8 if e["mat"] != "ahu" else 1.1)
            for n in ("+x", "-x", "+y", "-y"):
                v = NV[n]
                span = (y1 - y0) if v[0] else (x1 - x0)
                pw = min(1.2, span * 0.85)
                ph_ = min(pw * 0.42, (z1 - z0) * 0.3)
                if e["mat"] == "ahu":
                    pw, ph_ = min(1.4, span * 0.5), 0.38
                if pw < 0.12:
                    continue
                img, w, h = T.plate(lines, pw, ph_)
                c = ((x0 + x1) / 2 + v[0] * (x1 - x0) / 2, (y0 + y1) / 2 + v[1] * (y1 - y0) / 2, z0 + (z1 - z0) * (0.62 if e["mat"] != "ahu" else 0.7))
                P.decal(c, n, w, h, img)
    # lights (temporary LED strip fixtures)
    for (lx, ly, lz) in L["lights"]:
        if lz > 5:
            P.box(lx - 0.28, ly - 0.28, lz, lx + 0.28, ly + 0.28, lz + 0.12, "light")
            P.box(lx - 0.01, ly - 0.01, lz + 0.12, lx + 0.01, ly + 0.01, H, "rod")
        else:
            P.box(lx - 0.6, ly - 0.06, lz, lx + 0.6, ly + 0.06, lz + 0.05, "light")
            for sx in (-0.5, 0.5):
                P.box(lx + sx - 0.004, ly - 0.004, lz + 0.05, lx + sx + 0.004, ly + 0.004, H - 0.5, "rod")
    # props
    for pr in L["props"]:
        if pr["ph"] <= d <= pr["until"]:
            P.box(*pr["box"], pr["mat"])
    # signs
    for sg in L["signs"]:
        if not (sg["ph"] <= d <= sg["until"]):
            continue
        if sg["style"] == "paper":
            img, w, h = T.paper_sign(sg["text"], sg["w"] or (0.28 if len(sg["text"]) < 22 else 0.36), sg["h"] or 0.36)
            P.decal(sg["c"], sg["n"], w, h, img)
        elif sg["style"] == "spray":
            img, w, h = T.spray(sg["text"], sg["w"] or 0.6, sg["h"] or 0.3)
            P.decal(sg["c"], sg["n"], w, h, img)
        elif sg["style"] == "exit":
            P.decal(sg["c"], sg["n"], sg["w"], sg["h"], T.exit_sign(), True)
    return P


# ---------------------------------------------------------------------------
MATS = ["floor", "deck", "beam", "column", "studs", "board_low", "board", "ext_sheath", "ext_insul", "cmu", "cmu_paint",
        "galv", "galv_x", "galv_y", "galv_round", "rod", "strut", "pipe_steel", "pipe_ins", "pipe_red", "pipe_yellow", "pipe_ss", "vav_ctrl",
        "ahu", "boiler", "pump", "motor", "tank", "vfd", "uh", "pad", "lift", "lift_deck", "tire", "rail", "ladder", "pallet",
        "drywall", "duct_stack", "pipe_stack", "gangbox", "light", "plate"]
MID = {m: i for i, m in enumerate(MATS)}
FLAT = {"beam": (0.47, 0.47, 0.48), "column": (0.52, 0.53, 0.55), "rod": (0.42, 0.43, 0.44), "strut": (0.66, 0.67, 0.64),
        "pipe_steel": (0.16, 0.16, 0.17), "pipe_ins": (0.93, 0.93, 0.91), "pipe_red": (0.74, 0.1, 0.08),
        "pipe_yellow": (0.9, 0.74, 0.08), "pipe_ss": (0.72, 0.72, 0.7), "vav_ctrl": (0.5, 0.53, 0.55),
        "boiler": (0.58, 0.12, 0.12), "pump": (0.1, 0.3, 0.62), "motor": (0.14, 0.32, 0.6), "tank": (0.18, 0.42, 0.72),
        "vfd": (0.62, 0.64, 0.66), "uh": (0.6, 0.6, 0.58), "pad": (0.72, 0.71, 0.68), "lift": (0.93, 0.5, 0.08),
        "lift_deck": (0.3, 0.3, 0.3), "tire": (0.08, 0.08, 0.08), "rail": (0.95, 0.75, 0.1), "ladder": (0.95, 0.72, 0.1),
        "pallet": (0.6, 0.45, 0.28), "drywall": (0.86, 0.86, 0.83), "duct_stack": (0.72, 0.74, 0.76),
        "pipe_stack": (0.2, 0.2, 0.21), "gangbox": (0.12, 0.3, 0.6), "light": (3.0, 2.95, 2.8), "plate": (0.95, 0.95, 0.95)}


class Noise:
    def __init__(self, seed=1, n=256):
        rng = np.random.default_rng(seed)
        self.n = n
        self.g = rng.random((n, n)).astype(np.float32)

    def sample(self, u, v):
        n = self.n
        u = u.astype(np.float32)
        v = v.astype(np.float32)
        x0 = np.floor(u)
        y0 = np.floor(v)
        fx = u - x0
        fy = v - y0
        fx = fx * fx * (3 - 2 * fx)
        fy = fy * fy * (3 - 2 * fy)
        x0 = x0.astype(np.int64) % n
        y0 = y0.astype(np.int64) % n
        x1 = (x0 + 1) % n
        y1 = (y0 + 1) % n
        g = self.g
        a = g[y0, x0] * (1 - fx) + g[y0, x1] * fx
        b = g[y1, x0] * (1 - fx) + g[y1, x1] * fx
        return a * (1 - fy) + b * fy

    def fbm(self, u, v, oct=4):
        s = np.zeros_like(u, dtype=np.float32)
        amp, f, tot = 1.0, 1.0, 0.0
        for o in range(oct):
            s += amp * self.sample(u * f + o * 17.3, v * f + o * 31.7)
            tot += amp
            amp *= 0.5
            f *= 2.03
        return s / tot


NOISE = Noise(7)


class Renderer:
    def __init__(self, Wd=4096):
        self.W = Wd
        self.H = Wd // 2
        W, H = self.W, self.H
        u = (np.arange(W, dtype=np.float32) + 0.5) / W
        v = (np.arange(H, dtype=np.float32) + 0.5) / H
        yaw = (u - 0.5) * 2 * np.pi
        pit = (0.5 - v) * np.pi
        self.yaw = yaw
        self.pit = pit
        cp = np.cos(pit)[:, None]
        self.dx = (cp * np.sin(yaw)[None, :]).astype(np.float32)
        self.dy = (cp * np.cos(yaw)[None, :]).astype(np.float32)
        self.dz = np.repeat(np.sin(pit)[:, None], W, 1).astype(np.float32)
        with np.errstate(divide="ignore"):
            self.ix = (1.0 / self.dx).astype(np.float32)
            self.iy = (1.0 / self.dy).astype(np.float32)
            self.iz = (1.0 / self.dz).astype(np.float32)
        self.rose = T.nadir_rose()

    # angular window of an AABB as seen from camera
    def windows(self, b, cam):
        x0, y0, z0, x1, y1, z1 = b
        cx, cy, cz = cam
        ddx = max(x0 - cx, 0, cx - x1)
        ddy = max(y0 - cy, 0, cy - y1)
        dmin = math.hypot(ddx, ddy)
        corners = [(x0, y0), (x1, y0), (x0, y1), (x1, y1)]
        dmax = max(math.hypot(a - cx, c - cy) for a, c in corners)
        W, H = self.W, self.H
        zt, zb = z1 - cz, z0 - cz
        hi = math.atan2(zt, dmin if zt > 0 else dmax)
        lo = math.atan2(zb, dmin if zb < 0 else dmax)
        r0 = max(0, int(math.floor((0.5 - hi / math.pi) * H)) - 2)
        r1 = min(H, int(math.ceil((0.5 - lo / math.pi) * H)) + 2)
        if r1 <= r0:
            return []
        if dmin < 1e-6:
            return [(r0, r1, 0, W)]
        ref = math.atan2((x0 + x1) / 2 - cx, (y0 + y1) / 2 - cy)
        ds = []
        for a, c in corners:
            yv = math.atan2(a - cx, c - cy)
            dd = (yv - ref + math.pi) % (2 * math.pi) - math.pi
            ds.append(dd)
        ylo, yhi = ref + min(ds), ref + max(ds)
        c0 = int(math.floor((ylo / (2 * math.pi) + 0.5) * W)) - 2
        c1 = int(math.ceil((yhi / (2 * math.pi) + 0.5) * W)) + 2
        out = []
        if c1 - c0 >= W:
            return [(r0, r1, 0, W)]
        # normalise into [0, W)
        while c0 < 0:
            c0 += W
            c1 += W
        while c0 >= W:
            c0 -= W
            c1 -= W
        if c1 <= W:
            out.append((r0, r1, c0, c1))
        else:
            out.append((r0, r1, c0, W))
            out.append((r0, r1, 0, c1 - W))
        return out

    def render(self, L, d, cam, out_path, prev_path=None, quality=80):
        P = build(L, d)
        W, H = self.W, self.H
        cx, cy, cz = cam
        Tm = np.full((H, W), np.inf, np.float32)
        PID = np.full((H, W), -1, np.int32)
        NAX = np.zeros((H, W), np.int8)  # 0,1,2 = box face axis ; 3 = cylinder side
        NSG = np.zeros((H, W), np.int8)
        prims = P.p
        for i, p in enumerate(prims):
            if p["t"] == "box":
                b = p["b"]
                if b[0] - 0.02 < cx < b[3] + 0.02 and b[1] - 0.02 < cy < b[4] + 0.02 and b[2] - 0.02 < cz < b[5] + 0.02:
                    raise RuntimeError(f"camera inside {p['mat']} {b} at {cam}")
                for (r0, r1, c0, c1) in self.windows(b, cam):
                    self._box(i, b, cam, r0, r1, c0, c1, Tm, PID, NAX, NSG)
            else:
                ax = p["axis"]
                r = p["r"]
                lo = [0, 0, 0]
                hi = [0, 0, 0]
                oth = [k for k in range(3) if k != ax]
                lo[ax], hi[ax] = p["s0"], p["s1"]
                lo[oth[0]], hi[oth[0]] = p["c1"] - r, p["c1"] + r
                lo[oth[1]], hi[oth[1]] = p["c2"] - r, p["c2"] + r
                b = (lo[0], lo[1], lo[2], hi[0], hi[1], hi[2])
                for (r0, r1, c0, c1) in self.windows(b, cam):
                    self._cyl(i, p, cam, r0, r1, c0, c1, Tm, PID, NAX, NSG)
        img = self.shade(L, P, cam, Tm, PID, NAX, NSG, d)
        im = Image.fromarray(img)
        im = im.filter(ImageFilter.GaussianBlur(0.55))
        im.save(out_path, "JPEG", quality=quality, optimize=True, progressive=True, subsampling=2)
        if prev_path:
            im.resize((1024, 512), Image.LANCZOS).save(prev_path, "JPEG", quality=72, optimize=True, progressive=True)

    def _box(self, i, b, cam, r0, r1, c0, c1, Tm, PID, NAX, NSG):
        sl = (slice(r0, r1), slice(c0, c1))
        ix, iy, iz = self.ix[sl], self.iy[sl], self.iz[sl]
        cx, cy, cz = cam
        x0, y0, z0, x1, y1, z1 = b
        with np.errstate(invalid="ignore"):
            tx0 = (x0 - cx) * ix; tx1 = (x1 - cx) * ix
            ty0 = (y0 - cy) * iy; ty1 = (y1 - cy) * iy
            tz0 = (z0 - cz) * iz; tz1 = (z1 - cz) * iz
            txn = np.minimum(tx0, tx1); txf = np.maximum(tx0, tx1)
            tyn = np.minimum(ty0, ty1); tyf = np.maximum(ty0, ty1)
            tzn = np.minimum(tz0, tz1); tzf = np.maximum(tz0, tz1)
            tn = np.maximum(np.maximum(txn, tyn), tzn)
            tf = np.minimum(np.minimum(txf, tyf), tzf)
            Tw = Tm[sl]
            hit = (tn <= tf) & (tn > 1e-3) & (tn < Tw)
        if not hit.any():
            return
        Tw[hit] = tn[hit]
        PID[sl][hit] = i
        ax = np.where(tn == txn, 0, np.where(tn == tyn, 1, 2)).astype(np.int8)
        NAX[sl][hit] = ax[hit]
        dsel = np.where(ax == 0, self.dx[sl], np.where(ax == 1, self.dy[sl], self.dz[sl]))
        NSG[sl][hit] = np.where(dsel[hit] > 0, -1, 1).astype(np.int8)

    def _cyl(self, i, p, cam, r0, r1, c0, c1, Tm, PID, NAX, NSG):
        sl = (slice(r0, r1), slice(c0, c1))
        D = (self.dx[sl], self.dy[sl], self.dz[sl])
        ax = p["axis"]
        oth = [k for k in range(3) if k != ax]
        db, dc = D[oth[0]], D[oth[1]]
        da = D[ax]
        ob, oc, oa = cam[oth[0]] - p["c1"], cam[oth[1]] - p["c2"], cam[ax]
        r = p["r"]
        A = db * db + dc * dc
        B = 2 * (db * ob + dc * oc)
        C = ob * ob + oc * oc - r * r
        disc = B * B - 4 * A * C
        Tw = Tm[sl]
        with np.errstate(invalid="ignore", divide="ignore"):
            sq = np.sqrt(np.maximum(disc, 0))
            t = (-B - sq) / (2 * A)
            s = oa + t * da
            hit = (disc > 0) & (t > 1e-3) & (s >= p["s0"]) & (s <= p["s1"]) & (t < Tw)
        if hit.any():
            Tw[hit] = t[hit]
            PID[sl][hit] = i
            NAX[sl][hit] = 3
        if p.get("cap"):
            for sv, sg in ((p["s1"], 1), (p["s0"], -1)):
                with np.errstate(invalid="ignore", divide="ignore"):
                    tc = (sv - oa) / da
                    bb = ob + tc * db
                    cc = oc + tc * dc
                    h2 = (tc > 1e-3) & (bb * bb + cc * cc <= r * r) & (tc < Tw)
                if h2.any():
                    Tw[h2] = tc[h2]
                    PID[sl][h2] = i
                    NAX[sl][h2] = ax
                    NSG[sl][h2] = sg

    # ------------------------------------------------------------------
    def shade(self, L, P, cam, Tm, PID, NAX, NSG, d):
        W, H = self.W, self.H
        cx, cy, cz = cam
        miss = PID < 0
        Tm[miss] = 50.0
        dx, dy, dz = self.dx, self.dy, self.dz
        px = ne.evaluate("cx + Tm*dx")
        py = ne.evaluate("cy + Tm*dy")
        pz = ne.evaluate("cz + Tm*dz")
        nx = np.where(NAX == 0, NSG, 0).astype(np.float32)
        ny = np.where(NAX == 1, NSG, 0).astype(np.float32)
        nz = np.where(NAX == 2, NSG, 0).astype(np.float32)
        prims = P.p
        mat_of = np.array([MID[p["mat"]] for p in prims] + [0], np.int16)
        MAT = mat_of[PID]  # PID -1 -> last entry (floor) ; misses rare
        # cylinder normals
        cyl_ids = [i for i, p in enumerate(prims) if p["t"] == "cyl"]
        if cyl_ids:
            sidem = NAX == 3
            if sidem.any():
                idx = np.nonzero(sidem)
                pids = PID[idx]
                axs = np.array([prims[i]["axis"] if prims[i]["t"] == "cyl" else 0 for i in range(len(prims))])
                c1s = np.array([prims[i].get("c1", 0) for i in range(len(prims))], np.float32)
                c2s = np.array([prims[i].get("c2", 0) for i in range(len(prims))], np.float32)
                a = axs[pids]
                P3 = np.stack([px[idx], py[idx], pz[idx]], 0)
                n3 = np.zeros_like(P3)
                for axv in (0, 1, 2):
                    m = a == axv
                    if not m.any():
                        continue
                    oth = [k for k in range(3) if k != axv]
                    n3[oth[0], m] = P3[oth[0], m] - c1s[pids[m]]
                    n3[oth[1], m] = P3[oth[1], m] - c2s[pids[m]]
                ln = np.sqrt((n3 ** 2).sum(0)) + 1e-6
                n3 /= ln
                nx[idx], ny[idx], nz[idx] = n3[0], n3[1], n3[2]
        col = np.zeros((H, W, 3), np.float32)
        Hc = L["H"]
        # along-surface coordinate for vertical faces
        U = np.where(np.abs(nx) > 0.5, py, px)
        for m, mi in MID.items():
            mask = MAT == mi
            if not mask.any():
                continue
            idx = np.nonzero(mask)
            x, y, z, u = px[idx], py[idx], pz[idx], U[idx]
            c = self.material(m, x, y, z, u, nx[idx], ny[idx], nz[idx], Hc, d)
            col[idx] = c
        # decals
        emis = (MAT == MID["light"])
        for dc in P.decals:
            nvec = NV[dc["n"]]
            axis = 0 if nvec[0] else 1
            sg = nvec[axis]
            c = dc["c"]
            w, h = dc["w"], dc["h"]
            if axis == 0:
                b = (c[0] - 0.05, c[1] - w / 2, c[2] - h / 2, c[0] + 0.05, c[1] + w / 2, c[2] + h / 2)
            else:
                b = (c[0] - w / 2, c[1] - 0.05, c[2] - h / 2, c[0] + w / 2, c[1] + 0.05, c[2] + h / 2)
            # right vector = cross(-n, up)
            rvec = (-nvec[1] * -1 * -1, 0, 0) if False else None
            nxv, nyv = nvec[0], nvec[1]
            rx, ry = -nyv * 1.0, nxv * 1.0  # cross(-n, z) = (-ny, nx, 0)
            for (r0, r1, c0, c1) in self.windows(b, cam):
                sl = (slice(r0, r1), slice(c0, c1))
                nax = NAX[sl]
                nsg = NSG[sl]
                X, Y, Z = px[sl], py[sl], pz[sl]
                plane = X if axis == 0 else Y
                cc = c[0] if axis == 0 else c[1]
                uu = ((X - c[0]) * rx + (Y - c[1]) * ry) / w + 0.5
                vv = 0.5 - (Z - c[2]) / h
                m = (nax == axis) & (nsg == sg) & (np.abs(plane - cc) < 0.04) & (uu >= 0) & (uu < 1) & (vv >= 0) & (vv < 1)
                if not m.any():
                    continue
                img = dc["img"]
                ih, iw = img.shape[:2]
                iu = np.clip((uu[m] * iw).astype(np.int32), 0, iw - 1)
                iv = np.clip((vv[m] * ih).astype(np.int32), 0, ih - 1)
                s = img[iv, iu]
                cw = col[sl]
                al = s[:, 3:4]
                cw[m] = cw[m] * (1 - al) + s[:, :3] * al
                if dc["em"]:
                    e = emis[sl]
                    e[m] = e[m] | (al[:, 0] > 0.5)
        # lighting
        E = self.lighting(L, cam, px, py, pz, nx, ny, nz, d)
        out = np.clip(col * (E[..., None] * 0.72), 0, 20)
        out[emis] = col[emis]
        # gentle depth haze
        fog = ne.evaluate("1-exp(-Tm/90)")[..., None]
        out = out * (1 - fog) + np.array([0.55, 0.56, 0.58], np.float32) * fog
        # tonemap
        out = 1 - np.exp(-out * 1.35)
        out = out / (1 - math.exp(-1.35 * 1.15))
        out = np.clip(out, 0, 1)
        # bloom from bright emissive
        br = np.clip(out - 0.92, 0, 1) * 6
        small = Image.fromarray((np.clip(br, 0, 1) * 255).astype(np.uint8)).resize((W // 8, H // 8), Image.BILINEAR).filter(ImageFilter.GaussianBlur(3))
        bl = np.asarray(small.resize((W, H), Image.BILINEAR), np.float32) / 255
        out = np.clip(out + bl * 0.35, 0, 1)
        # nadir rose
        self.nadir(out)
        # grain
        rng = np.random.default_rng(int(cx * 100 + cy * 7 + d))
        out += (rng.standard_normal((H, W, 1)).astype(np.float32) * 0.012)
        return (np.clip(out, 0, 1) ** (1 / 1.05) * 255 + 0.5).astype(np.uint8)

    def nadir(self, out):
        W, H = self.W, self.H
        span = 15.0
        rows = int(H * (span / 180.0)) + 2
        r0 = H - rows
        pit = self.pit[r0:]
        rr = (90 + np.degrees(pit)) / span  # 0 at nadir
        yaw = self.yaw
        R = rr[:, None]
        u = 0.5 + 0.5 * R * np.sin(yaw)[None, :]
        v = 0.5 - 0.5 * R * np.cos(yaw)[None, :]
        rose = self.rose
        n = rose.shape[0]
        iu = np.clip((u * n).astype(np.int32), 0, n - 1)
        iv = np.clip((v * n).astype(np.int32), 0, n - 1)
        s = rose[iv, iu]
        a = s[..., 3:4] * (R[..., None] < 1)
        out[r0:] = out[r0:] * (1 - a) + s[..., :3] * a

    def lighting(self, L, cam, px, py, pz, nx, ny, nz, d):
        H = L["H"]
        E = ne.evaluate("0.22 + 0.05*nz")
        lights = []
        for (lx, ly, lz) in L["lights"]:
            I = 0.75 if lz < 5 else 0.9
            R = 4.5 if lz < 5 else 6.5
            lights.append((lx, ly, lz - 0.15, I, R))
        for wd in L["windows"]:
            bx0, by0, bx1, by1 = L["bbox"]
            zc = (wd["z0"] + wd["z1"]) / 2
            a = wd["w"] * (wd["z1"] - wd["z0"])
            I = 0.11 * min(a, 6.0)
            if wd["side"] == "S":
                p = (wd["c"], by0 + 1.0, zc)
            elif wd["side"] == "N":
                p = (wd["c"], by1 - 1.0, zc)
            elif wd["side"] == "E":
                p = (bx1 - 1.0, wd["c"], zc)
            else:
                p = (bx0 + 1.0, wd["c"], zc)
            lights.append((p[0], p[1], p[2], I, 4.0))
        zones = [self.zone(L, l[0], l[1]) for l in lights]
        for (lx, ly, lz, I, R), zn in zip(lights, zones):
            if math.hypot(lx - cam[0], ly - cam[1]) > 30:
                continue
            R2 = R * R
            zx0, zy0, zx1, zy1 = zn
            ne.evaluate(
                "E + I*where((nx*(lx-px)+ny*(ly-py)+nz*(lz-pz))>0,(nx*(lx-px)+ny*(ly-py)+nz*(lz-pz)),0)"
                "/sqrt((lx-px)**2+(ly-py)**2+(lz-pz)**2+1e-4)"
                "/(1+((lx-px)**2+(ly-py)**2+(lz-pz)**2)/R2)"
                "*where((px>zx0)&(px<zx1)&(py>zy0)&(py<zy1),1.0,0.10)", out=E)
        # contact darkening on vertical faces near floor & deck
        ne.evaluate("E*where(abs(nz)<0.5,(1-0.35*exp(-pz/0.3))*(1-0.3*exp(-(H-pz)/0.45)),1.0)", out=E)
        # floor AO from occupancy map
        if not hasattr(self, "_ao") or self._ao_key != (L["id"], d):
            self._ao = self.ao_map(L, d)
            self._ao_key = (L["id"], d)
        ao, (ox, oy, res) = self._ao
        fl = nz > 0.5
        idx = np.nonzero(fl & (pz < 0.15))
        gi = np.clip(((px[idx] - ox) / res).astype(np.int32), 0, ao.shape[1] - 1)
        gj = np.clip(((py[idx] - oy) / res).astype(np.int32), 0, ao.shape[0] - 1)
        E[idx] *= ao[gj, gi]
        return E

    def zone(self, L, x, y):
        """Rectangle of the room containing (x,y), from walls (ignoring openings)."""
        bx0, by0, bx1, by1 = L["bbox"]
        zx0, zx1, zy0, zy1 = bx0 - 0.5, bx1 + 0.5, by0 - 0.5, by1 + 0.5
        for w in L["walls"]:
            if w["kind"] != "part":
                continue
            if abs(w["y0"] - w["y1"]) < 1e-6:  # horizontal
                if min(w["x0"], w["x1"]) <= x <= max(w["x0"], w["x1"]):
                    yy = w["y0"]
                    if yy > y and yy < zy1:
                        zy1 = yy + 0.1
                    if yy < y and yy > zy0:
                        zy0 = yy - 0.1
            else:
                if min(w["y0"], w["y1"]) <= y <= max(w["y0"], w["y1"]):
                    xx = w["x0"]
                    if xx > x and xx < zx1:
                        zx1 = xx + 0.1
                    if xx < x and xx > zx0:
                        zx0 = xx - 0.1
        return (zx0, zy0, zx1, zy1)

    def ao_map(self, L, d):
        res = 0.05
        bx0, by0, bx1, by1 = L["bbox"]
        ox, oy = bx0 - 1, by0 - 1
        nxg, nyg = int((bx1 - bx0 + 2) / res), int((by1 - by0 + 2) / res)
        occ = np.zeros((nyg, nxg), np.float32)
        over = np.zeros((nyg, nxg), np.float32)
        P = build(L, d)

        def fill(arr, x0, y0, x1, y1, v=1.0):
            i0, i1 = int((x0 - ox) / res), int(math.ceil((x1 - ox) / res))
            j0, j1 = int((y0 - oy) / res), int(math.ceil((y1 - oy) / res))
            arr[max(j0, 0):max(j1, 0), max(i0, 0):max(i1, 0)] = np.maximum(arr[max(j0, 0):max(j1, 0), max(i0, 0):max(i1, 0)], v)

        for p in P.p:
            if p["mat"] in ("floor", "deck", "beam", "light", "rod", "plate"):
                continue
            if p["t"] == "box":
                x0, y0, z0, x1, y1, z1 = p["b"]
                if z0 < 0.3:
                    fill(occ, x0, y0, x1, y1)
                elif z0 < L["H"] - 0.3 and (x1 - x0) * (y1 - y0) > 0.05:
                    fill(over, x0, y0, x1, y1, 0.5)
            else:
                ax, r = p["axis"], p["r"]
                if ax == 2:
                    fill(occ if p["s0"] < 0.3 else over, p["c1"] - r, p["c2"] - r, p["c1"] + r, p["c2"] + r)
                elif ax == 0:
                    fill(over, p["s0"], p["c1"] - r, p["s1"], p["c1"] + r, 0.5)
                else:
                    fill(over, p["c1"] - r, p["s0"], p["c1"] + r, p["s1"], 0.5)

        def blur(a, rad):
            k = int(rad / res)
            for axis in (0, 1):
                c = np.cumsum(np.pad(a, [(k + 1, k) if i == axis else (0, 0) for i in range(2)], mode="edge"), axis=axis)
                if axis == 0:
                    a = (c[2 * k + 1:] - c[:-2 * k - 1]) / (2 * k + 1)
                else:
                    a = (c[:, 2 * k + 1:] - c[:, :-2 * k - 1]) / (2 * k + 1)
            return a

        b1 = blur(blur(occ, 0.25), 0.25)
        b2 = blur(blur(over, 0.6), 0.6)
        ao = (1 - 0.55 * b1) * (1 - 0.25 * b2)
        return np.clip(ao, 0.35, 1).astype(np.float32), (ox, oy, res)

    # ------------------------------------------------------------------
    def material(self, m, x, y, z, u, nx, ny, nz, Hc, d):
        n = len(x)
        out = np.empty((n, 3), np.float32)
        nzf = NOISE
        if m in FLAT:
            out[:] = FLAT[m]
            if m in ("pipe_ins", "drywall", "pallet", "pad", "column", "beam"):
                out *= (0.94 + 0.08 * nzf.fbm(u * 3 + z * 3, z * 3 + x * 2, 3))[:, None]
            if m == "pallet":
                out *= np.where((np.floor(z * 30) % 3) == 0, 0.7, 1.0)[:, None]
            if m == "duct_stack":
                out *= np.where((np.floor(z / 0.18) % 2) == 0, 0.88, 1.0)[:, None]
            if m == "pipe_stack":
                out *= (0.8 + 0.4 * (np.abs(np.sin(z * 60))))[:, None]
            if m == "gangbox":
                out[:] = np.where((z > 0.75)[:, None], np.array([0.85, 0.42, 0.08]), out)
            return out
        if m == "floor":
            f = nzf.fbm(x * 1.3, y * 1.3, 5)
            g = nzf.fbm(x * 9, y * 9, 2)
            base = np.array([0.58, 0.57, 0.545], np.float32)
            v = 0.84 + 0.22 * f + 0.06 * g
            # saw-cut control joints
            jx = np.abs(((x + 0.0) / 4.25) % 1 - 0.5) > 0.4985
            jy = np.abs(((y + 0.0) / 4.0) % 1 - 0.5) > 0.4985
            v = np.where(jx | jy, v * 0.55, v)
            # stains / layout marks
            st = nzf.fbm(x * 0.35 + 50, y * 0.35, 3)
            v = v * np.where(st > 0.68, 0.86, 1.0)
            out[:] = base * v[:, None]
            # blue chalk layout lines (early) / red marks
            if d == 0:
                ch = (np.abs((x % 8.5) - 2.0) < 0.006) | (np.abs((y % 6.0) - 1.3) < 0.006)
                out[ch] = out[ch] * 0.5 + np.array([0.25, 0.45, 0.85]) * 0.5
            return out
        if m == "deck":
            rib = (y / 0.1524) % 1.0
            v = np.where(rib < 0.45, 0.78, np.where(rib < 0.55, 0.62, 0.92))
            v = v * (0.92 + 0.12 * nzf.fbm(x * 2, y * 2, 3))
            out[:] = np.array([0.66, 0.68, 0.7], np.float32) * v[:, None]
            return out
        if m in ("studs", "board_low", "ext_sheath", "ext_insul", "board"):
            su = (u / 0.4064) % 1.0
            stud = (su < 0.1) | (z < 0.06) | (z > Hc - 0.07) | (np.abs(z - 1.25) < 0.02)
            if m == "ext_sheath":
                cav = np.array([0.74, 0.69, 0.4], np.float32) * (0.9 + 0.1 * nzf.fbm(u * 4, z * 4, 2))[:, None]
            elif m == "ext_insul":
                fz = nzf.fbm(u * 6, z * 6, 4)
                cav = np.array([0.88, 0.74, 0.46], np.float32) * (0.78 + 0.35 * fz)[:, None]
                stud = (su < 0.1) | (z < 0.06) | (z > Hc - 0.07)
            else:
                cav = np.array([0.36, 0.35, 0.33], np.float32) * (0.85 + 0.2 * nzf.fbm(u * 3, z * 3, 2))[:, None]
                cav = np.where(((su > 0.2) & (su < 0.9) & (nzf.fbm(u * 0.5 + 9, z * 0.5, 2) > 0.62))[:, None], np.array([0.72, 0.7, 0.66]), cav)
            metal = np.array([0.8, 0.81, 0.82], np.float32) * (0.9 + 0.12 * nzf.fbm(u * 20, z * 2, 2))[:, None]
            out[:] = np.where(stud[:, None], metal, cav)
            if m in ("board_low", "board"):
                zc = 3.05 if m == "board_low" else Hc + 1
                bd = z < zc
                ju = (u / 1.2192) % 1.0
                tape = (ju < 0.045) | (ju > 0.955) | (np.abs(z - 2.4384) < 0.05)
                mud = nzf.fbm(u * 2 + 3, z * 2, 3)
                wall = np.array([0.77, 0.76, 0.73], np.float32) * (0.96 + 0.06 * nzf.fbm(u * 8, z * 8, 2))[:, None]
                if m == "board":
                    wall = np.where((tape | (mud > 0.7))[:, None], np.array([0.84, 0.835, 0.82]), wall)
                else:
                    wall = np.where(tape[:, None] & (d > 0), np.array([0.83, 0.83, 0.81]), wall)
                out[:] = np.where(bd[:, None], wall, out)
            return out
        if m in ("cmu", "cmu_paint"):
            row = np.floor(z / 0.2032)
            off = (row % 2) * 0.2032
            bu = ((u + off) / 0.4064) % 1.0
            bv = (z / 0.2032) % 1.0
            mortar = (bu < 0.025) | (bv < 0.05)
            base = np.array([0.6, 0.59, 0.56], np.float32) if m == "cmu" else np.array([0.86, 0.85, 0.81], np.float32)
            v = 0.9 + 0.16 * nzf.fbm(u * 12, z * 12, 2) + 0.05 * nzf.sample(np.floor((u + off) / 0.4064) * 3.1, row * 5.7)
            out[:] = base * v[:, None]
            out[mortar] *= 0.78 if m == "cmu" else 0.92
            if m == "cmu_paint":
                band = (z > 2.4) & (z < 2.55)
                out[band] = np.array([0.1, 0.25, 0.5])
            return out
        if m in ("galv", "galv_x", "galv_y", "galv_round"):
            base = np.array([0.74, 0.76, 0.78], np.float32)
            v = 0.86 + 0.14 * nzf.fbm(x * 6 + z * 5, y * 6 + z * 3, 3) + 0.05 * nzf.sample(x * 40, y * 40 + z * 40)
            if m != "galv_round":
                along = x if m == "galv_x" else y
                j = (along / 1.524) % 1.0
                v = np.where((j < 0.022) | (j > 0.985), v * 1.1, v)
                v = np.where(j > 0.985, v * 0.6, v)
                cross = (np.abs(((along / 1.524) % 1.0) - 0.5) * 2)
                v = v * (1 + 0.035 * np.sign(np.sin((x + y + z) * 2.0)))
            else:
                sp = ((x + y) / 0.3 + z * 3.3) % 1.0
                v = np.where(sp < 0.06, v * 0.7, v)
            out[:] = base * v[:, None]
            return out
        if m == "ahu":
            seam = ((u / 1.1) % 1.0 < 0.012) | (np.abs(z - 1.2) < 0.008)
            v = 0.95 + 0.05 * nzf.fbm(u * 3, z * 3, 2)
            out[:] = np.array([0.82, 0.81, 0.76], np.float32) * v[:, None]
            out[seam] *= 0.6
            handle = ((u / 1.1) % 1.0 > 0.9) & ((u / 1.1) % 1.0 < 0.93) & (np.abs(z - 1.0) < 0.07)
            out[handle] = (0.15, 0.15, 0.15)
            return out
        out[:] = (0.5, 0.5, 0.5)
        return out


def heading_toward(p0, p1):
    return math.degrees(math.atan2(p1[0] - p0[0], p1[1] - p0[1])) % 360


if __name__ == "__main__":
    # quick test: python render360.py L1 0 4.2 3.4 out.jpg [width]
    lvl, d, x, y, out = sys.argv[1], int(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4]), sys.argv[5]
    Wd = int(sys.argv[6]) if len(sys.argv) > 6 else 2048
    import time
    t = time.time()
    R = Renderer(Wd)
    R.render(S.get_level(lvl), d, (x, y, 1.65), out)
    print("done", time.time() - t)
