"""Shared scene model for the sample data.

One description of each floor (walls, grid, ducts, pipes, equipment, ...) drives BOTH
the 2D mechanical plan (plan.py) and the synthetic 360 renders (render360.py), so the
equipment tags / grid labels / room signs you see in a 360 match the drawing.

Units: meters. x = east, y = north, z = up. Plan sheets are drawn north-up.
Every element has a phase `ph`: the capture-date index from which it exists.
All project names, addresses and tags are fictional sample data.
"""
import math

IN = 0.0254


def W(x0, y0, x1, y1, kind="part", t=None, openings=(), name=None):
    if t is None:
        t = 0.3 if kind in ("ext", "cmu") else 0.15
    return dict(x0=x0, y0=y0, x1=x1, y1=y1, kind=kind, t=t, openings=list(openings))


def door(s, width=0.95, swing=1):
    return (s, s + width, "door", swing)


def opening(s0, s1):
    return (s0, s1, "open", 0)


def duct(kind, pts, w, h, zb, ph=0, rods_ph=None, label=True, shape="rect", tag=None):
    return dict(kind=kind, pts=pts, w=w, h=h, zb=zb, ph=ph,
                rods_ph=ph if rods_ph is None else rods_ph, label=label, shape=shape, tag=tag)


def rduct(kind, pts, d, zb, ph=0, rods_ph=None, label=True):
    return duct(kind, pts, d, d, zb, ph, rods_ph, label, shape="round")


def pipe(svc, pts, dia, ph=0, ins_ph=None, label=True):
    return dict(svc=svc, pts=pts, dia=dia, ph=ph, ins_ph=ins_ph, label=label)


def equip(tag, x0, y0, x1, y1, h, mat, ph=0, z0=0.0, shape="box", label_ph=None, desc="", plan=True):
    return dict(tag=tag, box=(x0, y0, x1, y1), h=h, mat=mat, ph=ph, z0=z0, shape=shape,
                label_ph=ph if label_ph is None else label_ph, desc=desc, plan=plan)


def sign(text, x, y, z, normal, ph=0, style="paper", w=None, h=None, until=99):
    return dict(text=text, c=(x, y, z), n=normal, ph=ph, style=style, w=w, h=h, until=until)


def prop(x0, y0, z0, x1, y1, z1, mat, ph=0, until=99):
    return dict(box=(x0, y0, z0, x1, y1, z1), mat=mat, ph=ph, until=until)


def lift(x, y, ph=0, until=99, rot=False):
    """Scissor lift (stowed): returns list of props."""
    lx, ly = (1.2, 2.4) if not rot else (2.4, 1.2)
    x0, y0 = x - lx / 2, y - ly / 2
    out = [prop(x0, y0, 0.12, x0 + lx, y0 + ly, 1.05, "lift", ph, until),
           prop(x0 + 0.05, y0 + 0.05, 0.0, x0 + lx - 0.05, y0 + ly - 0.05, 0.12, "tire", ph, until),
           prop(x0, y0, 1.05, x0 + lx, y0 + ly, 1.15, "lift_deck", ph, until)]
    # guard rails
    for (a0, b0, a1, b1) in [(x0, y0, x0 + 0.05, y0 + ly), (x0 + lx - 0.05, y0, x0 + lx, y0 + ly),
                             (x0, y0, x0 + lx, y0 + 0.05), (x0, y0 + ly - 0.05, x0 + lx, y0 + ly)]:
        out.append(prop(a0, b0, 2.05, a1, b1, 2.1, "rail", ph, until))
    for (px, py) in [(x0, y0), (x0 + lx - 0.05, y0), (x0, y0 + ly - 0.05), (x0 + lx - 0.05, y0 + ly - 0.05)]:
        out.append(prop(px, py, 1.15, px + 0.05, py + 0.05, 2.1, "rail", ph, until))
    return out


def ladder(x, y, ph=0, until=99, along="x"):
    out = []
    if along == "x":
        out.append(prop(x - 0.25, y - 0.45, 0, x + 0.25, y - 0.40, 1.8, "ladder", ph, until))
        out.append(prop(x - 0.25, y + 0.40, 0, x + 0.25, y + 0.45, 1.8, "ladder", ph, until))
        out.append(prop(x - 0.25, y - 0.45, 1.8, x + 0.25, y + 0.45, 1.88, "ladder", ph, until))
    else:
        out.append(prop(x - 0.45, y - 0.25, 0, x - 0.40, y + 0.25, 1.8, "ladder", ph, until))
        out.append(prop(x + 0.40, y - 0.25, 0, x + 0.45, y + 0.25, 1.8, "ladder", ph, until))
        out.append(prop(x - 0.45, y - 0.25, 1.8, x + 0.45, y + 0.25, 1.88, "ladder", ph, until))
    return out


def stack(x0, y0, x1, y1, h, mat, ph=0, until=99):
    return [prop(x0, y0, 0, x1, y1, 0.12, "pallet", ph, until), prop(x0 + 0.02, y0 + 0.02, 0.12, x1 - 0.02, y1 - 0.02, 0.12 + h, mat, ph, until)]


# ---------------------------------------------------------------------------
# CEDAR HOLLOW MEDICAL OFFICE BUILDING  (fictional)  - Level 1
# ---------------------------------------------------------------------------
GRID_X = {"1": 0.0, "2": 8.5, "3": 17.0, "4": 25.5, "5": 34.0, "6": 42.5, "7": 51.0}
GRID_Y = {"A": 0.0, "B": 10.8, "C": 13.2, "D": 24.0}
CS, CN = 10.8, 13.2  # corridor south / north wall lines


def ext_walls(x1, y1, windows_s=(), windows_n=(), kind="ext"):
    return [W(-0.3, -0.15, x1 + 0.3, -0.15, kind), W(-0.3, y1 + 0.15, x1 + 0.3, y1 + 0.15, kind),
            W(-0.15, -0.3, -0.15, y1 + 0.3, kind), W(x1 + 0.15, -0.3, x1 + 0.15, y1 + 0.3, kind)]


def level1():
    L = dict(id="cedar_L1", H=4.6, bbox=(0, 0, 51, 24), grid=(GRID_X, GRID_Y), stage_walls=["studs", "board_low"],
             stage_ext=["ext_sheath", "ext_insul"])
    walls = ext_walls(51, 24)
    # corridor south wall (y=10.8): lobby open, exam doors, open office opening
    walls.append(W(0, CS, 51, CS, openings=[opening(0.6, 7.9), opening(9.2, 16.2), door(18.0), door(22.3),
                                             door(26.6), opening(30.6, 33.2), opening(36.2, 40.2)]))
    walls.append(W(0, CN, 51, CN, openings=[door(2.0), door(9.6), door(13.6), door(19.0), door(26.4),
                                             door(31.0), door(36.0), door(44.2, 1.8)]))
    for x in (17.0, 21.25, 25.5, 29.75, 34.0):
        walls.append(W(x, 0, x, CS))
    walls.append(W(8.5, 0, 8.5, CS, openings=[opening(1.5, 9.0)]))
    for x in (8.5, 12.75, 17.0, 25.5, 29.75, 34.0, 42.5):
        walls.append(W(x, CN, x, 24))
    # east end of corridor has exterior glass door (window decal)
    L["walls"] = walls
    L["rooms"] = [("101", "LOBBY", 4.2, 4.4), ("102", "WAITING", 12.7, 4.4), ("103", "EXAM", 19.1, 4.4),
                  ("104", "EXAM", 23.4, 4.4), ("105", "EXAM", 27.6, 4.4), ("106", "NURSE STA.", 31.9, 4.4),
                  ("107", "OPEN OFFICE", 42.5, 4.4),
                  ("120", "CONFERENCE", 4.2, 22.9), ("121", "OFFICE", 10.6, 22.9), ("122", "OFFICE", 14.9, 22.9),
                  ("123", "STAFF BREAK", 21.2, 22.9), ("124", "RESTROOM", 27.6, 22.9), ("125", "STORAGE", 31.9, 22.9),
                  ("126", "WORKROOM", 38.2, 22.9), ("110", "MECH.", 49.9, 19.6)]
    # windows (decal on interior face of exterior wall): (x or y center, width, sill, head, side)
    win = []
    for cx in (2.2, 5.0, 12.7, 19.1, 23.4, 27.6, 31.9, 37.0, 41.0, 45.0, 49.0):
        win.append(dict(side="S", c=cx, w=1.8, z0=0.9, z1=2.7))
    win.append(dict(side="S", c=4.2, w=5.6, z0=0.1, z1=3.2))  # lobby storefront (overlaps ok)
    for cx in (4.2, 10.6, 14.9, 21.2, 38.2):
        win.append(dict(side="N", c=cx, w=1.8, z0=0.9, z1=2.7))
    win.append(dict(side="E", c=12.0, w=1.9, z0=0.0, z1=2.3, door=True))  # corridor east exit door
    win.append(dict(side="W", c=12.0, w=1.9, z0=0.0, z1=2.3, door=True))
    for cy in (4.0, 8.0):
        win.append(dict(side="E", c=cy, w=1.8, z0=0.9, z1=2.7))
    L["windows"] = win

    zs, zr = 3.45, 3.60
    ys, yr = 11.45, 12.60  # supply / return main centerlines in corridor
    D = []
    # AHU discharge -> south through mech room -> west along corridor
    D.append(duct("SA", [(45.4, 21.2), (45.4, ys)], 36, 16, zs, 0, tag="SA-1"))
    D.append(duct("SA", [(45.4, ys), (30.0, ys)], 30, 16, zs, 0))
    D.append(duct("SA", [(30.0, ys), (21.0, ys)], 24, 14, zs, 0))
    D.append(duct("SA", [(21.0, ys), (8.5, ys)], 18, 12, zs, 1, rods_ph=0))
    D.append(duct("SA", [(8.5, ys), (2.6, ys)], 14, 10, zs, 1, rods_ph=0))
    D.append(duct("RA", [(48.0, 21.2), (48.0, yr)], 30, 14, zr, 1))
    D.append(duct("RA", [(48.0, yr), (25.5, yr)], 24, 14, zr, 1))
    D.append(duct("RA", [(25.5, yr), (6.0, yr)], 18, 12, zr, 1))
    # branches to VAVs (south rooms: from supply main south; north rooms: over return, higher)
    vavs = []
    vdefs = [("VAV-1-01", 4.2, 8.6, "S"), ("VAV-1-02", 12.7, 8.6, "S"), ("VAV-1-03", 19.1, 8.8, "S"),
             ("VAV-1-04", 23.4, 8.8, "S"), ("VAV-1-05", 27.6, 8.8, "S"), ("VAV-1-06", 31.9, 8.8, "S"),
             ("VAV-1-07", 38.0, 8.6, "S"), ("VAV-1-08", 46.0, 8.6, "S"),
             ("VAV-1-09", 4.2, 15.6, "N"), ("VAV-1-10", 12.7, 15.6, "N"), ("VAV-1-11", 21.2, 15.6, "N"),
             ("VAV-1-12", 31.9, 15.6, "N"), ("VAV-1-13", 38.2, 15.6, "N")]
    for tag, x, y, side in vdefs:
        if side == "S":
            D.append(duct("SA", [(x, ys - 0.30), (x, y + 0.45)], 10, 8, zs + 0.05, 1, label=False))
        else:
            D.append(duct("SA", [(x, ys + 0.30), (x, y - 0.45)], 10, 8, 4.0 - 0.2, 1, label=False))
        vavs.append(dict(tag=tag, x=x, y=y, axis="y", ph=1, zb=zs if side == "S" else 3.55, side=side))
    L["ducts"] = D
    L["vavs"] = vavs
    L["diffusers"] = auto_diffusers(vavs, L["rooms"])
    P = []
    P.append(pipe("SPK", [(0.8, 11.95, 3.97), (50.2, 11.95, 3.97)], 4, 0))
    P.append(pipe("HWS", [(44.6, 12.0, 3.22), (3.0, 12.0, 3.22)], 2, 1, ins_ph=1))
    P.append(pipe("HWR", [(44.6, 12.2, 3.22), (3.0, 12.2, 3.22)], 2, 1, ins_ph=1))
    P.append(pipe("HWS", [(44.6, 12.0, 3.22), (44.6, 18.6, 3.22)], 2, 1, ins_ph=1, label=False))
    P.append(pipe("HWR", [(44.8, 12.2, 3.22), (44.8, 18.6, 3.22)], 2, 1, ins_ph=1, label=False))
    L["pipes"] = P
    L["equip"] = [equip("AHU-1", 43.4, 21.4, 50.0, 23.6, 2.3, "ahu", 0, z0=0.1, desc="AIR HANDLING UNIT"),
                  equip("B-1", 49.3, 14.0, 50.6, 15.4, 1.7, "boiler", 0, z0=0.1, plan=True),
                  equip("B-2", 49.3, 16.0, 50.6, 17.4, 1.7, "boiler", 0, z0=0.1, plan=True),
                  equip("P-1", 46.0, 14.4, 46.8, 15.1, 0.75, "pump", 0, z0=0.1),
                  equip("P-2", 46.0, 15.8, 46.8, 16.5, 0.75, "pump", 0, z0=0.1)]
    L["lights"] = [(x, 12.0, 2.95) for x in (5.0, 11.0, 17.0, 23.0, 29.0, 35.0, 41.0, 47.0)] + \
                  [(4.2, 5.0, 3.0), (12.7, 5.0, 3.0), (38.0, 3.5, 3.0), (44.0, 7.0, 3.0), (48.5, 3.0, 3.0),
                   (38.0, 8.0, 3.0), (19.1, 5.0, 3.0), (23.4, 5.0, 3.0), (27.6, 5.0, 3.0), (31.9, 5.0, 3.0)]
    S = []
    for num, name, door_x, wall_y, n in [("103", "EXAM", 17.65, CS, "+y"), ("104", "EXAM", 21.95, CS, "+y"),
                                         ("105", "EXAM", 26.25, CS, "+y"), ("106", "NURSE STATION", 30.3, CS, "+y"),
                                         ("121", "OFFICE", 9.25, CN, "-y"), ("122", "OFFICE", 13.25, CN, "-y"),
                                         ("123", "STAFF BREAK", 18.65, CN, "-y"), ("124", "RESTROOM", 26.05, CN, "-y"),
                                         ("125", "STORAGE", 30.65, CN, "-y"), ("126", "WORKROOM", 35.65, CN, "-y"),
                                         ("120", "CONFERENCE", 1.65, CN, "-y"), ("110", "MECHANICAL", 43.75, CN, "-y")]:
        yy = wall_y + (0.076 if n == "+y" else -0.076)
        S.append(sign(f"{num}|{name}", door_x, yy, 1.55, n, 0, "paper"))
    S.append(sign("107|OPEN OFFICE", 35.8, CS + 0.076, 1.55, "+y", 0, "paper"))
    S.append(sign("101|LOBBY", 8.1, CS + 0.076, 1.55, "+y", 0, "paper"))
    S.append(sign("EXIT", 50.99, 12.0, 2.55, "-x", 0, "exit", w=0.5, h=0.22))
    S.append(sign("NO HOT WORK|WITHOUT PERMIT", 34.08, 7.0, 1.6, "+x", 0, "paper"))
    S.append(sign("AREA C|RELEASED FOR|DRYWALL", 34.08, 4.0, 1.6, "+x", 1, "paper"))
    L["signs"] = S
    pr = []
    pr += lift(6.8, 6.0, 0, 0)
    pr += stack(39.5, 1.2, 41.9, 2.4, 0.7, "duct_stack", 0, 0)
    pr += stack(46.5, 1.0, 49.5, 2.2, 0.55, "drywall", 1)
    pr += lift(44.5, 10.0 - 1.4, 1, 1, rot=True)
    pr += ladder(16.0, 12.4, 0, 0)
    pr += [prop(40.6, 9.2, 0, 41.6, 9.8, 0.85, "gangbox", 0)]
    pr += [prop(3.0, 1.0, 0, 4.2, 2.2, 0.15, "pallet", 1, 1)]
    L["props"] = pr
    return L


def auto_diffusers(vavs, rooms):
    out = []
    for v in vavs:
        x, y = v["x"], v["y"]
        if v["side"] == "S":
            pts = [(x - 1.6, y - 2.6), (x + 1.6, y - 2.6), (x - 1.6, y - 5.8), (x + 1.6, y - 5.8)]
        else:
            pts = [(x - 1.2, y + 2.4), (x + 1.2, y + 2.4), (x, y + 5.6)]
        for p in pts:
            out.append(dict(x=p[0], y=p[1], vav=v["tag"], kind="S"))
    # a few returns
    for (_, _, rx, ry) in rooms:
        pass
    return out


# ---------------------------------------------------------------------------
# Level 2 (open office, exposed spiral duct)
# ---------------------------------------------------------------------------
def level2():
    L = dict(id="cedar_L2", H=4.3, bbox=(0, 0, 51, 24), grid=(GRID_X, GRID_Y), stage_walls=["studs", "board"],
             stage_ext=["ext_sheath", "ext_insul"])
    walls = ext_walls(51, 24)
    walls.append(W(0, CS, 51, CS, openings=[opening(1.0, 33.0), door(36.0), door(44.0)]))
    walls.append(W(0, CN, 51, CN, openings=[door(2.0), door(9.6), door(19.0), door(31.0), door(44.2, 1.8)]))
    for x in (34.0, 42.5):
        walls.append(W(x, 0, x, CS))
    for x in (8.5, 17.0, 25.5, 34.0, 42.5):
        walls.append(W(x, CN, x, 24))
    L["walls"] = walls
    L["rooms"] = [("201", "OPEN OFFICE", 17.0, 2.0), ("202", "HUDDLE", 38.2, 5.5), ("203", "COPY", 46.7, 5.5),
                  ("220", "OFFICE", 4.2, 21.0), ("221", "OFFICE", 12.7, 21.0),
                  ("222", "CONFERENCE", 21.2, 21.0), ("223", "BREAK", 29.7, 21.0), ("224", "IT", 38.2, 21.0),
                  ("225", "SHAFT / STOR.", 46.7, 21.0)]
    win = []
    for cx in range(2, 34, 3):
        win.append(dict(side="S", c=cx + 0.5, w=2.2, z0=0.8, z1=2.9))
    for cx in (38.2, 46.7):
        win.append(dict(side="S", c=cx, w=1.8, z0=0.9, z1=2.7))
    for cx in (4.2, 12.7, 21.2, 29.7):
        win.append(dict(side="N", c=cx, w=1.8, z0=0.9, z1=2.7))
    for cy in (3.0, 7.0):
        win.append(dict(side="W", c=cy, w=1.8, z0=0.9, z1=2.7))
    L["windows"] = win
    D = []
    D.append(duct("SA", [(46.2, 15.0), (46.2, 11.6)], 24, 14, 3.25, 0, label=False))
    D.append(duct("SA", [(46.2, 11.6), (33.0, 11.6)], 24, 14, 3.25, 0))
    D.append(rduct("SA", [(33.0, 11.6), (33.0, 6.0)], 22 * IN / IN, 3.0, 0))
    D.append(rduct("SA", [(33.4, 6.0), (18.0, 6.0)], 20, 3.05, 0))
    D.append(rduct("SA", [(18.0, 6.0), (2.5, 6.0)], 16, 3.15, 1, rods_ph=0))
    D.append(duct("RA", [(47.6, 15.0), (47.6, 12.7)], 22, 12, 3.4, 1, label=False))
    D.append(duct("RA", [(47.6, 12.7), (20.0, 12.7)], 22, 12, 3.4, 1))
    vavs = []
    for i, x in enumerate((6.0, 14.0, 22.0, 30.0)):
        vavs.append(dict(tag=f"VAV-2-0{i+1}", x=x, y=8.2, axis="y", ph=1 if x < 18 else 0, zb=3.15, side="S2"))
    L["vavs"] = vavs
    for v in vavs:
        D.append(rduct("SA", [(v["x"], 6.25), (v["x"], 7.75)], 8, 3.25, v["ph"], label=False))
    L["ducts"] = D
    L["diffusers"] = [dict(x=v["x"] + dx, y=v["y"] + dy, vav=v["tag"], kind="S") for v in vavs for dx, dy in
                      ((-2.2, 1.2), (2.2, 1.2), (-2.2, -4.5), (2.2, -4.5))]
    L["pipes"] = [pipe("SPK", [(0.8, 9.6, 3.85), (33.0, 9.6, 3.85)], 3, 0),
                  pipe("HWS", [(44.0, 12.0, 3.05), (3.0, 12.0, 3.05)], 1.5, 1, ins_ph=1),
                  pipe("HWR", [(44.0, 12.2, 3.05), (3.0, 12.2, 3.05)], 1.5, 1, ins_ph=1)]
    L["equip"] = []
    L["lights"] = [(x, y, 2.85) for x in (4.0, 10.0, 16.0, 22.0, 28.0) for y in (3.0, 8.0)] + \
                  [(x, 12.0, 2.85) for x in (36.0, 44.0)]
    L["signs"] = [sign("201|OPEN OFFICE", 33.92, 3.0, 1.55, "-x", 0, "paper"),
                  sign("LEVEL 2", 33.92, 8.5, 1.55, "-x", 0, "spray", w=0.9, h=0.3),
                  sign("HARD HAT|AREA", 16.93, 10.72, 1.6, "-y", 0, "paper"),
                  sign("FLOOR CLOSED|AFTER 3PM|FOR TESTING", 8.0, 10.72, 1.6, "-y", 1, "paper")]
    pr = []
    pr += lift(25.0, 9.2, 0, 0, rot=True)
    pr += stack(11.0, 1.0, 14.0, 2.2, 0.7, "duct_stack", 0, 0)
    pr += stack(26.5, 1.0, 29.5, 2.2, 0.6, "drywall", 1)
    pr += lift(9.0, 9.0, 1, 1, rot=True)
    pr += [prop(20.0, 8.9, 0, 21.0, 9.5, 0.85, "gangbox", 0)]
    L["props"] = pr
    return L


# ---------------------------------------------------------------------------
# Mechanical room 110 (enlarged plan M-201), three capture dates
# ---------------------------------------------------------------------------
def mechroom():
    L = level1()
    L = dict(L)
    L["id"] = "cedar_MR"
    L["stage_walls"] = ["studs", "board_low", "board"]
    L["stage_ext"] = ["ext_sheath", "ext_insul", "ext_insul"]
    eq = [equip("AHU-1", 43.4, 21.4, 50.0, 23.6, 2.3, "ahu", 0, z0=0.1, label_ph=0, desc="AIR HANDLING UNIT"),
          equip("B-1", 49.3, 14.0, 50.6, 15.4, 1.7, "boiler", 0, z0=0.1, label_ph=2, desc="BOILER"),
          equip("B-2", 49.3, 16.0, 50.6, 17.4, 1.7, "boiler", 0, z0=0.1, label_ph=2, desc="BOILER"),
          equip("P-1", 46.0, 14.4, 46.8, 15.1, 0.75, "pump", 0, z0=0.1, label_ph=2, desc="HW PUMP"),
          equip("P-2", 46.0, 15.8, 46.8, 16.5, 0.75, "pump", 0, z0=0.1, label_ph=2, desc="HW PUMP"),
          equip("ET-1", 47.95, 13.55, 48.55, 14.15, 1.25, "tank", 1, z0=0.1, shape="vcyl", label_ph=2, desc="EXP. TANK"),
          equip("AS-1", 48.9, 18.6, 49.3, 19.0, 1.0, "tank", 1, z0=0.6, shape="vcyl", label_ph=2, desc="AIR SEP."),
          equip("VFD-1", 42.65, 15.0, 42.95, 15.6, 0.8, "vfd", 2, z0=1.0, label_ph=2, desc="VFD P-1"),
          equip("VFD-2", 42.65, 16.0, 42.95, 16.6, 0.8, "vfd", 2, z0=1.0, label_ph=2, desc="VFD P-2"),
          equip("CP-1", 42.65, 17.4, 42.85, 18.4, 1.1, "vfd", 2, z0=0.9, label_ph=2, desc="CONTROL PANEL")]
    L["equip"] = eq
    pads = [prop(43.25, 21.25, 0, 50.15, 23.75, 0.1, "pad", 0), prop(49.1, 13.8, 0, 50.8, 17.6, 0.1, "pad", 0),
            prop(45.8, 14.2, 0, 47.0, 16.7, 0.1, "pad", 0), prop(47.8, 13.4, 0, 48.7, 14.3, 0.1, "pad", 1)]
    P = []
    zS, zR = 3.05, 2.75
    # headers
    P.append(pipe("HWS", [(43.4, 18.6, zS), (50.0, 18.6, zS)], 4, 1, ins_ph=2))
    P.append(pipe("HWR", [(43.4, 19.1, zR), (50.0, 19.1, zR)], 4, 1, ins_ph=2))
    # boilers supply/return drops
    for by in (14.7, 16.7):
        P.append(pipe("HWS", [(49.15, by, 1.2), (49.15, by, zS), (49.15, 18.6, zS)], 3, 1, ins_ph=2, label=False))
        P.append(pipe("HWR", [(48.85, by + 0.3, 0.6), (48.85, by + 0.3, zR), (48.85, 19.1, zR)], 3, 1, ins_ph=2, label=False))
        P.append(pipe("FLUE", [(50.25, by, 1.8), (50.25, by, 4.6)], 6, 1, label=False))
    # pumps: suction from HWR header, discharge to corridor HWS
    for py in (14.75, 16.15):
        P.append(pipe("HWR", [(46.4, py, 0.85), (46.4, py, 2.2), (47.6, py, 2.2), (47.6, 19.1, 2.2), (47.6, 19.1, zR)], 3, 1, ins_ph=2, label=False))
        P.append(pipe("HWS", [(45.85, py, 0.5), (45.2, py, 0.5), (45.2, py, 3.22), (44.6, py, 3.22)], 3, 1, ins_ph=2, label=False))
    P.append(pipe("HWS", [(44.6, 12.0, 3.22), (44.6, 18.6, 3.22), (44.6, 18.6, zS)], 3, 1, ins_ph=2, label=False))
    P.append(pipe("HWR", [(44.8, 12.2, 3.22), (44.8, 19.1, 3.22), (44.8, 19.1, zR)], 3, 1, ins_ph=2, label=False))
    # expansion tank & air separator
    P.append(pipe("HWR", [(48.25, 13.85, 1.35), (48.25, 13.85, 2.4), (48.25, 19.1, 2.4), (48.25, 19.1, zR)], 1.5, 1, ins_ph=2, label=False))
    P.append(pipe("HWR", [(49.1, 18.8, 1.6), (49.1, 18.8, zR + 0.1)], 4, 1, ins_ph=2, label=False))
    # AHU coil connections
    P.append(pipe("HWS", [(46.0, 18.6, zS), (46.0, 21.2, zS), (46.0, 21.2, 1.4)], 2, 1, ins_ph=2, label=False))
    P.append(pipe("HWR", [(46.5, 19.1, zR), (46.5, 21.2, zR), (46.5, 21.2, 0.9)], 2, 1, ins_ph=2, label=False))
    # gas
    P.append(pipe("G", [(50.95, 20.4, 3.6), (50.4, 20.4, 3.6), (50.4, 13.6, 3.6), (50.4, 13.6, 4.0)], 2, 1, ins_ph=2))
    for by in (14.7, 16.7):
        P.append(pipe("G", [(50.4, by + 0.5, 3.6), (50.4, by + 0.5, 1.9)], 1, 1, ins_ph=2, label=False))
    P.append(pipe("SPK", [(42.9, 13.6, 4.1), (50.6, 13.6, 4.1)], 2, 0))
    L["pipes"] = P
    D = []
    D.append(duct("SA", [(45.4, 21.2), (45.4, 11.45)], 36, 16, 3.45, 1, tag="SA-1"))
    D.append(duct("SA", [(44.6, 21.4), (46.2, 21.4)], 36, 24, 2.4, 1, label=False))
    D.append(duct("RA", [(48.0, 21.2), (48.0, 12.6)], 30, 14, 3.6, 2, rods_ph=1))
    D.append(duct("OA", [(50.98, 22.5), (49.6, 22.5)], 24, 20, 2.4, 1))
    L["ducts"] = D
    L["vavs"] = []
    L["diffusers"] = []
    L["lights"] = [(44.6, 15.4, 3.1), (48.0, 15.4, 3.1), (44.6, 19.8, 3.1), (48.0, 19.8, 3.1)]
    L["signs"] = [sign("110|MECHANICAL", 43.75, CN - 0.076, 1.55, "-y", 0, "paper"),
                  sign("CAUTION|HOT PIPING", 44.0, 23.99, 1.6, "-y", 2, "paper"),
                  sign("C-6", 42.55, 20.0, 1.6, "+x", 0, "spray", w=0.6, h=0.3),
                  sign("HOUSEKEEPING PAD|BY GC", 47.0, CN + 0.076, 1.5, "+y", 0, "paper", until=0),
                  sign("STARTUP|SCHEDULED 12/02", 42.58, 19.5, 1.55, "+x", 2, "paper")]
    pr = pads
    pr += stack(43.0, 13.6, 44.6, 14.8, 0.45, "pipe_stack", 0, 0)
    pr += ladder(47.8, 20.6, 1, 1, along="y")
    pr += [prop(42.7, 19.0, 0, 43.3, 20.0, 0.9, "gangbox", 0, 1)]
    L["props"] = pr
    return L


# ---------------------------------------------------------------------------
# NORTHGATE ELEMENTARY - GYMNASIUM ADDITION (fictional)
# ---------------------------------------------------------------------------
GX2 = {"1": 0.0, "2": 7.5, "3": 15.0, "4": 22.5, "5": 30.0}
GY2 = {"A": 0.0, "B": 8.0, "C": 16.0, "D": 24.0}


def gym():
    L = dict(id="northgate_gym", H=8.2, bbox=(0, 0, 30, 24), grid=(GX2, GY2), stage_walls=["cmu", "cmu_paint"],
             stage_ext=["cmu", "cmu_paint"], gym=True)
    walls = ext_walls(30, 24, kind="cmu")
    walls[1]["openings"] = []
    # north wall has double doors to existing school
    walls[1] = W(-0.3, 24.15, 30.3, 24.15, "cmu", openings=[(13.2, 16.8, "door2", 1)])
    L["walls"] = walls
    L["rooms"] = [("G100", "GYMNASIUM", 15.0, 12.0)]
    win = []
    for cx in (3.75, 11.25, 18.75, 26.25):
        win.append(dict(side="S", c=cx, w=5.0, z0=5.6, z1=7.2))
        win.append(dict(side="N", c=cx, w=5.0, z0=5.6, z1=7.2))
    win.append(dict(side="N", c=15.0, w=3.4, z0=0.0, z1=2.4, door=True))
    win.append(dict(side="E", c=12.0, w=1.9, z0=0.0, z1=2.3, door=True))
    L["windows"] = win
    D = []
    D.append(duct("SA", [(31.2, 8.0), (29.4, 8.0)], 36, 24, 6.7, 0, label=False))
    D.append(rduct("SA", [(29.6, 8.0), (2.0, 8.0)], 30, 6.5, 1, rods_ph=0))
    D.append(duct("SA", [(31.2, 16.0), (29.4, 16.0)], 36, 24, 6.7, 0, label=False))
    D.append(rduct("SA", [(29.6, 16.0), (2.0, 16.0)], 30, 6.5, 1))
    D.append(duct("RA", [(31.2, 12.0), (29.6, 12.0)], 48, 24, 6.4, 0, label=False))
    L["ducts"] = D
    L["vavs"] = []
    L["diffusers"] = [dict(x=x, y=y, vav="", kind="S") for x in (5.0, 11.0, 17.0, 23.0) for y in (8.0, 16.0)]
    L["pipes"] = [pipe("SPK", [(0.6, 4.0, 7.6), (29.4, 4.0, 7.6)], 4, 0),
                  pipe("SPK", [(0.6, 20.0, 7.6), (29.4, 20.0, 7.6)], 4, 1),
                  pipe("HWS", [(29.5, 1.0, 3.6), (1.2, 1.0, 3.6)], 1.5, 1, ins_ph=1),
                  pipe("HWR", [(29.5, 1.25, 3.6), (1.2, 1.25, 3.6)], 1.5, 1, ins_ph=1)]
    L["equip"] = [equip("UH-1", 0.15, 0.8, 0.85, 1.6, 0.7, "uh", 1, z0=3.0, desc="UNIT HEATER"),
                  equip("UH-2", 29.15, 0.8, 29.85, 1.6, 0.7, "uh", 1, z0=3.0, desc="UNIT HEATER"),
                  equip("RTU-G1", 30.4, 6.0, 33.6, 18.0, 2.0, "ahu", 0, z0=8.4, desc="ROOF TOP UNIT (ON ROOF)", plan=True)]
    # joists bottom chords every 2 m spanning N-S (visual)
    pr = []
    for x in [1.875 + 1.875 * i for i in range(15)]:
        pr.append(prop(x - 0.05, 0, 7.55, x + 0.05, 24, 7.62, "beam", 0))
        pr.append(prop(x - 0.04, 0, 8.05, x + 0.04, 24, 8.15, "beam", 0))
    pr += lift(9.0, 13.0, 0, 0)
    pr += lift(22.0, 11.0, 1, 1)
    pr += stack(25.5, 20.5, 28.5, 22.0, 0.5, "duct_stack", 0, 0)
    pr += [prop(1.0, 21.0, 0, 2.0, 21.6, 0.85, "gangbox", 0)]
    pr += stack(3.0, 20.0, 6.0, 21.2, 0.4, "pipe_stack", 1)
    L["props"] = pr
    L["lights"] = [(x, y, 6.0) for x in (5.0, 15.0, 25.0) for y in (5.0, 12.0, 19.0)]
    L["signs"] = [sign("GYM|G100", 7.0, 23.99, 1.6, "-y", 0, "paper"),
                  sign("NO ACCESS|SCHOOL IN SESSION", 13.0, 23.99, 1.6, "-y", 0, "paper"),
                  sign("DUCT|BY PCM", 29.99, 8.0, 5.6, "-x", 0, "spray", w=1.0, h=0.4, until=0)]
    L["no_beams_interior"] = True
    return L


# ---------------------------------------------------------------------------
# Sheets, capture dates, walk routes
# ---------------------------------------------------------------------------
def route_l1(d):
    pts = [(4.2, 3.4), (4.4, 8.0), (6.4, 12.0), (10.8, 12.0), (15.0, 12.0), (19.2, 12.0), (23.6, 12.0),
           (27.8, 12.0), (32.0, 12.0), (36.4, 12.0), (38.4, 7.6), (43.6, 5.2), (48.2, 7.8)]
    if d == 1:
        j = [(0.3, 0.2), (-0.2, -0.3), (0.0, 0.05), (0.5, -0.05), (-0.3, 0.05), (0.4, 0.0), (-0.4, -0.05),
             (0.2, 0.05), (0.5, 0.0), (-0.2, 0.05), (0.3, 0.3), (-0.5, 0.4), (0.3, -0.2)]
        pts = [(x + a, y + b) for (x, y), (a, b) in zip(pts, j)]
        pts.insert(11, (40.8, 6.4))
    return pts


SHEETS = [
    dict(project="cedar", id="m101", number="M-101", title="Level 1 HVAC Plan", level="L1",
         s=70.0, ox=380.0, oy=2330.0, region=(-4, -4, 55, 28),
         dates=[("2026-10-06", "07:42"), ("2026-11-17", "07:18")], routes=[route_l1(0), route_l1(1)]),
    dict(project="cedar", id="m102", number="M-102", title="Level 2 HVAC Plan", level="L2",
         s=70.0, ox=380.0, oy=2330.0, region=(-4, -4, 55, 28),
         dates=[("2026-10-20", "10:05"), ("2026-11-17", "08:02")],
         routes=[[(4.0, 4.0), (10.0, 4.6), (16.0, 4.0), (22.0, 4.6), (28.0, 4.2), (31.5, 9.8)],
                 [(4.3, 4.2), (10.4, 4.3), (15.8, 4.5), (22.3, 4.2), (27.6, 4.6), (31.2, 9.6)]]),
    dict(project="cedar", id="m201", number="M-201", title="Mechanical Room 110 - Enlarged Plan", level="MR",
         s=210.0, ox=500.0 - 41 * 210.0, oy=150.0 + 25.5 * 210.0, region=(41.0, 12.0, 52.5, 25.5),
         dates=[("2026-09-22", "13:10"), ("2026-10-20", "09:40"), ("2026-11-17", "07:51")],
         routes=[[(44.3, 14.4), (47.6, 17.4), (45.2, 20.0), (48.8, 20.4)],
                 [(44.2, 14.3), (47.5, 17.6), (45.0, 20.1), (48.6, 20.3)],
                 [(44.4, 14.5), (47.7, 17.5), (45.1, 19.9), (48.7, 20.4)]]),
    dict(project="northgate", id="m101g", number="M-101", title="Gymnasium HVAC Plan", level="GYM",
         s=100.0, ox=520.0, oy=2780.0, region=(-4, -4, 35, 28),
         dates=[("2026-10-13", "15:20"), ("2026-11-10", "15:05")],
         routes=[[(4.0, 4.0), (10.0, 6.0), (15.0, 11.0), (21.0, 16.0), (26.0, 20.0)],
                 [(4.4, 4.2), (10.3, 5.6), (15.2, 10.6), (20.6, 15.8), (25.6, 20.3)]]),
]

PROJECTS = [
    dict(id="cedar", name="Cedar Hollow Medical Office Building", short="Cedar Hollow MOB",
         address="1200 Sample Parkway, Anytown, USA", job="26-114", gc="Sample GC, Inc.",
         sheets=["m101", "m102", "m201"]),
    dict(id="northgate", name="Northgate Elementary - Gymnasium Addition", short="Northgate Elem. Gym",
         address="450 Placeholder Avenue, Anytown, USA", job="26-131", gc="Example Builders LLC",
         sheets=["m101g"]),
]


def get_level(key):
    return {"L1": level1, "L2": level2, "MR": mechroom, "GYM": gym}[key]()
