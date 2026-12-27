"""Cross-check the maker kit against the public pin without a geometry kernel."""
from __future__ import annotations

import hashlib
import io
import itertools
import json
import math
import struct
import sys
import unittest
import zipfile
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/dev"))
from fold_case import BED, DIAMETERS, EDGES, PALETTE, WINDOW, plan_plates, recipe  # noqa: E402

STUDIO = ROOT / "apps/studio"
OUT = STUDIO / "public/sets/nesting-vessel/fold"


def sha(data):
    return hashlib.sha256(data).hexdigest()


class TestFoldCase(unittest.TestCase):
    def setUp(self):
        self.design = recipe()
        self.plates = plan_plates(self.design)

    def test_stock_limits_and_demand(self):
        expected = Counter(item["part"] for item in self.design.uses)
        placed = Counter()
        self.assertEqual(len(self.plates), 19)
        for plate in self.plates:
            self.assertLessEqual(len(plate["colors"]), 4)
            self.assertEqual({plate["material"]}, {PALETTE[c][0] for c in plate["colors"]})
            prior = []
            accent = any(i["part"] in {"L1", "C2", "C3", "C4", "C5"} for i in plate["items"])
            if accent or len(plate["colors"]) > 1:
                cx, cy, side = plate["reserve"]
                self.assertEqual(side, 60)
                self.assertGreaterEqual(min(cx, cy, BED-cx, BED-cy), 8+side/2)
                prior.append((cx, cy, side, side))
            for item in plate["items"]:
                part = self.design.leaves[item["part"]]
                placed[part.id] += 1
                self.assertIn(part.stock, plate["colors"])
                self.assertTrue(14 <= part.width <= 240 and 8 <= part.length <= 240)
                self.assertTrue(.6 <= part.thickness <= 1.6)
                self.assertIn(item["rotate"], (0, 90))
                w, h = (part.length, part.width) if item["rotate"] else (part.width, part.length)
                x, y = item["x"], item["y"]
                self.assertGreaterEqual(min(x-w/2, y-h/2, BED-x-w/2, BED-y-h/2), (BED-WINDOW)/2-1e-5)
                for px, py, pw, ph in prior:
                    self.assertGreaterEqual(max(abs(x-px)-(pw+w)/2, abs(y-py)-(ph+h)/2), 4-1e-5)
                prior.append((x, y, w, h))
        self.assertEqual(placed, expected)
        self.assertEqual([p["material"] for p in self.plates[:2]], ["PLA", "TPU"])
        self.assertEqual([p["id"] for p in self.plates[-2:]], ["18-cue_es", "19-cue_en"])
        self.assertEqual(len(self.plates[-1]["items"]), 5)

    def test_stepped_rack_and_card_overlap(self):
        parts = self.design.leaves
        top = 85
        for i in range(5, 1, -1):
            card = parts[f"C{i}"]
            self.assertEqual(card.length, 138)
            self.assertEqual(card.width * (2 if i == 2 else 1), 169-EDGES[i-1])
            self.assertAlmostEqual(parts[f"R{i-1}"].width+.8, top)
            self.assertAlmostEqual(parts[f"P{i}"].width/2 - 2, 12)
            self.assertEqual(parts[f"P{i}"].ordinal, i)
            top += card.thickness + parts[f"P{i}"].thickness
        self.assertLess(top+.8, 92)  # includes inside lid tie
        for i, d in enumerate(DIAMETERS, 1):
            self.assertEqual(EDGES[i]-EDGES[i-1], d+12)
            feet = parts[f"F{i}"].length if i != 5 else 0
            self.assertAlmostEqual(.8+feet+parts[f"D{i}"].thickness+d+.6, 82.2)
            self.assertGreater(85-82.2, 2)
            self.assertGreater(25.4, math.hypot(parts[f"EN{i}"].width, parts[f"EN{i}"].length))

    def test_trial_roll_and_bond_marks(self):
        # At intermediate angles the far land may lift clear of the wall.
        # It must not travel through it. Only bond that land at 90°.
        kit = json.loads((OUT/"case.json").read_bytes())
        gap = self.design.leaves["T1"].thickness
        web = kit["joints"]
        for i in range(13):
            angle = i*math.pi/24
            c, s = math.cos(angle), math.sin(angle)
            for track in web.values():
                x, y = track[i]
                self.assertGreaterEqual(y, -1e-4)
                along = (x-gap)*c + (y+gap)*s
                normal = -(x-gap)*s + (y+gap)*c - gap
                if along >= gap:
                    self.assertGreaterEqual(normal, -1e-4)
        for key, distance in [("-9000,600", 11.4), ("-3000,600", 5.4)]:
            x, y = web[key][-1]
            self.assertAlmostEqual(gap-x, distance, places=1)
            self.assertEqual(y, 0)
        for key, height in [("3000,600", 4.2), ("9000,600", 10.2)]:
            x, y = web[key][-1]
            self.assertAlmostEqual(y, height, places=1)
            self.assertEqual(x, 0)

    def test_rigid_stock_and_bent_strips_clear_one_another_when_packed(self):
        # Reconstruct the nominal final pose independently of the player.
        # Rigid parts are quarter-turned blocks. Enclose each sampled joint
        # segment separately so the empty space in the elbow stays empty.
        # Slings and loose clues have no fixed packed pose.
        kit = json.loads((OUT/"case.json").read_bytes())

        def rotate(point, angles):
            v = list(point)
            for i in (2, 1, 0):
                self.assertEqual(angles[i] % 90, 0)
                a, b = (i+1) % 3, (i+2) % 3
                for _ in range((angles[i]//90) % 4):
                    v[a], v[b] = -v[b], v[a]
            return v

        def place(point, use):
            v = rotate(point, use["rotation"])
            v = [a+b for a, b in zip(v, use["position"])]
            if "turn" in use:
                rel = [a-b for a, b in zip(v, use["pivot"])]
                v = [a+b for a, b in zip(rotate(rel, use["turn"]), use["pivot"])]
            if use["group"] == "lid":
                v = [v[0], kit["lid_seat_mm"]-v[1], -v[2]]
            return v

        def segments(leaf):
            if leaf.detail != "flex":
                yield [(leaf.width*k, leaf.thickness*k, leaf.length*k) for k in (-.5, .5)]
                return
            cuts = [-9000, *range(-3000, 3001, 500), 9000]
            for x0, x1 in itertools.pairwise(cuts):
                h = 600 if x0 == -9000 or x1 == 9000 else 400
                yield [(*kit["joints"][f"{x},{y}"][-1], z)
                       for x, y, z in itertools.product((x0, x1), (0, h), (-leaf.length/2, leaf.length/2))]

        prior = []
        for use in self.design.uses:
            if use["group"].startswith(("trial", "sling", "clue-")):
                continue
            name = use["part"]
            boxes = []
            for points in segments(self.design.leaves[name]):
                box = [(min(axis), max(axis)) for axis in zip(*(place(p, use) for p in points))]
                for other, bounds in prior:
                    if all(min(b, d)-max(a, c) > 1e-4 for (a, b), (c, d) in zip(box, bounds)):
                        self.fail(f"{name} overlaps {other} in the packed case at {box} and {bounds}")
                boxes.append((name, box))
            prior.extend(boxes)

    def test_print_sections_in_the_flat_orientation(self):
        # Inspect the actual STL at the centre of each 0.2 mm layer. This
        # detects lost web or letter layers before extrusion settings enter.
        def contours(data, height):
            graph = {}
            for triangle in struct.iter_unpack("<12fH", data[84:]):
                vertices = [triangle[i:i+3] for i in (3, 6, 9)]
                segment = []
                for a, b in zip(vertices, vertices[1:]+vertices[:1]):
                    if min(a[2], b[2]) < height < max(a[2], b[2]):
                        t = (height-a[2])/(b[2]-a[2])
                        segment.append(tuple(round(a[j]+(b[j]-a[j])*t, 5) for j in (0, 1)))
                if segment:
                    a, b = segment
                    if a != b:
                        graph.setdefault(a, set()).add(b)
                        graph.setdefault(b, set()).add(a)
            self.assertTrue(all(len(neighbours) == 2 for neighbours in graph.values()))
            loops = []
            while graph:
                queue, loop = [next(iter(graph))], set()
                while queue:
                    v = queue.pop()
                    if v not in loop:
                        loop.add(v)
                        queue.extend(graph.pop(v))
                xs, ys = zip(*loop)
                loops.append((min(xs), max(xs), min(ys), max(ys)))
            return sorted(loops)

        with zipfile.ZipFile(OUT/"A1-fold-flat.zip") as package:
            for key in ("T1", "T2"):
                body = package.read("parts/"+key+".stl")
                self.assertEqual([len(contours(body, i*.2+.1)) for i in range(7)], [1]*6+[0])
            strip = package.read("parts/T3.stl")
            self.assertEqual(contours(strip, .1), [(-9, 9, -11, 11)])
            self.assertEqual(contours(strip, .3), contours(strip, .1))
            self.assertEqual(contours(strip, .5), [(-9, -3, -11, 11), (3, 9, -11, 11)])
            self.assertFalse(contours(strip, .7))
            for key, leaf in self.design.leaves.items():
                if not leaf.detail.startswith("cue_"):
                    continue
                tile = package.read("parts/"+key+".stl")
                self.assertEqual(len(contours(tile, .5)), 1)
                dots = contours(tile, .7)
                self.assertGreater(len(dots), 24, key)
                self.assertEqual(dots, contours(tile, .9))
                self.assertFalse(contours(tile, 1.1))
                self.assertEqual(sum(top < -2 for _, _, _, top in dots), leaf.ordinal, key)
                for left, right, bottom, top in dots:
                    self.assertAlmostEqual(right-left, .72, places=4)
                    self.assertAlmostEqual(top-bottom, .72, places=4)

    def test_all_float32_web_vertices_resolve_to_bend_samples(self):
        # Read the actual glTF positions as a viewer would. Rounding the
        # double-precision CAD source directly loses half-micron ties.
        kit = json.loads((OUT/"case.json").read_bytes())
        binary = (OUT/"case.glb").read_bytes()
        self.assertEqual(binary[:4], b"glTF")
        size = struct.unpack_from("<I", binary, 12)[0]
        document = json.loads(binary[20:20+size])
        seen = set()
        for node in document["nodes"]:
            name = node.get("name")
            if name not in kit["parts"] or kit["parts"][name]["detail"] != "flex":
                continue
            seen.add(name)
            mesh = document["meshes"][node["mesh"]]
            for primitive in mesh["primitives"]:
                idx = primitive["attributes"]["POSITION"]
                attr = document["accessors"][idx]
                self.assertEqual((attr["componentType"], attr["type"]), (5126, "VEC3"))
                view = document["bufferViews"][attr["bufferView"]]
                start = 28+size+view.get("byteOffset", 0)+attr.get("byteOffset", 0)
                for j in range(attr["count"]):
                    offset = start+j*view.get("byteStride", 12)
                    x, y, _ = struct.unpack_from("<fff", binary, offset)
                    key = ",".join(str(math.floor(v*1e6+.5)) for v in (x, y))
                    self.assertIn(key, kit["joints"], name+" "+key)
                    self.assertEqual(len(kit["joints"][key]), 13)
        self.assertEqual(seen, {k for k, leaf in self.design.leaves.items() if leaf.detail == "flex"})

    def test_retained_data_and_each_portable_build_item(self):
        kit = json.loads((OUT/"case.json").read_bytes())
        self.assertEqual(kit["pin"], json.loads(
            (STUDIO/"src/components/nesting/figures.json").read_bytes())["pin"])
        self.assertEqual(kit["uses"], self.design.uses)
        self.assertEqual(kit["source"]["pin"], kit["pin"])
        self.assertEqual(kit["model_sha256"], sha((OUT/"case.glb").read_bytes()))
        self.assertEqual(kit["zip_sha256"], sha((OUT/"A1-fold-flat.zip").read_bytes()))
        self.assertEqual(len(kit["plates"]), len(self.plates))
        with zipfile.ZipFile(OUT/"A1-fold-flat.zip") as package:
            self.assertEqual(json.loads(package.read("case.json")),
                             {k: v for k, v in kit.items() if k != "zip_sha256"})
            for name, native in self.design.leaves.items():
                data = package.read(f"parts/{name}.stl")
                self.assertEqual(kit["parts"][name]["params"], native.params)
                self.assertEqual(sha(data), kit["parts"][name]["sha256"])
                self.assertEqual(len(data), 84+50*struct.unpack_from("<I", data, 80)[0])
            for plate, recorded in zip(self.plates, kit["plates"], strict=True):
                self.assertEqual(plate, {k: v for k, v in recorded.items() if k != "sha256"})
                data = package.read(f'plates/{plate["id"]}.3mf')
                self.assertEqual(recorded["sha256"], sha(data))
                if "trial" in plate["id"]:
                    self.assertEqual(data, (OUT/(plate["id"]+".3mf")).read_bytes())
                with zipfile.ZipFile(io.BytesIO(data)) as model:
                    xml = ET.fromstring(model.read("3D/3dmodel.model"))
                    self.assertEqual(xml.attrib["unit"], "millimeter")
                    ids = {o.get("id"): o.get("name") for o in xml.findall(".//{*}object")}
                    for node, expected in zip(xml.findall(".//{*}item"), plate["items"], strict=True):
                        self.assertEqual(ids[node.get("objectid")], expected["part"])
                        transform = [float(k) for k in node.get("transform").split()]
                        self.assertEqual(transform[-3:], [expected["x"], expected["y"], 0])
                        self.assertEqual(transform[:2], [0, 1] if expected["rotate"] else [1, 0])


if __name__ == "__main__":
    unittest.main()
