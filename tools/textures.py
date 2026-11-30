"""Decal / label images (rendered with PIL) for the synthetic 360 scenes."""
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

FB = "/usr/share/fonts/opentype/inter/Inter-Bold.otf"
FX = "/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf"
FR = "/usr/share/fonts/opentype/inter/Inter-Medium.otf"
_cache = {}


def font(path, size):
    k = (path, size)
    if k not in _cache:
        _cache[k] = ImageFont.truetype(path, size)
    return _cache[k]


def fit_text(draw, text, path, max_w, max_h):
    s = int(max_h)
    while s > 6:
        f = font(path, s)
        b = draw.textbbox((0, 0), text, font=f)
        if b[2] - b[0] <= max_w and b[3] - b[1] <= max_h:
            return f, b
        s -= 2
    f = font(path, 6)
    return f, draw.textbbox((0, 0), text, font=f)


def center_text(draw, text, path, box, fill, max_h=None):
    x0, y0, x1, y1 = box
    f, b = fit_text(draw, text, path, x1 - x0, max_h or (y1 - y0))
    w, h = b[2] - b[0], b[3] - b[1]
    draw.text((x0 + (x1 - x0 - w) / 2 - b[0], y0 + (y1 - y0 - h) / 2 - b[1]), text, font=f, fill=fill)


def to_arr(img):
    return np.asarray(img.convert("RGBA"), dtype=np.float32) / 255.0


def paper_sign(text, w=0.28, h=0.36):
    px = 300
    W_, H_ = px, int(px * h / w)
    im = Image.new("RGBA", (W_, H_), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rectangle((4, 4, W_ - 4, H_ - 4), fill=(244, 244, 238, 255))
    lines = text.split("|")
    if len(lines) == 2 and lines[0].isdigit():
        center_text(d, lines[0], FX, (18, 30, W_ - 18, int(H_ * 0.55)), (15, 15, 15, 255))
        center_text(d, lines[1], FB, (18, int(H_ * 0.6), W_ - 18, int(H_ * 0.78)), (30, 30, 30, 255))
    else:
        n = len(lines)
        top = 30
        lh = (H_ - 60) / n
        for i, ln in enumerate(lines):
            center_text(d, ln, FB, (16, top + i * lh, W_ - 16, top + (i + 1) * lh - 8), (170, 20, 20, 255) if i == 0 and n > 1 else (20, 20, 20, 255))
    # blue tape
    for cx in (30, W_ - 30):
        d.polygon([(cx - 26, 0), (cx + 26, 8), (cx + 22, 28), (cx - 30, 20)], fill=(60, 120, 200, 230))
    return to_arr(im), w, h


def spray(text, w=0.6, h=0.3, color=(255, 110, 20)):
    W_, H_ = int(400 * w / h), 400
    im = Image.new("RGBA", (W_, H_), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    center_text(d, text, FX, (10, 10, W_ - 10, H_ - 10), color + (235,))
    im = im.filter(ImageFilter.GaussianBlur(4))
    a = to_arr(im)
    rng = np.random.default_rng(len(text))
    a[..., 3] *= np.clip(0.75 + 0.35 * rng.random(a.shape[:2]), 0, 1)
    return a, w, h


def plate(lines, w, h, bg=(250, 250, 246), fg=(15, 15, 15), border=True, px_per_m=900):
    W_, H_ = max(40, int(w * px_per_m)), max(20, int(h * px_per_m))
    im = Image.new("RGBA", (W_, H_), bg + (255,))
    d = ImageDraw.Draw(im)
    if border:
        bw = max(2, H_ // 25)
        d.rectangle((bw, bw, W_ - bw - 1, H_ - bw - 1), outline=fg + (255,), width=bw)
    if isinstance(lines, str):
        lines = [lines]
    n = len(lines)
    pad = H_ * 0.12
    lh = (H_ - 2 * pad) / n
    for i, ln in enumerate(lines):
        frac = 1.0 if i == 0 else 0.7
        y0 = pad + i * lh
        center_text(d, ln, FX if i == 0 else FB, (pad, y0 + lh * (1 - frac) / 2, W_ - pad, y0 + lh - lh * (1 - frac) / 2), fg + (255,))
    return to_arr(im), w, h


def exit_sign():
    W_, H_ = 400, 176
    im = Image.new("RGBA", (W_, H_), (240, 240, 235, 255))
    d = ImageDraw.Draw(im)
    center_text(d, "EXIT", FX, (40, 20, W_ - 40, H_ - 20), (230, 20, 20, 255))
    return to_arr(im)


def window_img(w, h, door=False, seed=0):
    px = 160
    W_, H_ = max(20, int(w * px)), max(20, int(h * px))
    y = np.linspace(0, 1, H_)[:, None]
    sky = np.zeros((H_, W_, 4), np.float32)
    # bright overcast sky -> lighter at horizon, faint ground band at bottom
    top = np.array([0.82, 0.9, 1.0]) * 1.55
    hor = np.array([1.0, 1.0, 1.0]) * 1.75
    grd = np.array([0.55, 0.58, 0.5]) * 1.0
    horizon = 0.72 if not door else 0.55
    t = np.clip(y / horizon, 0, 1)
    col = top * (1 - t[..., None]) + hor * t[..., None]
    col = np.where((y > horizon)[..., None], grd + 0 * t[..., None], col)
    sky[..., :3] = col
    sky[..., 3] = 1
    # tree line silhouette
    rng = np.random.default_rng(seed)
    xs = np.arange(W_)
    tree = horizon - 0.06 - 0.08 * np.abs(np.sin(xs / (17 + 7 * rng.random()) + rng.random() * 6)) * (rng.random(W_) * 0.2 + 0.9)
    yy = np.arange(H_)[:, None] / H_
    m = (yy > tree[None, :]) & (yy <= horizon)
    sky[m, :3] = np.array([0.45, 0.52, 0.45]) * 1.1
    frame = np.array([0.18, 0.19, 0.2])
    f = max(2, int(0.05 * px))
    sky[:f, :, :3] = frame; sky[-f:, :, :3] = frame; sky[:, :f, :3] = frame; sky[:, -f:, :3] = frame
    if not door:
        n = max(1, int(round(w / 1.0)))
        for i in range(1, n):
            c = int(i * W_ / n)
            sky[:, c - f // 2:c + f // 2 + 1, :3] = frame
        if h > 1.2:
            r = int(H_ * 0.62)
            sky[r - f // 2:r + f // 2 + 1, :, :3] = frame
    else:
        c = W_ // 2
        sky[:, c - f:c + f, :3] = frame
        r = int(H_ * 0.45)
        sky[r - f:r + f, :, :3] = np.array([0.6, 0.6, 0.6])
    return sky


def nadir_rose(size=1200):
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    c = size / 2
    R = size / 2 - 4
    d.ellipse((c - R, c - R, c + R, c + R), fill=(28, 34, 44, 255))
    d.ellipse((c - R + 18, c - R + 18, c + R - 18, c + R - 18), outline=(242, 107, 29, 255), width=10)
    for k in range(72):
        a = k * 5 * math.pi / 180
        r0 = R - 40 if k % 18 == 0 else (R - 58 if k % 6 == 0 else R - 48)
        r0 = R - 75 if k % 18 == 0 else r0
        x0, y0 = c + math.sin(a) * (R - 32), c - math.cos(a) * (R - 32)
        x1, y1 = c + math.sin(a) * r0, c - math.cos(a) * r0
        d.line((x0, y0, x1, y1), fill=(220, 225, 232, 255), width=4 if k % 6 == 0 else 2)
    for lab, ang, colr in (("N", 0, (242, 107, 29)), ("E", 90, (235, 238, 242)), ("S", 180, (235, 238, 242)), ("W", 270, (235, 238, 242))):
        a = ang * math.pi / 180
        rr = R - 140
        tx, ty = c + math.sin(a) * rr, c - math.cos(a) * rr
        f = font(FX, 120 if lab == "N" else 96)
        b = d.textbbox((0, 0), lab, font=f)
        # draw rotated so letters read upright when facing that direction (looking down)
        tmp = Image.new("RGBA", (b[2] - b[0] + 20, b[3] - b[1] + 20), (0, 0, 0, 0))
        ImageDraw.Draw(tmp).text((10 - b[0], 10 - b[1]), lab, font=f, fill=colr + (255,))
        tmp = tmp.rotate(-ang, expand=True, resample=Image.BICUBIC)
        im.alpha_composite(tmp, (int(tx - tmp.width / 2), int(ty - tmp.height / 2)))
    # north needle
    d.polygon([(c, c - R + 230), (c - 46, c - 120), (c + 46, c - 120)], fill=(242, 107, 29, 255))
    center_text(d, "SAMPLE 360", FX, (c - 330, c - 95, c + 330, c + 5), (255, 255, 255, 255))
    center_text(d, "SYNTHETIC DEMO IMAGE", FB, (c - 300, c + 20, c + 300, c + 75), (190, 200, 212, 255))
    center_text(d, "PCM SiteWalk 360", FB, (c - 260, c + 95, c + 260, c + 150), (242, 107, 29, 255))
    return to_arr(im)
