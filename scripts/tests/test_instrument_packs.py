"""Offline checks for the Studio instrument downloads and editable sources."""

import csv
import hashlib
import io
import json
import unittest
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

STUDIO = Path(__file__).resolve().parents[2] / "apps/studio"
ROOT = STUDIO / "public/instruments"
CATALOG = STUDIO / "src/components/instruments/catalog.json"
SOURCES = "source/solid-hyperobjects/"
STANDARD = "source/hyperobjects-spec/src/hyperobjects_standard_parts/parts/"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def canonical_hash(data):
    def normal(x):
        number = float(x)
        return int(number) if number.is_integer() else number

    obj = json.loads(data, parse_float=normal)
    return digest(json.dumps(obj, sort_keys=True, separators=(",", ":"),
                             ensure_ascii=False, allow_nan=False).encode())


def tree(archive, slug):
    """hyperobjects-tree-v1 over the files the maker actually receives."""
    prefix = f"{SOURCES}{slug}/"
    entries = []
    for name in archive.namelist():
        if not name.startswith(prefix):
            continue
        path = PurePosixPath(name.removeprefix(prefix))
        if path.parts[0] == "docs" or path.suffix.lower() in {
            ".md", ".txt", ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".pdf",
        }:
            continue
        entries.append((str(path), digest(archive.read(name))))
    return digest("".join(f"{sha}  {name}\n" for name, sha in sorted(entries)).encode())


class InstrumentDownloads(unittest.TestCase):
    def test_catalog_and_locales(self):
        catalog = json.loads(CATALOG.read_bytes())
        slugs = [row["slug"] for row in catalog["items"]]
        self.assertEqual(slugs[0], "classical-guitar")
        self.assertEqual(len(slugs), len(set(slugs)))
        self.assertGreaterEqual(len(slugs), 62)
        self.assertGreaterEqual(sum(m["positions"] for m in catalog["items"]), 3575)
        self.assertEqual({slug + ".zip" for slug in slugs}, {f.name for f in ROOT.iterdir()})
        for language in ("en", "es", "pt", "fr", "de", "zh"):
            locale = json.loads((STUDIO / "src/locales" / f"{language}.json").read_bytes())
            for row in catalog["items"]:
                key = "instrument.name." + row["slug"]
                self.assertTrue(locale[key].strip())
                if language in row["name"]:
                    self.assertEqual(locale[key], row["name"][language])

    def test_downloads(self):
        catalog = json.loads(CATALOG.read_bytes())
        for row in catalog["items"]:
            slug = row["slug"]
            blob = (ROOT / (slug + ".zip")).read_bytes()
            with self.subTest(slug=slug), ZipFile(io.BytesIO(blob)) as archive:
                self.assertEqual((len(blob), digest(blob)), (row["bytes"], row["sha256"]))
                self.assertEqual(len(archive.namelist()), len(set(archive.namelist())))
                for key in archive.namelist():
                    path = PurePosixPath(key)
                    self.assertFalse(path.is_absolute() or ".." in path.parts or "\\" in key)
                    self.assertTrue({".git", "__pycache__", "node_modules"}.isdisjoint(path.parts))
                data = json.loads(archive.read("inspection.json"))
                cert = json.loads(archive.read("PROVENANCE.json"))
                self.assertEqual(data["instrument"],
                                 {k: v for k, v in row.items() if k not in {"bytes", "sha256"}})
                self.assertEqual(data["sounds"], catalog["sounds"])
                self.assertEqual(data["spec"], catalog["spec"])
                self.assertEqual(data["status"], "unmeasured")
                self.assertEqual(cert["status"], "unmeasured")
                self.assertTrue(cert["source"]["clean"])
                self.assertEqual(cert["source"]["commit"], row["commit"])
                self.assertIn(f'/blob/{catalog["sounds"]}/{slug}/sound.graph.json', data["graph"])
                self.assertIn(f'/tree/{row["commit"]}/assemblies/{slug}', data["source"])
                for key in ("twin", "model"):
                    self.assertEqual(digest(archive.read(cert[key]["file"])), cert[key]["sha256"])
                self.assertEqual(cert["model"]["sha256"], row["model"])
                self.assertEqual(cert["model"]["triangles"], row["triangles"])
                self.assertEqual(archive.read("assembly.json"),
                                 archive.read(f"{SOURCES}assemblies/{slug}/assembly.json"))
                if row["preset"] != "defaults":
                    preset = row["preset"] + ".preset.json"
                    self.assertEqual(archive.read(preset),
                                     archive.read(f"{SOURCES}assemblies/{slug}/{preset}"))
                for part in cert["cartridges"]:
                    self.assertEqual(part["commit"], row["commit"])
                    self.assertTrue(part["clean"])
                    self.assertEqual(tree(archive, part["slug"]), part["tree_sha256"])
                for entry in cert["standard_parts"]:
                    path = STANDARD + entry["key"] + ".json"
                    self.assertEqual(canonical_hash(archive.read(path)), entry["catalog_sha256"])
                for licence in ("CERN-OHL-W-2.0", "MIT", "Apache-2.0"):
                    self.assertTrue(archive.read("LICENSES/" + licence + ".txt").strip())
                bill = list(csv.DictReader(io.StringIO(archive.read("parts.csv").decode())))
                self.assertEqual(len(bill), row["components"])
                self.assertEqual(len(data["positions"]), row["positions"])
                links = list(csv.DictReader(io.StringIO(archive.read("positions.csv").decode())))
                for i, (link, port) in enumerate(zip(links, data["positions"], strict=True)):
                    self.assertEqual(int(link["port"]), i)
                    self.assertEqual(link["primary"], port["primary"])
                    self.assertEqual(json.loads(link["resonators"]), port["resonators"])
                    self.assertEqual(json.loads(link["related"]), port["related"])
                    self.assertEqual(json.loads(link["spans_mm"]), port["spans"])
                    self.assertEqual(link["graph"], data["graph"])
                    target = f"?instrument={slug}&port={i}"
                    self.assertEqual(link["studio"], f"https://app.yantra4d.com/projects{target}")
                    self.assertEqual(link["practice"], f"https://nuit.one/practice/synesthesia{target}")
                    self.assertEqual(link["lab"], f"https://vibes-lab.madfam.io/?port={i}#{slug}")
                    self.assertFalse(any(v.lstrip().startswith(("=", "+", "@", "-"))
                                         for v in link.values()))
                for item, part in zip(bill, data["parts"], strict=True):
                    self.assertEqual(item["node"], part["id"])
                    self.assertEqual(item["source"], part["source"])
                    self.assertEqual(json.loads(item["resolved_parameters"]), part["parameters"])
                    self.assertEqual([float(item[a+"_mm"]) for a in "xyz"], part["mm"])
                    self.assertEqual(int(item["triangles"]), part["triangles"])
                    self.assertEqual(json.loads(item["center_mm"]), part["center"])
                    for k in ["area_mm2", "volume_mm3"]:
                        self.assertEqual(float(item["mesh_" + k]), part[k])
                        self.assertGreater(part[k], 0)
                    self.assertIn("https://github.com/madfam-org/", item["source"])
                    self.assertFalse(any(x.lstrip().startswith(("=", "+", "@", "-"))
                                         for x in item.values()))
