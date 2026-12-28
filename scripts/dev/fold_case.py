"""One telescope assembled from printable leaves, authored in millimetres.

Coordinates use X along the case, Y up and Z towards the viewer. The floor
inside the base is Y=0. A wall pivots about the outside edge of the bottom
sheet. Its flat gap equals one sheet thickness, so it seats on the sheet
when upright. The lid is built open side up and inverted only for packing.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass

PALETTE = {
    "ink": ("PLA", "#29282b"),
    "ivory": ("PLA", "#f5e8ce"),
    "gold": ("PLA", "#c79a4e"),
    "flex": ("TPU", "#323036"),
}
ANIMALS = ["mouse", "fox", "jaguar", "zebra", "elephant"]
DIAMETERS = [32, 44, 56, 68, 80]
CENTRES = [-148, -98, -36, 38, 124]
EDGES = [-170, -126, -70, -2, 78, 170]
PROMPTS = {"es": ["COLA", "FLOR", "RAYA", "SALA", "HILO"],
           "en": ["TAIL", "ROSE", "LINE", "ROOM", "CORD"]}


@dataclass(frozen=True)
class Leaf:
    id: str
    stock: str
    width: float
    length: float
    thickness: float
    detail: str = "plain"
    ordinal: int = 1

    @property
    def params(self):
        values = {k: v for k, v in asdict(self).items() if k not in ("id", "stock")}
        values["detail"] = str(("plain", "flex", "crest", "pull", "cue_es", "cue_en").index(self.detail))
        return values


class Recipe:
    def __init__(self):
        self.leaves = {}
        self.uses = []

    def add(self, group, key, size, pos, phase, *, stock="ink", detail="plain",
            ordinal=1, rotation=(0, 0, 0), pivot=None, turn=None, bend=None):
        leaf = Leaf(key, stock, *[round(v, 3) for v in size], detail, ordinal)
        if self.leaves.setdefault(key, leaf) != leaf:
            raise ValueError(f"inconsistent print definition for {key}")
        item = dict(group=group, part=key, position=[round(v, 4) for v in pos],
                    rotation=list(rotation), phase=phase)
        if pivot is not None:
            item.update(pivot=pivot, turn=turn)
        if bend:
            item["bend"] = bend
        self.uses.append(item)

    def joint(self, group, key, length, pos, phase, yaw=0, *, rotation=None):
        self.add(group, key, (18, length, .6), pos, phase, stock="flex", detail="flex",
                 rotation=rotation or (0, yaw, 0), bend="quarter")

    def trial(self):
        self.add("trial", "T1", (36, 28, 1.2), (0, -.6, 0), 0)
        self.add("trial", "T1", (36, 28, 1.2), (37.2, -.6, 0), 1,
                 pivot=[18, -1.2, 0], turn=[0, 0, 90])
        self.add("trial", "T2", (26, 26, 1.2), (3.8, 13, -13.2), 2,
                 rotation=(90, 0, 0))
        self.joint("trial", "T3", 22, (16.8, 0, 0), 1)

    def shell(self, lid):
        group, code = ("lid", "L") if lid else ("case", "B")
        w, d, h = (347, 147, 32) if lid else (340, 140, 92)
        a, b = w / 2 + 1.2, d / 2 + 1.2
        for sign in (-1, 1):
            self.add(group, code+"1", (a, b*2, 1.2), (sign*a/2, -.6, 0), 0)
            for side in (-1, 1):
                self.add(group, code+"2", (a, h, 1.2),
                         (sign*a/2, -.6, side*(b+1.2+h/2)), 2,
                         pivot=[0, -1.2, side*b], turn=[-90*side, 0, 0])
                self.joint(group, code+"4", 146 if lid else 140,
                           (sign*a/2, 0, side*d/2), 2, -90*side)
                # Vertical stays go in last. Keep the lands off the floor hinges.
                self.joint(group, code+"6", 16 if lid else 64,
                           (sign*w/2, h/2+3, side*d/2), 4,
                           rotation=(-side*90, 0 if sign > 0 else 180, 0))
            self.add(group, code+"3", (h, d, 1.2),
                     (sign*(a+1.2+h/2), -.6, 0), 3,
                     pivot=[sign*a, -1.2, 0], turn=[0, 0, 90*sign])
            self.joint(group, code+"5", 114 if lid else 108,
                       (sign*w/2, 0, 0), 3, 0 if sign > 0 else 180)
            # Tie the two long skirts on the inside before lifting them.
            self.add(group, code+"7", (20, h-16, .8),
                     (0, .4, sign*(b+1.2+h/2)), 1,
                     pivot=[0, -1.2, sign*b], turn=[-90*sign, 0, 0])
        if lid:
            self.add(group, "L8", (18, 144, .8), (0, -1.6, 0), 5,
                     stock="gold", detail="crest")
            self.add(group, "L9", (36, 118, .8), (0, .4, 0), 1)
        else:
            self.add(group, "B8", (170, 118, .8), (0, .4, 0), 1)
            for sign in (-1, 1):
                self.add(group, "B9", (74, 118, .8), (sign*122, .4, 0), 1)

    def interior(self):
        # Four staggered divider tops and two ledges register the card stack.
        for i, x in enumerate(EDGES[1:-1]):
            top = 85 + (3-i)*1.4
            h = top - .8
            self.add("rack", f"R{i+1}", (h, 118, 1.2), (x, .8+h/2, 0), 1, rotation=(0, 0, 90))
            self.joint("rack", "R5", 96, (x-.6, .8, 0), 1)
        for x in (-169.4, 169.4):
            self.add("rack", "R6", (73, 114, 1.2), (x, 48.5, 0), 1, rotation=(0, 0, 90))
        self.add("rack", "R7", (114, 10, 1.2), (168.2, 80, 0), 1, rotation=(-90, 0, 90))
        for i, (d, x) in enumerate(zip(DIAMETERS, CENTRES), 1):
            floor = 81.6 - d
            h = 80 - d
            # D5 sits directly on the liner. Leave 5 mm to both wall
            # returns so its edges stay off the bent ends of B4 and B5.
            w, length = (d+8, 132) if h else (d+2, 130)
            self.add("deck", f"D{i}", (w, length, .8), (x, floor-.4, 0), 2, stock="ivory")
            for sign in (-1, 1):
                if h:
                    # The feet tuck under the shelf. The last shelf sits on the liner.
                    # Both flexible lands lie outside the legs. Keep the two
                    # inside faces free even on the 40 mm mouse shelf.
                    spot = x+sign*(d/2-7)
                    self.add("deck", f"F{i}", (114, h, .8), (spot, .8+h/2, 0), 2,
                             stock="ivory", rotation=(-90, 0, 90))
                    self.joint("deck", "F5", 98, (spot+sign*.4, floor-.8, 0), 2,
                               rotation=(0, 0, 180) if sign > 0 else (180, 0, 0))
                self.add("deck", f"E{i}", (min(d+6, w), 8, .8),
                         (x, floor+4, sign*(.75*d+3.4)), 3, stock="ivory", rotation=(90, 0, 0))
            self.add("sling", f"S{i}", (68+i*32, 12, .6), (x, floor+.3, 0), 4, stock="flex")

    def cards(self):
        for stage in range(2, 6):
            x = EDGES[stage-1]
            width = 169-x
            group = f"screen-{stage}"
            y = 85 + (5-stage)*1.4
            split = 2 if stage == 2 else 1
            for i in range(split):
                self.add(group, f"C{stage}", (width/split, 138, .8),
                         (x+(i+.5)*width/split, y+.4, 0), stage)
            if stage == 2:
                self.add(group, "C6", (16, 134, .6), (x+width/2, y+1.1, 0), stage, stock="gold")
            else:
                self.add(group, "C7", (118, 8, .6), (165, y+1.1, 0), stage, rotation=(0, 90, 0))
            self.add(group, f"P{stage}", (28, 14, .6), (x+2, y+1.1, 42), stage,
                     stock="gold", detail="pull", ordinal=stage)
        for lang in PROMPTS:
            for i, x in enumerate(CENTRES, 1):
                self.add("clue-"+lang, f"{lang.upper()}{i}", (16, 11, .6), (x, 0, 0), i,
                         detail="cue_"+lang, ordinal=i)


def recipe():
    result = Recipe()
    result.trial()
    result.shell(False)
    result.shell(True)
    result.interior()
    result.cards()
    return result


# One physical print is one plate. Separate trials, alternate languages and
# flexible feed before packing. Quarter turns keep every Z=0 bed face intact.
BED, WINDOW, GUTTER = 256, 240, 4


def session(leaf):
    if leaf.id.startswith("T"):
        return "trial-" + ("flex" if leaf.stock == "flex" else "rigid")
    if leaf.detail.startswith("cue_"):
        return leaf.detail
    return leaf.stock


DECORATED = {"L1", "C2", "C3", "C4", "C5"}
TOWER = 60


def spare_corner(items, design):
    """Reserve one square beside the print for a possible prime tower.

    Return None for single-colour stock, [] if the extra space would be
    lost, or the square centre in the same bed coordinates as the leaves.
    """
    if not any(i["part"] in DECORATED or design.leaves[i["part"]].detail.startswith("cue_") for i in items):
        return None
    for sx in (1, -1):
        for sy in (1, -1):
            limit = WINDOW/2 - TOWER - GUTTER
            for item in items:
                part = design.leaves[item["part"]]
                w, h = (part.length, part.width) if item["rotate"] else (part.width, part.length)
                if sx*(item["x"]-BED/2)+w/2 > limit and sy*(item["y"]-BED/2)+h/2 > limit:
                    break
            else:
                return [BED/2 + direction*(WINDOW-TOWER)/2 for direction in (sx, sy)]
    return []


def plan_plates(design):
    groups = {}
    for item in design.uses:
        leaf = design.leaves[item["part"]]
        groups.setdefault(session(leaf), []).append(leaf)
    plates = []
    for group in ("trial-rigid", "trial-flex", "ink", "ivory", "gold", "flex", "cue_es", "cue_en"):
        pack = []
        for leaf in sorted(groups[group], key=lambda p: -max(p.width, p.length)):
            choices = []
            for index, plate in enumerate(pack):
                for slot, (x, z, w, h) in enumerate(plate["space"]):
                    for rotated in (False, True):
                        a, b = (leaf.length, leaf.width) if rotated else (leaf.width, leaf.length)
                        if a <= w+1e-6 and b <= h+1e-6:
                            candidate = dict(part=leaf.id, x=x+a/2, y=z+b/2, rotate=rotated)
                            if spare_corner(plate["items"] + [candidate], design) == []:
                                continue
                            choices.append((w*h-a*b, min(w-a, h-b), index, slot, rotated, a, b))
            if choices:
                _, _, index, slot, rotated, a, b = min(choices)
            else:
                if max(leaf.width, leaf.length) > WINDOW:
                    raise ValueError(f"{leaf.id} exceeds the reserved work area")
                index, slot, rotated, a, b = len(pack), 0, False, leaf.width, leaf.length
                margin = (BED-WINDOW)/2
                pack.append({"space": [(margin, margin, WINDOW, WINDOW)], "items": []})
            plate = pack[index]
            x, z, w, h = plate["space"].pop(slot)
            plate["items"].append({"part": leaf.id, "x": round(x+a/2, 3),
                                   "y": round(z+b/2, 3), "rotate": 90 if rotated else 0})
            # Keep the largest possible free rectangle on the long side.
            rw, rh = w-a-GUTTER, h-b-GUTTER
            right = (x+a+GUTTER, z, rw, h if rw*h > rh*w else b)
            above = (x, z+b+GUTTER, a if rw*h > rh*w else w, rh)
            plate["space"].extend(rect for rect in (right, above) if min(rect[2:]) >= 8)
        for plate in pack:
            items = plate["items"]
            colors = sorted({design.leaves[i["part"]].stock for i in items})
            if group.startswith("cue_"):
                colors.append("gold")
            for axis in ("x", "y"):
                def span(item):
                    p = design.leaves[item["part"]]
                    return p.width if (axis == "x") != bool(item["rotate"]) else p.length

                low = min(i[axis] - span(i)/2 for i in items)
                high = max(i[axis] + span(i)/2 for i in items)
                shifted = [{**i, axis: round(i[axis] + (BED-low-high)/2, 3)} for i in items]
                if spare_corner(shifted, design) != []:
                    items = shifted
            materials = {PALETTE[c][0] for c in colors}
            if len(materials) != 1 or len(colors) > 4:
                raise ValueError(f"split incompatible print session {group}")
            output = dict(id=f"{len(plates)+1:02d}-{group}", colors=colors,
                          material=materials.pop(), items=items)
            corner = spare_corner(items, design)
            if corner is not None:
                if not corner:
                    raise ValueError(f"no room for an accent on {group}")
                output["reserve"] = [*corner, TOWER]
            plates.append(output)
    return plates
