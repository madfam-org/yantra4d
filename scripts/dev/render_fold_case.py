#!/usr/bin/env python3
"""Build the A1 case kit and its kinematic reference from pinned flat prints."""
from __future__ import annotations

import argparse
import csv
import io
import json
import math
import tempfile
from collections import Counter
from dataclasses import asdict
from pathlib import Path

from fold_case import BED, GUTTER, PALETTE, PROMPTS, WINDOW, plan_plates, recipe
from print_plates import archive, digest, model_3mf, proof
from render_commons_presets import REPO, git, normalized_glb, source_identity, verify_source

FAMILY = "fold-flat-panel"
OUT = REPO / "apps/studio/public/sets/nesting-vessel/fold"


def encoded(doc):
    return (json.dumps(doc, ensure_ascii=False, separators=(",", ":"))+"\n").encode()


def native(root, cache, source, leaf):
    import trimesh
    from y4d_spec.geometry import render_part

    key = digest(encoded([source, leaf.params]))
    file = cache / (key+".stl")
    if file.is_file() and (cache/(key+".sha256")).is_file():
        if (cache/(key+".sha256")).read_text() != digest(file.read_bytes()):
            raise ValueError("stale checkpoint " + leaf.id)
    else:
        with tempfile.TemporaryDirectory() as dest:
            check = render_part(root, "main.py", "leaf", "leaf", params=leaf.params, stl_dir=Path(dest))
            if not (check.ok and not check.skipped and check.bodies == 1 and check.watertight
                    and check.volume > 0 and check.stl_path):
                raise ValueError(f"{leaf.id}: {check.problems}")
            file.write_bytes(Path(check.stl_path).read_bytes())
            (cache/(key+".sha256")).write_text(digest(file.read_bytes()))
    mesh = trimesh.load(file, force="mesh")
    height = leaf.thickness + (.4 if leaf.detail.startswith("cue") else 0)
    if (not mesh.is_volume or mesh.body_count != 1 or abs(mesh.bounds[0, 2]) > 1e-5
            or math.dist(mesh.extents, (leaf.width, leaf.length, height)) > 1e-4):
        raise ValueError("unexpected dimensions or topology for " + leaf.id)
    return mesh, file.read_bytes()


def flex_samples(mesh, tracks):
    """Add cuts to a copy for visualising a 6 mm web. STL geometry stays flat.

    Sample a constant-length neutral arc. This is a visual registration aid,
    not a prediction of printed elasticity, bend radius, strength or adhesion.
    """
    import numpy as np
    import trimesh

    pieces = []
    rest = mesh.copy()
    # Include the outer transitions so the underside of each bonding
    # land stays flat all the way to the start of the arc.
    for x in np.linspace(-3, 3, 13):
        pieces.append(rest.slice_plane([x, 0, 0], [-1, 0, 0]))
        rest = rest.slice_plane([x, 0, 0], [1, 0, 0])
    result = trimesh.util.concatenate(pieces+[rest])
    result.merge_vertices()
    if not math.isclose(mesh.volume, result.volume, rel_tol=1e-5):
        raise ValueError("slicing changed the flexure")
    for x, _, z in result.vertices:
        # Consumers read float32 metres and round to the nearest micrometre.
        # Quantise in precisely that frame before looking up each web vertex.
        key = ",".join(str(math.floor(float(np.float32(v*.001))*1e6+.5)) for v in (x, z))
        if key in tracks:
            continue
        samples = []
        for n in range(13):
            t = n*math.pi/24
            s = max(0, min(6, x+3))
            a = t*s/6
            xx = (6*math.sin(a)/t if t else s) - 12/math.pi - .4 + min(0, x+3)
            yy = .4 + (6*(1-math.cos(a))/t if t else 0)
            xx += max(0, x-3)*math.cos(t) - (.2-z)*math.sin(a)
            yy += max(0, x-3)*math.sin(t) + (.2-z)*math.cos(a)
            samples.append([round(xx, 5), round(yy, 5)])
        tracks[key] = samples
    return result


def build(out, cache, check):
    projects = REPO / "projects"
    pin = git(REPO, "rev-parse", ":projects")
    verify_source(projects, pin)
    source = source_identity(projects, pin, FAMILY)
    root = projects / FAMILY
    cache.mkdir(parents=True, exist_ok=True)
    design = recipe()
    plates = plan_plates(design)
    meshes, files, parts, tracks = {}, {}, {}, {}
    visual = []
    for key, leaf in design.leaves.items():
        mesh, data = native(root, cache, source["source_sha256"], leaf)
        meshes[key] = mesh
        files["parts/"+key+".stl"] = data
        parts[key] = {**asdict(leaf), "params": leaf.params, "sha256": digest(data),
                      "volume_mm3": round(float(mesh.volume), 4)}
        rgb = bytes.fromhex(PALETTE[leaf.stock][1][1:])
        # Rigid placements reference the middle of the substrate. The print
        # mesh and the 3MF keep their bed face at Z=0. Web samples have a
        # separate origin where the two inside faces meet.
        if leaf.detail == "flex":
            model = flex_samples(mesh, tracks)
        else:
            model = mesh.copy().apply_translation([0, 0, -leaf.thickness/2])
        visual.append((key, model, tuple(v/255 for v in rgb)))
        print(key, end=" ", flush=True)
    print(f"\n{len(parts)} native shapes")
    table = io.StringIO()
    csv_out = csv.writer(table)
    csv_out.writerow(["plate", "material", "colours", "part", "copies", "width_mm", "length_mm", "body_mm"])
    for plate in plates:
        data = model_3mf(plate, meshes)
        placed = proof(plate, data, meshes, edge=(BED-WINDOW)/2, bed=BED, spacing=GUTTER)
        files["plates/"+plate["id"]+".3mf"] = data
        plate["sha256"] = digest(data)
        for key, qty in Counter(i["part"] for i in plate["items"]).items():
            p = parts[key]
            csv_out.writerow([plate["id"], plate["material"], "+".join(plate["colors"]),
                              key, qty, p["width"], p["length"], p["thickness"]])
        print(plate["id"], placed, "closed bodies, bed and spacing verified")
    files["plates.csv"] = table.getvalue()
    files["READ-ME.txt"] = (Path(__file__).with_name("fold-case-guide.txt")).read_bytes()
    files["LICENSE.txt"] = (root/"LICENSE").read_bytes()
    for file in ("main.py", "project.json", "docs/README.md"):
        files["source/"+file] = (root/file).read_bytes()
    model = normalized_glb(visual)
    kit = dict(schema="fold-case/1", units="mm", pin=pin, source=source, bed=BED, window=WINDOW, gap=GUTTER,
               swatches=PALETTE, prompts=PROMPTS, parts=parts, uses=design.uses, plates=plates, joints=tracks,
               lid_seat_mm=93.4, model_sha256=digest(model))
    files["case.json"] = encoded(kit)
    package = archive(files)
    kit["zip_sha256"] = digest(package)
    output = {"case.json": encoded(kit), "case.glb": model, "A1-fold-flat.zip": package,
              "01-trial-rigid.3mf": files["plates/01-trial-rigid.3mf"],
              "02-trial-flex.3mf": files["plates/02-trial-flex.3mf"]}
    verify_source(projects, pin)
    if check:
        if {p.name for p in out.iterdir()} != set(output):
            raise ValueError("unexpected kit files")
        for name, data in output.items():
            if (out/name).read_bytes() != data:
                raise ValueError("kit drift: "+name)
    else:
        out.mkdir(parents=True, exist_ok=True)
        for name, data in output.items():
            (out/name).write_bytes(data)
    print(len(plates), "plates including two alternate languages", kit["zip_sha256"])


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--check", action="store_true")
    cli.add_argument("--out", type=Path, default=OUT)
    cli.add_argument("--work", type=Path, help="optional local checkpoints, outside the checkout")
    args = cli.parse_args()
    with tempfile.TemporaryDirectory() as temp:
        build(args.out, args.work or Path(temp), args.check)
