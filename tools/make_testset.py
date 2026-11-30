"""Synthetic field test set: 25 capture points, 24 taps (one point skipped), 25 photos (one extra),
camera clock 47 s ahead of the phone. Writes testset/{exif,noexif}/*.jpg, testset/big.jpg, testset/taplog.json"""
import json, os, random, datetime as dt
from PIL import Image, ImageDraw, ImageFont
random.seed(4)
OUT = os.path.join(os.path.dirname(__file__), "testset")
F = ImageFont.truetype("/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf", 220)
F2 = ImageFont.truetype("/usr/share/fonts/opentype/inter/Inter-Bold.otf", 60)
OFFSET = 47
start = dt.datetime(2026, 11, 17, 10, 0, 0)
points = [dict(id=f"pt{i+1:02d}", label=f"L1-{i+1:02d}", x=300 + (i % 13) * 300, y=1200 if i < 13 else 1900) for i in range(25)]
SKIP = "pt09"
taps, photos = [], []
t = start
for p in points:
    t += dt.timedelta(seconds=random.randint(35, 70))
    if p["id"] == SKIP:
        continue
    taps.append(dict(pointId=p["id"], t=t))
    shot = t + dt.timedelta(seconds=OFFSET + random.randint(3, 14))
    photos.append(dict(point=p["label"], taken=shot))
# extra (accidental) photo 20 s after the L1-17 photo
p17 = next(ph for ph in photos if ph["point"] == "L1-17")
photos.append(dict(point="EXTRA", taken=p17["taken"] + dt.timedelta(seconds=20)))
photos.sort(key=lambda p: p["taken"])

def img(label, w=2048, h=1024, hue=0):
    im = Image.new("RGB", (w, h))
    d = ImageDraw.Draw(im)
    for y in range(0, h, 8):
        c = int(70 + 120 * y / h)
        d.rectangle((0, y, w, y + 8), fill=(c // 2, c // 2 + 20, c))
    d.rectangle((0, h * 0.62, w, h), fill=(120, 118, 112))
    f = F if w <= 4096 else ImageFont.truetype("/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf", 1200)
    b = d.textbbox((0, 0), label, font=f)
    d.text(((w - (b[2] - b[0])) / 2, h * 0.25), label, font=f, fill=(242, 107, 29))
    d.text((40, 40), "PCM TEST PHOTO (synthetic)", font=F2 if w <= 4096 else ImageFont.truetype("/usr/share/fonts/opentype/inter/Inter-Bold.otf", 300), fill=(255, 255, 255))
    return im

for sub in ("exif", "noexif"):
    os.makedirs(os.path.join(OUT, sub), exist_ok=True)
for k, ph in enumerate(photos):
    im = img(ph["point"])
    name = ph["taken"].strftime("IMG_%Y%m%d_%H%M%S_00_") + f"{100 + k:03d}.jpg"
    ex = im.getexif()
    ex.get_ifd(0x8769)[0x9003] = ph["taken"].strftime("%Y:%m:%d %H:%M:%S")
    ex[0x0132] = "2026:11:17 18:30:00"  # IFD0 DateTime = "export" time (should be ignored)
    im.save(os.path.join(OUT, "exif", name), quality=80, exif=ex.tobytes())
    im.save(os.path.join(OUT, "noexif", name), quality=80)
# 72 MP X4-size photo
big = img("BIG 72MP", 11904, 5952)
ex = big.getexif(); ex.get_ifd(0x8769)[0x9003] = photos[0]["taken"].strftime("%Y:%m:%d %H:%M:%S")
big.save(os.path.join(OUT, "big-11904x5952.jpg"), quality=85, exif=ex.tobytes())
# a non-360 image for rejection test
Image.new("RGB", (1600, 1200), (90, 90, 90)).save(os.path.join(OUT, "not360.jpg"), quality=80)
ms = lambda d: int(d.timestamp() * 1000)
json.dump(dict(start=ms(start), offsetSec=OFFSET, skipped=SKIP, points=points,
               taps=[dict(pointId=t["pointId"], t=ms(t["t"])) for t in taps],
               truth={ph["point"]: ph["taken"].strftime("IMG_%Y%m%d_%H%M%S_00_") + f"{100 + k:03d}.jpg" for k, ph in enumerate(photos)}),
          open(os.path.join(OUT, "taplog.json"), "w"), indent=1)
print(len(points), "points", len(taps), "taps", len(photos), "photos")
