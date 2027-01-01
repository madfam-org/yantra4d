"""Extract playing coordinates from the catalogue's exact public sound graphs."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import zipfile
from pathlib import Path

STUDIO = Path(__file__).resolve().parents[2] / "apps/studio"
FILMS = {"kettle", "open-film", "loaded-skin", "coupled-heads"}


def require(valid, message):
    if not valid:
        raise ValueError(message)


def coordinate(system):
    attrs = system["attributes"]
    if system["law"] in FILMS:
        size = attrs["radius_mm"]
        require(0 < size < math.inf, "Invalid playing radius")
        return {"radius": size, "directional": attrs.get("load_offset_mm", 0) > 0}
    if system["law"] != "metal-shell" or system["colour"] == "jingle":
        return None
    motion = system["motion"]
    samples = motion["profile_mm"]
    require(
        motion["kind"] == "meridian" and len(samples) == 65, "Expected shell profile"
    )
    require(
        all(0 <= r < math.inf and math.isfinite(z) for r, z in samples),
        "Invalid shell station",
    )
    length = attrs["length_mm"]
    # Uniform samples of distance along the mid-surface. A chord across
    # a fold can be shorter than the distance on the shell.
    step = length / (len(samples) - 1)
    require(
        0 < length < math.inf
        and all(
            0 < math.dist(samples[i - 1], samples[i]) <= step + 0.001
            for i in range(1, len(samples))
        ),
        "Inconsistent meridian length",
    )
    row = {"length": length, "profile": samples}
    if attrs["grip_mm"]:
        require(0 < attrs["grip_mm"] < length - 4.5, "Invalid clamped grip")
        row.update(grip=attrs["grip_mm"])
    return row


def extract(graph, inspection):
    nodes = graph["nodes"]
    params = [node.get("params", {}) for node in nodes]
    systems = [p["system"] for p in params if "system" in p]
    ids = [node["id"] for node in nodes if "system" in node.get("params", {})]
    require(
        ids == [f"element_{i}" for i in range(len(systems))], "Unknown system ordering"
    )
    actuator = next(p["actuator"] for p in params if "actuator" in p)
    response = next((p["response"] for p in params if "response" in p), {})
    ports = next(p["ports"] for p in params if "ports" in p)
    contacts = next(
        p["structure"].get("contacts", []) for p in params if "structure" in p
    )
    require(len(ports) == len(inspection["positions"]), "Port count changed")
    require(0 <= actuator["hardness"] <= 1, "Invalid actuator hardness")
    parts = {p["id"]: p for p in inspection["parts"]}
    row = {
        "sound": inspection["instrument"]["sound"],
        "actuator": actuator["kind"],
        "hardness": actuator["hardness"],
        "sustain": actuator["sustain"],
        "fit": bool(response.get("ids")),
    }
    if any(g["name"] == "mute" for g in response.get("gestures") or []):
        row["declaresMute"] = True
    surfaces = {}
    shared_pluck = True
    for port, position in zip(ports, inspection["positions"]):
        sources = [systems[i] for i in port["sources"]]
        members = list(dict.fromkeys(s["node"] for s in sources))
        require(
            port["node"] == position["primary"]
            and members == position["resonators"]
            and port["controls"] == position["controls"],
            "Position binding changed",
        )
        wires = [s for s in sources if s.get("motion", {}).get("kind") == "wire"]
        require(
            [s["node"] for s in wires] == [s["id"] for s in position["spans"]],
            "String order changed",
        )
        for wire, span in zip(wires, position["spans"]):
            motion = wire["motion"]
            end = contacts[motion["contact"]]["ends_mm"][1]
            require(
                span["ends"] == [motion["start_mm"], end], "Speaking endpoints changed"
            )
        plucked = len(wires) == len(sources) and all(
            s["motion"]["action"] == "pluck" for s in wires
        )
        # A course instrument can include single strings. A directed stroke
        # still marks their own playing point, with no inter-string delay.
        shared_pluck &= (
            plucked
            and all("strike" not in s["attributes"] for s in wires)
            and "radius" not in port["controls"]
        )
        if len(wires) > 1 and plucked:
            require(0.018 <= actuator["contact"] <= 0.982, "Invalid course contact")
            row["course"] = actuator["contact"]
        for system in sources:
            key = system["node"]
            if system["law"] == "beam":
                bar = parts[key]
                length = system["attributes"]["length_mm"]
                require(
                    bar["slug"] == "tuned-bar"
                    and abs(bar["mm"][1] - length) < 0.000001,
                    "Bar length does not match the playing axis",
                )
            item = coordinate(system)
            if item is not None:
                require(
                    surfaces.setdefault(key, item) == item,
                    "Inconsistent shared resonator",
                )
    if "course" in row:
        require(shared_pluck, "Course overrides the actuator")
    if surfaces:
        row["surfaces"] = surfaces
    return row


def generate(sounds, studio):
    folder = studio / "src/components/instruments"
    catalog = json.loads((folder / "catalog.json").read_bytes())
    rows = {}
    notice = None
    for model in catalog["items"]:
        slug = model["slug"]
        data = (sounds / slug / "sound.graph.json").read_bytes()
        require(
            hashlib.sha256(data).hexdigest() == model["sound"],
            f"Changed graph for {slug}",
        )
        graph = json.loads(data)
        notice = notice or graph["meta"]["notice"]
        require(
            graph["meta"]["licence"] == "MIT" and notice == graph["meta"]["notice"],
            f"Unexpected licence for {slug}",
        )
        archive = studio / "public/instruments" / f"{slug}.zip"
        require(
            hashlib.sha256(archive.read_bytes()).hexdigest() == model["sha256"],
            f"Changed archive for {slug}",
        )
        with zipfile.ZipFile(archive) as z:
            inspection = json.loads(z.read("inspection.json"))
        require(
            inspection["instrument"]["sound"] == model["sound"]
            and inspection["sounds"] == catalog["sounds"],
            f"Sound binding changed for {slug}",
        )
        rows[slug] = extract(graph, inspection)
    return {"revision": catalog["sounds"], "notice": notice, "items": rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sounds", type=Path, required=True)
    parser.add_argument("--studio", type=Path, default=STUDIO)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    data = generate(args.sounds, args.studio)
    output = args.studio / "src/components/instruments/playing.json"
    text = (
        json.dumps(data, sort_keys=True, allow_nan=False, separators=(",", ":")) + "\n"
    )
    if args.write:
        output.write_text(text, encoding="utf-8")
    require(output.read_bytes() == text.encode(), "Refresh playing.json")
    print(f"Verified {len(data['items'])} instrument playing maps")


if __name__ == "__main__":
    main()
