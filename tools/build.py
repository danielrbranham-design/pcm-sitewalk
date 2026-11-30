"""Build all sample data into ../docs/data.  Usage: python3 build.py [--plans-only] [--width 4096]"""
import json, os, sys, subprocess, math
from multiprocessing import Pool
from PIL import Image
import scene as S
import plan as PL

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DATA = os.path.join(ROOT, "docs", "data")
TMP = os.path.join(os.path.dirname(__file__), "_build")
WIDTH = 4096


def plans():
    os.makedirs(TMP, exist_ok=True)
    args = []
    for sd in S.SHEETS:
        proj = next(p for p in S.PROJECTS if p["id"] == sd["project"])
        L = S.get_level(sd["level"])
        svg = PL.draw_sheet(sd, proj, L)
        f = os.path.join(TMP, sd["id"] + ".svg")
        open(f, "w").write(svg)
        args += [f, os.path.join(TMP, sd["id"] + ".png")]
    subprocess.run(["node", os.path.join(os.path.dirname(__file__), "rasterize.js")] + args, check=True)
    for sd in S.SHEETS:
        d = os.path.join(DATA, sd["id"])
        os.makedirs(d, exist_ok=True)
        im = Image.open(os.path.join(TMP, sd["id"] + ".png")).convert("RGB")
        im.quantize(colors=96, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(os.path.join(d, "plan.png"), optimize=True)
        im.resize((2400, 1600), Image.LANCZOS).save(os.path.join(d, "plan-md.jpg"), quality=82, optimize=True, progressive=True)
        im.resize((720, 480), Image.LANCZOS).save(os.path.join(d, "thumb.jpg"), quality=80, optimize=True)


def job(a):
    from render360 import Renderer
    sd_id, level, d, i, x, y, out, prev = a
    global _R
    if "_R" not in globals():
        _R = Renderer(WIDTH)
    _R.render(S.get_level(level), d, (x, y, 1.65), out, prev, quality=74)
    return out


def heading(p0, p1):
    return round(math.degrees(math.atan2(p1[0] - p0[0], p1[1] - p0[1])) % 360, 1)


def manifest_and_jobs():
    jobs = []
    projects = []
    for proj in S.PROJECTS:
        pj = dict(id=proj["id"], name=proj["name"], short=proj["short"], address=proj["address"], job=proj["job"], gc=proj["gc"], sheets=[])
        for sid in proj["sheets"]:
            sd = next(s for s in S.SHEETS if s["id"] == sid)
            sh = dict(id=sid, number=sd["number"], title=sd["title"], width=4800, height=3200,
                      plan=f"data/{sid}/plan.png", planMd=f"data/{sid}/plan-md.jpg", thumb=f"data/{sid}/thumb.jpg",
                      pxPerMeter=sd["s"], captures=[])
            for di, ((date, t0), route) in enumerate(zip(sd["dates"], sd["routes"])):
                cap = dict(id=f"{sid}-{date}", date=date, pins=[])
                hh, mm = map(int, t0.split(":"))
                secs = hh * 3600 + mm * 60
                for i, (x, y) in enumerate(route):
                    nxt = route[i + 1] if i + 1 < len(route) else None
                    prv = route[i - 1] if i else None
                    hd = heading((x, y), nxt) if nxt else heading(prv, (x, y))
                    if i > 0:
                        secs += int(math.hypot(x - prv[0], y - prv[1]) / 1.0 * 1.0 + 9 + (i * 7) % 11)
                    ts = f"{date}T{secs//3600:02d}:{(secs//60)%60:02d}:{secs%60:02d}"
                    rel = f"data/{sid}/{date}/p{i+1:02d}"
                    cap["pins"].append(dict(id=f"{sid}-{date}-{i+1:02d}", n=i + 1, x=round(sd["ox"] + x * sd["s"], 1),
                                            y=round(sd["oy"] - y * sd["s"], 1), m=[x, y], t=ts, heading=hd,
                                            pano=rel + ".jpg", preview=rel + "-prev.jpg"))
                    jobs.append((sid, sd["level"], di, i, x, y, os.path.join(ROOT, "docs", rel + ".jpg"), os.path.join(ROOT, "docs", rel + "-prev.jpg")))
                sh["captures"].append(cap)
            pj["sheets"].append(sh)
        projects.append(pj)
    return dict(generated="sample", projects=projects), jobs


PREFIX = {"m101": "L1", "m102": "L2", "m201": "MR", "m101g": "G"}


def capture_points(man):
    """Sample data in the Capture Points model: fixed points per sheet (from the first walk's route),
    each walk maps point -> photo. Later walks were rendered from slightly different spots, so each
    photo is assigned to its nearest point (one photo per point)."""
    out = dict(format="pcm-sitewalk-sample", version=2, projects=[], sheets=[], walks=[])
    for p in man["projects"]:
        out["projects"].append({k: p[k] for k in ("id", "name", "short", "address", "job", "gc")})
        for sh in p["sheets"]:
            pre = PREFIX[sh["id"]]
            base = sh["captures"][0]["pins"]
            pts = [dict(id=f'{sh["id"]}-pt{i+1:02d}', label=f"{pre}-{i+1:02d}", x=q["x"], y=q["y"]) for i, q in enumerate(base)]
            out["sheets"].append(dict(id=sh["id"], projectId=p["id"], number=sh["number"], name=sh["title"], prefix=pre,
                                      w=sh["width"], h=sh["height"], plan=sh["plan"], planMd=sh["planMd"], thumb=sh["thumb"],
                                      pxPerMeter=sh["pxPerMeter"], heading=dict(mode="fixed", offset=0), points=pts))
            for cap in sh["captures"]:
                free = list(cap["pins"])
                shots, taps = [], []
                for pt in pts:
                    best = min(free, key=lambda q: (q["x"] - pt["x"]) ** 2 + (q["y"] - pt["y"]) ** 2) if free else None
                    if not best or ((best["x"] - pt["x"]) ** 2 + (best["y"] - pt["y"]) ** 2) ** 0.5 > 3.5 * sh["pxPerMeter"]:
                        continue
                    free.remove(best)
                    shots.append(dict(id=f'{cap["id"]}-{pt["label"]}', pointId=pt["id"], pano=best["pano"], preview=best["preview"], takenAt=best["t"]))
                    taps.append(dict(pointId=pt["id"], t=best["t"]))
                out["walks"].append(dict(id=cap["id"], sheetId=sh["id"], date=cap["date"], status="done",
                                         heading=dict(mode="fixed", offset=0), taps=taps, shots=shots))
    return out


if __name__ == "__main__":
    if "--width" in sys.argv:
        WIDTH = int(sys.argv[sys.argv.index("--width") + 1])
    man, jobs = manifest_and_jobs()
    os.makedirs(DATA, exist_ok=True)
    json.dump(capture_points(man), open(os.path.join(DATA, "projects.json"), "w"), indent=1)
    if "--json-only" in sys.argv:
        sys.exit()
    plans()
    if "--plans-only" in sys.argv:
        sys.exit()
    for j in jobs:
        os.makedirs(os.path.dirname(j[6]), exist_ok=True)
    only = [a for a in sys.argv if a.startswith("--only=")]
    if only:
        jobs = [j for j in jobs if j[0] == only[0][7:]]
    with Pool(4) as p:
        for k, out in enumerate(p.imap_unordered(job, jobs)):
            print(f"{k+1}/{len(jobs)} {os.path.relpath(out, ROOT)}", flush=True)
