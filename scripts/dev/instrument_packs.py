"""Publish immutable CAD inspection archives, independently of a running render API.

Requires the pinned spec (with assembly/analysis dependencies) and the sound
commons' design package on PYTHONPATH. Each input is a public, consented graph
and its exact analysis pack. See docs/instrument-assemblies.md.
"""

from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import io
import json
import re
import subprocess
import tarfile
import zipfile
from pathlib import Path

import hyperobjects_standard_parts
import numpy as np
from design.catalogue import default_port
from design.geometry import Instrument
from hyperobjects_schemas.generator_output import canonical_json
from hyperobjects_sound import read_complex
from hyperobjects_sound.graph import compile_program
from hyperobjects_sound.performance import check_geometry

if __package__:
    from .instrument_geometry import GeometryAudit
else:
    from instrument_geometry import GeometryAudit

ROOT = Path(__file__).resolve().parents[2]
STUDIO = ROOT / "apps/studio"
SOUNDS = "92bd6e3c8fde603daa2d3503355d00079f51c599"
SPEC = "e13c4e7f87bc246eda9b32d32227d8ffb1f41d58"
REPOS = "https://github.com/madfam-org/"
CATALOGUE = "src/hyperobjects_standard_parts/parts/"
STANDARD = Path(hyperobjects_standard_parts.__file__).parent / "parts"


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def git(folder, *args):
    return subprocess.check_output(["git", "-C", str(folder), *args])


def check_revision(repo, expected, folders):
    require(git(repo, "rev-parse", "HEAD").decode().strip() == expected,
            "Check the documented checkout revision")
    require(not git(repo, "status", "--porcelain", "--", *folders), "Dirty model inputs")


def vector(x):
    return np.round(np.asarray(x, dtype=float), 6).tolist()


def solid_url(cert):
    return f'{REPOS}solid-hyperobjects/tree/{cert["source"]["commit"]}'


def parts(model):
    rows = []
    declarations = {obj["id"]: obj for obj in model.assembly["components"]}
    minimum = np.full(3, np.inf)
    maximum = np.full(3, -np.inf)
    for name, part in model.parts.items():
        decl = declarations[name]
        source = decl["source"]
        kind = source["type"]
        if kind == "cartridge":
            href = f"{solid_url(model.cert)}/{part.slug}"
        else:
            require(kind == "standard", "Unknown part type")
            href = f"{REPOS}hyperobjects-spec/blob/{SPEC}/{CATALOGUE}{part.slug}.json"
        # Dimensions in the part frame survive rotation. Get the overall
        # extent from the actual transformed vertices, not a box of boxes.
        points = part.world(part.surface.points)
        minimum = np.minimum(minimum, points.min(axis=0))
        maximum = np.maximum(maximum, points.max(axis=0))
        rows.append({
            "id": name, "label": decl.get("label") or {"en": name},
            "type": kind, "slug": part.slug, "mode": source.get("mode"),
            "source": href, "parameters": part.values, "mm": vector(part.surface.size),
            "center": vector(part.centre), "triangles": len(part.surface.triangles),
            "area_mm2": round(part.surface.area, 6), "volume_mm3": round(part.surface.volume, 6),
        })
    return rows, vector(maximum-minimum)


def position(net, port, ids):
    primary = port["node"]
    systems = [net["systems"][i] for i in port["sources"]]
    resonators = [s["node"] for s in systems]
    related = list(dict.fromkeys([primary, *resonators, *port["also"]]))
    require(set(related) <= ids, "Unknown node in sound mapping")
    spans = []
    for system in systems:
        motion = system.get("motion", {})
        if motion.get("kind") == "wire":
            contact = net["structure"]["contacts"][motion["contact"]]
            ends = [motion["start_mm"], contact["ends_mm"][1]]
            length = float(np.linalg.norm(np.subtract(*ends)))
            require(abs(length - system["attributes"]["length_mm"]) < 0.005,
                    "Vibrating span does not match the CAD binding")
            spans.append({"id": system["node"], "ends": ends, "mm": round(length, 6)})
    return {
        "label": port["label"], "primary": primary, "related": related,
        "resonators": list(dict.fromkeys(resonators)), "spans": spans,
        "controls": port["controls"],
    }


def csv_row(writer, values):
    require(not any(isinstance(x, str) and x.lstrip().startswith(("=", "+", "-", "@"))
                    for x in values), "Unexpected leading CSV operator")
    writer.writerow(values)


def playing_positions(binding):
    out = io.StringIO(newline="")
    writer = csv.writer(out, lineterminator="\r\n")
    writer.writerow(["port", "en", "es", "primary", "resonators", "related", "spans_mm",
                     "studio", "graph", "lab", "practice"])
    slug = binding["instrument"]["slug"]
    for i, port in enumerate(binding["positions"]):
        target = f"?instrument={slug}&port={i}"
        csv_row(writer, [
            i, port["label"]["en"], port["label"].get("es", ""), port["primary"],
            canonical_json(port["resonators"]).decode(), canonical_json(port["related"]).decode(),
            canonical_json(port["spans"]).decode(), f"https://app.yantra4d.com/projects{target}",
            binding["graph"], f"https://vibes-lab.madfam.io/?port={i}#{slug}",
            f"https://nuit.one/practice/synesthesia{target}",
        ])
    return out.getvalue().encode()


def inventory(rows):
    out = io.StringIO(newline="")
    writer = csv.writer(out, lineterminator="\r\n")
    writer.writerow(["node", "en", "es", "type", "part", "mode", "x_mm", "y_mm", "z_mm",
                     "triangles", "resolved_parameters", "source", "center_mm",
                     "mesh_area_mm2", "mesh_volume_mm3"])
    for row in rows:
        values = [row["id"], row["label"]["en"], row["label"].get("es", ""),
                  row["type"], row["slug"], row["mode"], *row["mm"], row["triangles"],
                  canonical_json(row["parameters"]).decode(), row["source"],
                  canonical_json(row["center"]).decode(), row["area_mm2"], row["volume_mm3"]]
        csv_row(writer, values)
    return out.getvalue().encode("utf-8")


def zip_bytes(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as archive:
        for path, payload in sorted(files.items()):
            entry = zipfile.ZipInfo(path)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, payload, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
    return buf.getvalue()


def geometry_source(solid, cert):
    """Include original tracked files, never other working-tree material."""
    slug = cert["source"]["slug"]
    rev = cert["source"]["commit"]
    keys = [slug, *[c["slug"] for c in cert["cartridges"]]]
    require(re.fullmatch(r"[a-f0-9]{40}", rev)
            and all(re.fullmatch(r"[a-z0-9][a-z0-9-]*", k) for k in keys),
            "Invalid source identity")
    roots = ["LICENSE", f"assemblies/{slug}", *keys[1:]]
    raw = git(solid, "archive", "--format=tar", rev, "--", *roots)
    result = {}
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as source:
        for entry in source:
            if entry.isdir():
                continue
            path = entry.name
            require(entry.isfile() and "\\" not in path and ".." not in Path(path).parts
                    and (path == "LICENSE" or any(path.startswith(root+"/") for root in roots[1:])),
                    "Check unexpected file in geometry source")
            data = source.extractfile(entry).read()
            require(data == (solid / path).read_bytes(), f"Source differs from {rev} at {path}")
            result[f"source/solid-hyperobjects/{path}"] = data
    for root in roots[1:]:
        leaf = "assembly" if root.startswith("assemblies/") else "project"
        require(f"source/solid-hyperobjects/{root}/{leaf}.json" in result,
                f"Missing source for {root}")
    for part in cert["standard_parts"]:
        key = part["key"]
        require(re.fullmatch(r"[a-z0-9][a-z0-9-]*", key), "Invalid standard part")
        data = (STANDARD / f"{key}.json").read_bytes()
        require(sha(canonical_json(json.loads(data))) == part["catalog_sha256"],
                f"Standard part changed at {key}")
        result[f"source/hyperobjects-spec/{CATALOGUE}{key}.json"] = data
    return result


def archive(slug, args, audit):
    folder = args.packs / slug
    model = Instrument(folder, args.solid)
    cert = model.cert
    asm = args.solid / "assemblies" / slug
    sound = args.sounds / slug
    graph = (sound / "sound.graph.json").read_bytes()
    item = read_complex(sound / "project.json")
    program = compile_program(item["graph"])
    net = program["instrument"]
    check_geometry(program, model.twin, cert)
    audit.instrument(model, net)
    require(
        model.slug == slug and cert["status"] == "unmeasured" and cert["source"]["clean"]
        and cert["source"]["repository"] == REPOS + "solid-hyperobjects"
        and model.assembly["license"] == "CERN-OHL-W-2.0" and item["licence"] == "MIT",
        f"Unexpected identity or licence for {slug}",
    )
    solid = solid_url(cert)
    sounds = f"{REPOS}sound-hyperobjects/tree/{SOUNDS}/{slug}"
    components, extent = parts(model)
    spec = STANDARD.parents[2]
    info = {
        "slug": slug, "name": item["name"], "preset": model.twin["preset"],
        "mm": extent, "triangles": cert["model"]["triangles"],
        "components": len(components), "positions": len(net["ports"]),
        "start": default_port(net), "family": net["family"],
        "commit": cert["source"]["commit"], "model": cert["model"]["sha256"],
        "sound": sha(graph), "program": sha(canonical_json(program) + b"\n"),
    }
    positions = [position(net, port, set(model.parts)) for port in net["ports"]]
    binding = {
        "instrument": info, "parts": components, "positions": positions,
        "source": f"{solid}/assemblies/{slug}", "graph": f"{REPOS}sound-hyperobjects/blob/{SOUNDS}/{slug}/sound.graph.json",
        "spec": SPEC, "sounds": SOUNDS, "units": "mm", "status": cert["status"],
    }
    mesh = folder / cert["model"]["file"]
    if mesh.is_file():
        raw = mesh.read_bytes()
    else:
        with gzip.open(mesh.with_suffix(".glb.gz"), "rb") as stream:
            raw = stream.read(cert["model"]["bytes"] + 1)
    require(sha(raw) == info["model"], "Mesh changed after validation")
    twin_file = cert["twin"]["file"]
    files = {
        **geometry_source(args.solid, cert),
        "inspection.json": canonical_json(binding) + b"\n",
        "parts.csv": inventory(components),
        "positions.csv": playing_positions(binding),
        "PROVENANCE.json": (folder / "PROVENANCE.json").read_bytes(),
        mesh.name: raw, twin_file: (folder / twin_file).read_bytes(),
        "assembly.json": (asm / "assembly.json").read_bytes(),
        "LICENSES/CERN-OHL-W-2.0.txt": (args.solid / "LICENSE").read_bytes(),
        "LICENSES/MIT.txt": (args.sounds / "LICENSE").read_bytes(),
        "LICENSES/Apache-2.0.txt": (spec / "LICENSE").read_bytes(),
    }
    require(sha(files[twin_file]) == cert["twin"]["sha256"], "Twin changed after validation")
    if info["preset"] != "defaults":
        preset = f'{info["preset"]}.preset.json'
        files[preset] = (asm / preset).read_bytes()
    for c in cert["cartridges"]:
        require(c["licence"] == "CERN-OHL-W-2.0" and c["commit"] == info["commit"] and c["clean"],
                "Check changed source terms or revision")
        notice = args.solid / c["slug"] / "NOTICE"
        if notice.is_file():
            files[f'LICENSES/{c["slug"]}.NOTICE'] = notice.read_bytes()
    files["README.txt"] = f"""{item["name"]["en"]} / {item["name"]["es"]}
{info["preset"]} · {slug} · instrument.twin.v1

UNMEASURED DESIGN. The pack represents a digital assembly. Fit, playability
and acoustic performance have not been measured on a built specimen.
Review PROVENANCE.json, including its warnings, before using these files.

Geometry and original hardware source (CERN-OHL-W-2.0)
{binding["source"]}
The links in parts.csv identify the source of each component.
source/solid-hyperobjects/ contains the assembly and each public cartridge
at this revision, including editable graphs, manifests and build scripts.
For standard parts see source/hyperobjects-spec/ and LICENSES/Apache-2.0.txt.
The archive excludes the CAD runtime, interpreter and other dependencies.
Standard part definitions (Apache-2.0)
{REPOS}hyperobjects-spec/tree/{SPEC}/{CATALOGUE}
Playing positions from the MIT sound graph
{REPOS}sound-hyperobjects/blob/{SOUNDS}/{slug}/sound.graph.json
Study notes and calibration credit
{sounds}/docs
https://vibes-lab.madfam.io/#{slug}

Mesh coordinates use millimetres. The GLB root rotates the Z-up assembly
into the viewer's Y-up frame. Do not multiply these coordinates by 1000.
parts.csv records one row per instance. Its axis extents refer to each
part's own frame. center_mm locates the centre of the local bounds in the
assembly. Surface area and enclosed volume are estimates from the mesh.
positions.csv connects each gesture to its components, wire endpoints and
links to Studio, the graph, Vibes Lab and Nuit One. inspection.json contains the complete assembly extent,
local dimensions, assembly-frame centres and vibrating ends in millimetres.
Positions use zero-based indices. The GLB, twin and provenance are the
unaltered analysis outputs. This archive adds indexes and source records.
""".encode()
    return info, files


def selected(sounds):
    directory = (sounds / "README.md").read_text(encoding="utf-8")
    section = directory.split("<!-- physical:start -->", 1)[1].split("<!-- physical:end -->", 1)[0]
    keys = re.findall(r"\]\(([a-z0-9-]+)/docs/README\.md\)", section)
    require(keys and keys[0] == "classical-guitar" and len(keys) == len(set(keys)),
            "Invalid sound directory")
    return keys


def bundle(args):
    audit = GeometryAudit()
    catalogue = []
    public = args.studio / "public/instruments"
    index = args.studio / "src/components/instruments/catalog.json"
    if args.write:
        public.mkdir(parents=True, exist_ok=True)
        index.parent.mkdir(parents=True, exist_ok=True)
    for key in selected(args.sounds):
        info, files = archive(key, args, audit)
        path = public / (key + ".zip")
        if args.write:
            path.write_bytes(zip_bytes(files))
        # Check uncompressed members. Deflate output can vary across zlib releases.
        with zipfile.ZipFile(path) as z:
            require(sorted(z.namelist()) == sorted(files)
                    and all(z.read(name) == payload for name, payload in files.items()),
                    f"Refresh {path.name}")
        catalogue.append({**info, "sha256": sha(path.read_bytes()), "bytes": path.stat().st_size})
        print(key, info["components"], info["positions"], flush=True)
    require({f.name for f in public.iterdir()} == {r["slug"]+".zip" for r in catalogue},
            "Review stale instrument files")
    body = {"sounds": SOUNDS, "spec": SPEC, "items": catalogue}
    if args.write:
        index.write_bytes(canonical_json(body) + b"\n")
    require(json.loads(index.read_bytes()) == body, "Refresh catalog.json")
    print(json.dumps({"verified": audit.counts, "max_error": audit.maximum}, sort_keys=True))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sounds", type=Path, required=True)
    parser.add_argument("--packs", type=Path, required=True)
    parser.add_argument("--solid", type=Path, default=ROOT / "projects")
    parser.add_argument("--studio", type=Path, default=STUDIO)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    check_revision(args.sounds, SOUNDS, ["."])
    check_revision(STANDARD.parents[2], SPEC, ["src"])
    require(not git(args.solid, "status", "--porcelain"), "Dirty geometry inputs")
    bundle(args)


if __name__ == "__main__":
    main()
