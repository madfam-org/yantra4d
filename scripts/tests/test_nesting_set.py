"""Offline integrity checks on the Studio subset, without installing a CAD kernel."""
import hashlib
import json
import struct
import re
import unittest
from pathlib import Path

STUDIO = Path(__file__).resolve().parents[2] / "apps/studio"
UI = STUDIO / "src/components/nesting"
ASSETS = STUDIO / "public/sets/nesting-vessel"


def read(file):
    return json.loads((UI / file).read_bytes())


def verify(file, checksum):
    blob = (ASSETS / file).read_bytes()
    if hashlib.sha256(blob).hexdigest() != checksum:
        raise AssertionError(f"stale Studio capture: {file}")
    if file.endswith((".svg", ".webp")):
        return blob
    magic, version, total, n, kind = struct.unpack_from("<4sIII4s", blob)
    if (magic, version, total, kind) != (b"glTF", 2, len(blob), b"JSON"):
        raise AssertionError(f"invalid GLB: {file}")
    doc = json.loads(blob[20:20+n])
    if any("uri" in item for item in doc["buffers"] + doc.get("images", [])):
        raise AssertionError(f"external asset in {file}")
    return {node["name"]: doc["accessors"][
        doc["meshes"][node["mesh"]]["primitives"][0]["attributes"]["POSITION"]]
        for node in doc["nodes"] if "mesh" in node}


class NestingSet(unittest.TestCase):
    def test_all_elevations_and_print_frames(self):
        catalog = read("figures.json")
        self.assertRegex(catalog["pin"], "^[0-9a-f]{40}$")
        self.assertEqual([f["diameter"] for f in catalog["figures"]], [32, 44, 56, 68, 80])
        for f in catalog["figures"]:
            name, d = f["id"], f["diameter"]
            with self.subTest(name=name):
                self.assertEqual(f["clearance"], .3)
                svg = verify(name + ".svg", f["svg"])
                self.assertIn(b'viewBox="-50 0 100 150"', svg)
                self.assertEqual(len(f["palette"]), 4)
                self.assertEqual(list(dict.fromkeys(re.findall(r"#[a-fA-F0-9]{6}", svg.decode()))), f["palette"])
                self.assertEqual(verify(name + ".webp", f["webp"])[8:12], b"WEBP")
                parts = verify(name + ".glb", f["glb"])
                self.assertEqual(set(parts), {"base", "cap"})
                self.assertAlmostEqual(parts["base"]["max"][0] * 1000, -2, delta=.02)
                self.assertAlmostEqual(parts["cap"]["min"][0] * 1000, 2, delta=.02)
                for part, height in (("base", .615 * d + 4), ("cap", .885 * d)):
                    self.assertAlmostEqual(parts[part]["min"][1], 0, places=6)
                    self.assertAlmostEqual(parts[part]["max"][1] * 1000, height, places=3)

    def test_every_gap_and_both_ring_sizes_share_the_pin(self):
        catalog, fit = read("figures.json"), read("fit.json")
        for key in ("pin", "source"):
            self.assertEqual(catalog[key], fit[key])
        gaps = list(range(15, 51, 5))
        self.assertEqual(fit["hundredths"], gaps)
        expected = {f"{f['id']}-{g}.glb": "base" for f in catalog["figures"] for g in gaps if g != 30}
        for size in [32, 80]:
            expected[f"rings-{size}-cap.glb"] = "cap"
            expected.update({f"rings-{size}-{g}.glb": "base" for g in gaps})
        self.assertEqual(set(fit["files"]), set(expected))
        self.assertEqual(len(set(fit["files"].values())), len(expected))
        for name, part in expected.items():
            with self.subTest(file=name):
                bounds = verify("fit/" + name, fit["files"][name])
                self.assertEqual(list(bounds), [part])
                self.assertAlmostEqual(bounds[part]["min"][1], 0, places=6)
                if name.startswith("rings"):
                    self.assertAlmostEqual(bounds[part]["max"][1] * 1000, 9 if part == "base" else 4.5, places=4)
