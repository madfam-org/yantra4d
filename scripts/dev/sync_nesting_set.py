#!/usr/bin/env python3
"""Publish the verified nesting-vessel archive subset used by Studio.

Run from the repository with its public projects submodule at the indexed pin.
The browser needs the original GLB, WebP plate and painted elevation per preset.
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

from render_commons_presets import (
    REPO, ArchiveError, check_archive, file_hash, git, safe_file,
    source_identity, verify_source,
)

FAMILY = "nesting-vessel"
ORDER = ("mouse", "fox", "jaguar", "zebra", "elephant")
STUDIO = REPO / "apps/studio"


def collect(archive: Path, projects: Path, pin: str) -> tuple[dict, dict[str, bytes]]:
    verify_source(projects, pin)
    manifest = check_archive(archive, pin)
    entries = {entry["preset"]: entry for entry in manifest["entries"]}
    if len(manifest["entries"]) != len(ORDER) or set(entries) != set(ORDER):
        raise ArchiveError("expected precisely the five nesting-vessel presets")
    project = json.loads((projects / FAMILY / "project.json").read_bytes())
    presets = {p["id"]: p["values"] for p in project["presets"]}
    identity = source_identity(projects, pin, FAMILY)
    figures, files = [], {}
    for name in ORDER:
        entry = entries[name]
        params = presets[name]
        if (entry["slug"] != FAMILY or entry["mode"] != "pair"
                or entry["source"] != {**identity, "params": params}
                or entry["parts"] != ["base", "cap"] or params["coupon"]
                or not all(part["watertight"] for part in entry["part_results"])):
            raise ArchiveError(f"wrong or incomplete pair: {name}")
        assets = entry["assets"]
        paint = assets.get("svg", {})
        ref = f"{FAMILY}/docs/projections/{name}-front.svg"
        if paint.get("source_path") != ref or file_hash(projects / ref) != paint.get("sha256"):
            raise ArchiveError(f"front projection differs from source: {name}")
        for kind in ("glb", "svg", "webp"):
            files[f"{name}.{kind}"] = safe_file(archive, assets[kind]["path"]).read_bytes()
        palette = list(dict.fromkeys(re.findall(r'#[a-fA-F0-9]{6}', files[name+".svg"].decode())))
        if len(palette) != 4:
            raise ArchiveError(f"expected four swatches: {name}")
        figures.append({"id": name, "palette": palette, "diameter": params["diameter"], "clearance": params["clearance"],
                        "glb": assets["glb"]["sha256"], "svg": assets["svg"]["sha256"],
                        "webp": assets["webp"]["sha256"],
                        "entry": entry["entry_digest"]})
    if [f["diameter"] for f in figures] != [32, 44, 56, 68, 80]:
        raise ArchiveError("size progression has changed, review the assembly transforms")
    return ({"slug": FAMILY, "pin": pin, "license": project["hyperobject"]["commons_license"],
             "source": identity["source_sha256"], "figures": figures}, files)


def sync(archive: Path, check: bool) -> None:
    pin = git(REPO, "rev-parse", ":projects")
    data, assets = collect(archive, REPO / "projects", pin)
    folder = STUDIO / "public/sets" / FAMILY
    targets = {folder / filename: blob for filename, blob in assets.items()}
    targets[STUDIO / "src/components/nesting/figures.json"] = (
        json.dumps(data, indent=2) + "\n").encode()
    for path, blob in targets.items():
        if check:
            if not path.is_file() or path.read_bytes() != blob:
                raise ArchiveError(f"stale preview: {path.relative_to(REPO)}")
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(blob)
    print(f"{FAMILY}: {len(assets)} original files, projects@{pin}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    try:
        sync(args.archive.resolve(), args.check)
    except (OSError, ArchiveError, KeyError, ValueError) as exc:
        parser.error(str(exc))
