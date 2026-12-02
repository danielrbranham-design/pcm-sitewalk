"""iPhone launch screens for the Home Screen app: PCM logo + "SiteWalk 360" on white.
usage (from repo root): python3 tools/make_splash.py  -> docs/icons/splash/*.png and the <link> tags to paste into index.html"""
from PIL import Image, ImageDraw, ImageFont
NAVY = (14, 75, 141)
FONT = "/usr/share/fonts/opentype/inter/Inter-SemiBold.otf"
# (css width, css height, pixel ratio) — portrait
DEVICES = [(440, 956, 3), (402, 874, 3), (420, 912, 3), (430, 932, 3), (393, 852, 3), (428, 926, 3), (390, 844, 3),
           (375, 812, 3), (414, 896, 3), (414, 896, 2), (414, 736, 3), (375, 667, 2)]
logo = Image.open("docs/brand/pcm-logo.png").convert("RGBA")
links = []
for w, h, r in DEVICES:
    W, H = w * r, h * r
    im = Image.new("RGB", (W, H), (255, 255, 255))
    lw = int(W * 0.40); lh = int(logo.size[1] * lw / logo.size[0])
    lg = logo.resize((lw, lh), Image.LANCZOS)
    top = int(H * 0.40 - lh / 2)
    im.paste(lg, ((W - lw) // 2, top), lg)
    d = ImageDraw.Draw(im); f = ImageFont.truetype(FONT, int(W * 0.062))
    t = "SiteWalk 360"; tw = d.textlength(t, font=f)
    d.text(((W - tw) / 2, top + lh + W * 0.07), t, font=f, fill=NAVY)
    name = f"splash-{W}x{H}.png"
    im.quantize(colors=64, method=Image.Quantize.MEDIANCUT).save("docs/icons/splash/" + name, optimize=True)
    links.append(f'  <link rel="apple-touch-startup-image" media="screen and (device-width: {w}px) and (device-height: {h}px) and (-webkit-device-pixel-ratio: {r}) and (orientation: portrait)" href="icons/splash/{name}">')
print("\n".join(links))
