#!/usr/bin/env python3
"""Render actual lip clearances for the offline Studio plate, using y4d-spec.

Only the base changes. Render the cap at both limits too and refuse to share
one cap across the sweep if the cartridge has made that assumption invalid.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import tempfile
from pathlib import Path

from render_commons_presets import (
    REPO, ArchiveError, file_hash, git, normalized_glb, source_identity, verify_source,
)

FAMILY = "nesting-vessel"
ROOT = REPO / "apps/studio"
ASSETS = ROOT / "public/sets" / FAMILY / "fit"
INDEX = ROOT / "src/components/nesting/fit.json"


def render(project: Path, work: Path, params: dict, part: str):
    import trimesh
    from y4d_spec.geometry import render_part

    result = render_part(project, "main.py", "pair", part, params=params, stl_dir=work)
    if (not result.ok or result.skipped or not result.watertight or result.bodies != 1
            or not result.stl_path or result.volume <= 0):
        raise ArchiveError(f"{part} {params}: invalid solid: {result.problems}")
    mesh = trimesh.load(result.stl_path, force="mesh")
    if not mesh.is_volume:
        raise ArchiveError("expected a single closed positive-volume mesh")
    return normalized_glb([(part, mesh, (1, 1, 1))])


def sweep(project: Path, name: str, params: dict, gaps: list[int], work: Path):
    cap = render(project, work, {**params, "clearance": gaps[0] / 100}, "cap")
    if cap != render(project, work, {**params, "clearance": gaps[-1] / 100}, "cap"):
        raise ArchiveError(f"{name}: the cap now depends on clearance")
    if params["coupon"]:
        yield f"{name}-cap.glb", cap
    for gap in gaps:
        if gap == 30 and not params["coupon"]:
            continue  # the factory pair already provides this exact preset
        base = render(project, work, {**params, "clearance": gap / 100}, "base")
        yield f"{name}-{gap}.glb", base


def run(check: bool):
    projects = REPO / "projects"
    pin = git(REPO, "rev-parse", ":projects")
    verify_source(projects, pin)
    source = source_identity(projects, pin, FAMILY)
    project = projects / FAMILY
    manifest = json.loads((project / "project.json").read_bytes())
    clearance = next(p for p in manifest["parameters"] if p["id"] == "clearance")
    lo, hi, step = [round(100 * clearance[k]) for k in ("min", "max", "step")]
    gaps = list(range(lo, hi + 1, step))
    if gaps != list(range(15, 51, 5)) or clearance["default"] != .3:
        raise ArchiveError("review clearance controls against the changed manifest")
    wanted = {}
    with tempfile.TemporaryDirectory(prefix="nesting-fit-") as work:
        for preset in manifest["presets"]:
            for name, data in sweep(project, preset["id"], preset["values"], gaps, Path(work)):
                wanted[name] = hashlib.sha256(data).hexdigest()
                dest = ASSETS / name
                if check:
                    if not dest.is_file() or file_hash(dest) != wanted[name]:
                        raise ArchiveError("stale fit asset " + name)
                else:
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(data)
            print(preset["id"], "closed solids, common cap at both limits")
    verify_source(projects, pin)
    index = {"pin": pin, "source": source["source_sha256"], "hundredths": gaps, "files": wanted}
    if check:
        if json.loads(INDEX.read_bytes()) != index or {p.name for p in ASSETS.glob("*.glb")} != set(wanted):
            raise ArchiveError("stale fit index or extra GLB")
    else:
        INDEX.write_text(json.dumps(index, indent=2) + "\n")
    print(f"{len(wanted)} verified clearance variants and ring parts")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    run(parser.parse_args().check)
