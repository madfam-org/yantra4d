#!/usr/bin/env python3
"""Check the five public illustration meshes. --rebuild also compares offline native output.

Run with Python 3.11+ in a Yantra4D checkout with projects initialized. No API.
Rebuild with the geometry versions pinned by Solid's SPEC_PIN.
Reference: Python 3.13.7, cadquery 2.7.0, cadquery-ocp 7.8.1.1.post1,
trimesh 4.7.4, numpy 1.26.4, Node 24 and the landing lockfile. A difference
needs review. This command never replaces the checked-in assets.
--pin-patch prints a proposed diff for the staged projects revision when the
published design inputs, licence files, compiler pin and meshes still match.
"""

import argparse
import difflib
import hashlib
import json
import math
import os
import re
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
PREVIEWS = Path("apps/studio/src/assets/installation-previews")
STOCK, ROLLER = "rectangular-sheet-stock", "paint-roller"
PLATE, PAIR = "outlet-plate", "shelf-bracket"
DESIGNS = (STOCK, ROLLER, PLATE, PAIR)
# The first three samples keep their original numeric-only selection format.
SELECTIONS = {
    "sheet": (STOCK, "blank", "sheet-48x96"),
    "panel": (STOCK, "blank", "panel-24x12"),
    "roller": (ROLLER, "roller", None),
    "plate": (PLATE, "single_gang", "rocker_outline"),
    "pair": (PAIR, "bracket_pair", "undrilled_pair"),
}
SOURCES = {"LICENSE"} | {
    f"{slug}/{filename}"
    for slug in DESIGNS
    for filename in ("LICENSE", "project.json", "stock.graph.json" if slug == STOCK else "main.py")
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


def check_notice(notice, pin):
    origin = "https://github.com/madfam-org/solid-hyperobjects"
    expected = [f"{origin}/blob/{pin}/LICENSE"]
    for slug in DESIGNS:
        expected.extend([f"{origin}/tree/{pin}/{slug}", f"{origin}/blob/{pin}/{slug}/LICENSE"])
    links = re.findall(r"\]\(([^)]+)\)", notice)
    require(
        sorted(links) == sorted(expected) and notice.count(pin) == len(expected), "preview source links changed"
    )


def propose_pin(originals, old, new):
    # Only replace the one metadata field and reviewed credit links. Preserve formatting.
    changes = []
    for name, source in originals.items():
        path = (PREVIEWS / name).as_posix()
        target = source.replace(old, new)
        changes.extend(
            difflib.unified_diff(
                source.splitlines(keepends=True), target.splitlines(keepends=True), f"a/{path}", f"b/{path}"
            )
        )
    return "".join(changes)


def check_landing(models, manifest):
    """Studio looks up the first matching model before it can show an illustration."""
    require(manifest["version"] == 1 and models["version"] == 2, "unexpected manifest version")
    require(
        models["source"]["commons_pin"] == manifest["commonsPin"],
        "landing pin changed. Review docs/reference/installation-previews.md before using --pin-patch.",
    )
    # Match parsePrerenderManifest and previewFromManifest in Studio's prerenderedPreview.ts.
    rows = models.get("models")
    require(isinstance(rows, list), "expected a landing model list")
    for slug in DESIGNS:
        row = next((m for m in rows if isinstance(m, dict) and m.get("slug") == slug), {})
        usable = any(
            isinstance(level, dict)
            and isinstance(level.get("file"), str)
            and re.fullmatch(r"[A-Za-z0-9._-]+\.glb", level["file"])
            for level in (row.get("lod0"), row.get("lod1"))
        )
        require(usable, f"no usable landing model for {slug}")


def read_inputs(repo, manifest, *, staged=False):
    pin = manifest["commonsPin"]
    models = json.loads((repo / "apps/landing/public/models/manifest.json").read_bytes())
    check_landing(models, manifest)
    if staged:
        require(
            git(repo, "ls-files", "--stage", "--", "projects") == f"160000 {pin} 0\tprojects\n".encode(),
            "stage the projects gitlink for the landing revision",
        )
    else:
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


def check_selection(key, row, project):
    slug, mode_id, preset_id = SELECTIONS[key]
    [mode] = [m for m in project["modes"] if m["id"] == mode_id]
    if preset_id is None:
        expected = {"sleeve_width": 240, "sleeve_diameter": 48, "grip_length": 112}
    else:
        [preset] = [p for p in project["presets"] if p["id"] == preset_id]
        require(preset["mode"] == mode_id, f"wrong preset mode: {key}")
        expected = preset["values"]
    if slug in (PLATE, PAIR):
        # Include controls hidden in this mode. Omission would silently restore a default.
        require(
            row.get("preset") == preset_id
            and mode["parts"] == [mode_id]
            and mode["cq_file"] == "main.py"
            and set(expected) == {p["id"] for p in project["parameters"]},
            f"wrong native preset: {key}",
        )
    else:
        require("preset" not in row, f"unexpected preset: {key}")
    # Dict equality alone considers the numeric values 0 and 1 equal to checkbox booleans.
    require(
        (row["slug"], row["mode"], row["file"]) == (slug, mode_id, f"{key}.glb")
        and row["params"] == expected
        and all(type(row["params"][k]) is type(v) for k, v in expected.items()),
        f"wrong selection: {key}",
    )
    return mode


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
    if row["slug"] != ROLLER:  # Only the roller has quantized, transformed positions.
        pos = doc["accessors"][primitive["attributes"]["POSITION"]]
        bounds = pos["min"] + pos["max"]
        require(
            pos["componentType"] == 5126
            and pos["type"] == "VEC3"
            and all(abs(a - b) < 1e-7 for a, b in zip(bounds, row["boundsMm"], strict=True)),
            "mesh bounds changed",
        )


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
        script.write_bytes(compiled if slug == STOCK else sources[f"{slug}/main.py"])
        mode = check_selection(key, row, json.loads(sources[f"{slug}/project.json"]))
        parts, boxes = [], []
        for part in mode["parts"]:
            result = _exec_cartridge(str(script), {**row["params"], "target_part": part})
            [(_, verdict)] = brep_check_result(result)
            solids = result.val().Solids()
            require(
                verdict.ok
                and verdict.analyzer_valid
                and not verdict.negative_solids
                and verdict.volume > 0
                and len(solids) == (2 if slug == PAIR else 1),
                f"bad solid: {part}",
            )
            if slug == PAIR:
                left, right = sorted((s.BoundingBox() for s in solids), key=lambda box: box.xmin)
                require(
                    row["params"]["holes_per_arm"] == 0
                    and row["params"]["brace"] is False
                    and all(face.geomType() == "PLANE" for s in solids for face in s.Faces())
                    and abs(right.xmin - left.xmax - row["params"]["gap"]) < 0.0001
                    and abs(right.center.x - left.center.x - 410) < 0.0001,
                    "expected two undrilled brackets on 410 mm centres",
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
            data = subprocess.check_output(["node", HERE / "pack-installation-preview.mjs", repo, deps], input=data)
        check_mesh(data, row)
        print(f"{key} reproduced, maximum display bound difference {error:.6f} mm")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, default=HERE.parents[1], help="local Yantra4D checkout")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--rebuild", action="store_true")
    modes.add_argument(
        "--pin-patch", action="store_true", help="print an attribution-only patch for the staged projects revision"
    )
    parser.add_argument("--landing-deps", type=Path, help="existing landing dependency directory")
    args = parser.parse_args()
    repo = args.repo.resolve()
    assets = repo / PREVIEWS
    originals = {name: (assets / name).read_bytes().decode() for name in ("manifest.json", "NOTICE.md")}
    manifest = json.loads(originals["manifest.json"])
    before = manifest["commonsPin"]
    require(re.fullmatch("[0-9a-f]{40}", before), "bad preview revision")
    require(originals["manifest.json"].count(before) == 1, "ambiguous preview revision")
    check_notice(originals["NOTICE.md"], before)
    if args.pin_patch:
        manifest["commonsPin"] = git(repo / "projects", "rev-parse", "HEAD").decode().strip()
    sources = read_inputs(repo, manifest, staged=args.pin_patch)
    rows = manifest["samples"]
    require(
        set(p.name for p in assets.glob("*.glb")) == {f"{key}.glb" for key in SELECTIONS},
        "wrong preview files",
    )
    require(set(rows) == set(SELECTIONS), "wrong sample set")
    for key, row in rows.items():
        slug = SELECTIONS[key][0]
        check_selection(key, row, json.loads(sources[f"{slug}/project.json"]))
        check_mesh((assets / row["file"]).read_bytes(), row)
    if args.pin_patch:
        patch = propose_pin(originals, before, manifest["commonsPin"])
        sys.stdout.buffer.write(patch.encode())
        return
    if args.rebuild:
        with tempfile.TemporaryDirectory() as temp:
            rebuild(repo, args.landing_deps or repo / "apps/landing", rows, sources, Path(temp))
    print("Five public installation previews verified")


if __name__ == "__main__":
    main()
