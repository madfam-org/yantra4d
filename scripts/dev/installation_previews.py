#!/usr/bin/env python3
"""Check the three public illustration meshes. --rebuild also compares offline native output.

Run with Python 3.11+ in a Yantra4D checkout with projects initialized. No API.
Rebuild with the geometry versions pinned by Solid's SPEC_PIN.
Reference: Python 3.13.7, cadquery 2.7.0, cadquery-ocp 7.8.1.1.post1,
trimesh 4.7.4, numpy 1.26.4, Node 24 and the landing lockfile. A difference
needs review. This command never replaces the checked-in assets.
"""

import argparse
import hashlib
import json
import math
import os
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ASSETS = HERE.parents[1] / "apps/studio/src/assets/installation-previews"
STOCK, ROLLER = "rectangular-sheet-stock", "paint-roller"
PRESETS = {"sheet": "sheet-48x96", "panel": "panel-24x12"}
SOURCES = {
    "LICENSE",
    f"{STOCK}/LICENSE",
    f"{ROLLER}/LICENSE",
    f"{ROLLER}/main.py",
    f"{STOCK}/stock.graph.json",
    f"{STOCK}/project.json",
    f"{ROLLER}/project.json",
}


def require(test, message):
    if not test:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def git(root, *args):
    return subprocess.check_output(
        ["git", "--no-optional-locks", "--no-replace-objects", "-C", root, *args],
        env={**os.environ, "GIT_NO_LAZY_FETCH": "1", "GIT_ALLOW_PROTOCOL": ""},
    )


def read_inputs(repo, manifest):
    pin = manifest["commonsPin"]
    models = json.loads((repo / "apps/landing/public/models/manifest.json").read_bytes())
    require(manifest["version"] == 1 and models["version"] == 2, "unexpected manifest version")
    require(models["source"]["commons_pin"] == pin, "landing pin changed")
    require(git(repo, "rev-parse", "HEAD:projects").decode().strip() == pin, "gitlink changed")
    projects = repo / "projects"
    require(git(projects, "rev-parse", "HEAD").decode().strip() == pin, "initialize pinned projects")
    ci = git(projects, "show", f"{pin}:.github/workflows/ci.yml").decode()
    require(f"  SPEC_PIN: {manifest['specPin']}" in ci.splitlines(), "Solid Spec pin changed")
    require(set(manifest["sourceSha256"]) == SOURCES, "unexpected source list")
    sources = {path: git(projects, "show", f"{pin}:{path}") for path in sorted(SOURCES)}
    for path, data in sources.items():
        require(digest(data) == manifest["sourceSha256"][path], f"source changed: {path}")
    return sources


def check_mesh(data, row):
    require(len(data) == row["bytes"] and digest(data) == row["sha256"], "mesh bytes changed")
    magic, version, size, count, kind = struct.unpack_from("<4sIII4s", data)
    require((magic, version, size, kind) == (b"glTF", 2, len(data), b"JSON"), "invalid GLB")
    doc = json.loads(data[20 : 20 + count])
    require('"uri"' not in json.dumps(doc) and not doc.get("animations"), "expected static embedded GLB")
    require(not doc.get("textures") and not doc.get("images"), "unexpected textures")
    [mesh] = doc["meshes"]
    [primitive] = mesh["primitives"]
    indices = doc["accessors"][primitive["indices"]]["count"]
    require(primitive.get("mode", 4) == 4 and indices == 3 * row["triangles"] > 0, "triangle count")
    require(len(row["boundsMm"]) == 6 and all(map(math.isfinite, row["boundsMm"])), "invalid bounds")


def rebuild(repo, deps, rows, sources, tmp):
    sys.path[:0] = [
        str(repo / path)
        for path in (
            "packages/commons-sandbox/src",
            "apps/api/services/engine",
            "scripts/dev",
        )
    ]
    from OCP.OSD import OSD_Parallel, OSD_ThreadPool

    OSD_ThreadPool.DefaultPool_s(1).SetNbDefaultThreadsToLaunch(1)
    OSD_Parallel.SetUseOcctThreads_s(True)
    import cadquery as cq
    from cq_runner import _export_stl_with_profile
    from render_commons_models import merge_parts
    from tessellation import profile
    from y4d_spec.geometry import _exec_cartridge, brep_check_result
    from y4d_spec.graph_render import transpile_graph

    graph = tmp / "stock.graph.json"
    graph.write_bytes(sources[f"{STOCK}/stock.graph.json"])
    stock = json.loads(sources[f"{STOCK}/project.json"])
    compiled = transpile_graph(graph, stock).encode()
    require(
        digest(compiled) == "340202cbb3bd1826bd0959bed8bc3cd8857bfe1e2378cb21a400cfc26977610c",
        "stock compiler output changed",
    )
    for key, row in rows.items():
        slug = row["slug"]
        script = tmp / f"{slug}.py"
        script.write_bytes(compiled if slug == STOCK else sources[f"{ROLLER}/main.py"])
        [mode] = json.loads(sources[f"{slug}/project.json"])["modes"]
        parts, boxes = [], []
        for part in mode["parts"]:
            result = _exec_cartridge(str(script), {**row["params"], "target_part": part})
            [(_, verdict)] = brep_check_result(result)
            require(
                verdict.ok
                and verdict.analyzer_valid
                and not verdict.negative_solids
                and verdict.volume > 0
                and len(result.val().Solids()) == 1,
                f"bad solid: {part}",
            )
            boxes.append(result.val().BoundingBox())
            path = tmp / f"{part}.stl"
            _export_stl_with_profile(cq, result, str(path), profile("preview"))
            parts.append((path.name, path.read_bytes()))
        bounds = [
            fn(getattr(box, axis + side) for box in boxes)
            for fn, side in ((min, "min"), (max, "max"))
            for axis in "xyz"
        ]
        error = max(abs(a - b) for a, b in zip(bounds, row["boundsMm"], strict=True))
        require(error <= (0.01 if slug == ROLLER else 0.0001), f"native extents changed: {key}")
        data = merge_parts(parts)
        if slug == ROLLER:
            data = subprocess.check_output(
                ["node", HERE / "pack-installation-preview.mjs", repo, deps], input=data
            )
        check_mesh(data, row)
        print(f"{key} reproduced, maximum display bound difference {error:.6f} mm")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, default=HERE.parents[1], help="local Yantra4D checkout")
    parser.add_argument("--rebuild", action="store_true")
    parser.add_argument("--landing-deps", type=Path, help="existing landing dependency directory")
    args = parser.parse_args()
    repo = args.repo.resolve()
    manifest = json.loads((ASSETS / "manifest.json").read_bytes())
    sources = read_inputs(repo, manifest)
    rows = manifest["samples"]
    require(
        set(p.name for p in ASSETS.glob("*.glb")) == {"sheet.glb", "panel.glb", "roller.glb"},
        "wrong preview files",
    )
    require(set(rows) == {"sheet", "panel", "roller"}, "wrong sample set")
    for key, row in rows.items():
        slug = STOCK if key in PRESETS else ROLLER
        project = json.loads(sources[f"{slug}/project.json"])
        [mode] = project["modes"]
        expected = (
            next(p["values"] for p in project["presets"] if p["id"] == PRESETS[key])
            if key in PRESETS
            else {"sleeve_width": 240, "sleeve_diameter": 48, "grip_length": 112}
        )
        require(
            (row["slug"], row["mode"], row["params"], row["file"])
            == (slug, mode["id"], expected, f"{key}.glb"),
            f"wrong selection: {key}",
        )
        check_mesh((ASSETS / row["file"]).read_bytes(), row)
    if args.rebuild:
        with tempfile.TemporaryDirectory() as temp:
            rebuild(repo, args.landing_deps or repo / "apps/landing", rows, sources, Path(temp))
    print("Three public installation previews verified")


if __name__ == "__main__":
    main()
