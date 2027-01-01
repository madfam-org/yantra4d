"""Numerical acceptance checks for the evaluated instrument packs, in assembly mm.

The solver binds sound to a mesh identity. These checks inspect the actual
triangles, control locations and dimensional inputs before a pack can ship.
"""

from __future__ import annotations

import math
from collections import Counter
from dataclasses import dataclass, field

import numpy as np


def closed_mesh(surface, name):
    # Face normals can split a CAD edge into multiple vertex buffers. Weld
    # equal positions only. A tolerance weld could conceal a real gap.
    points = surface.points
    a, b, c = points[surface.triangles.T]
    if not np.all(np.linalg.norm(np.cross(b - a, c - a), axis=1) > 0):
        raise ValueError(f"{name}: collapsed triangle")
    _, ids = np.unique(points, axis=0, return_inverse=True)
    t = ids.reshape(-1)[surface.triangles]
    u = t.ravel()
    v = np.roll(t, -1, axis=1).ravel()
    edge = np.minimum(u, v) * len(points) + np.maximum(u, v)
    _, index, counts = np.unique(edge, return_inverse=True, return_counts=True)
    if np.any(counts != 2):
        raise ValueError(f"{name}: open or non-manifold edge")
    if np.any(np.bincount(index, weights=np.sign(u - v))):
        raise ValueError(f"{name}: inconsistent winding")


def surface_distance(surface, local):
    """Minimum distance to triangles, including face interiors, edges and tips."""

    def dot(u, v):
        return np.einsum("ij,ij->i", u, v)

    a, b, c = surface.points[surface.triangles.T] - local
    normal = np.cross(b - a, c - a)
    normal /= np.linalg.norm(normal, axis=1)[:, None]
    interior = np.ones(len(a), dtype=bool)
    nearest = np.inf
    for u, v in ((a, b), (b, c), (c, a)):
        interior &= dot(normal, np.cross(u, v)) >= 0
        d = v - u
        t = np.clip(-dot(u, d) / dot(d, d), 0, 1)
        nearest = np.minimum(nearest, np.linalg.norm(u + t[:, None] * d, axis=1))
    nearest[interior] = np.abs(dot(normal[interior], a[interior]))
    return float(nearest.min())


@dataclass
class GeometryAudit:
    counts: Counter = field(default_factory=Counter)
    maximum: dict = field(default_factory=dict)

    def limit(self, name, metric, error, tolerance=0.002):
        value = abs(float(error))
        if not value <= tolerance:
            raise ValueError(f"{name}: {metric} error {value:.8g} exceeds {tolerance}")
        self.maximum[metric] = max(value, self.maximum.get(metric, 0))

    def contact(self, part, target):
        self.counts["controls"] += 1
        datum = target["contact"]
        point = part.local(datum["origin"])
        lo, hi = part.surface.bounds
        self.limit(
            part.name, "bounds_mm", np.linalg.norm(point - np.clip(point, lo, hi))
        )
        self.limit(part.name, "normal", np.linalg.norm(datum["normal"]) - 1, 0.0002)
        move = target["movement"]
        if move["mode"] in {"hinge", "travel"}:
            self.limit(part.name, "axis", np.linalg.norm(move["direction"]) - 1, 0.0002)
            if not move["depth"] > 0:
                raise ValueError(f"{part.name}: no travel")
        # An aperture can be centred in air. A fret datum lies inside the
        # crown, and its actual point of contact depends on the played wire.
        if (
            target["role"] not in {"air_inlet", "tone_hole", "fret"}
            or part.slug == "wind-pad"
        ):
            self.limit(part.name, "surface_mm", surface_distance(part.surface, point))

    def wire(self, part, source, system, binding, movement=None):
        self.counts["spans"] += 1
        attr = system["attributes"]
        ends = binding["ends_mm"]
        # Compare both cut planes of the full, open wire in its own frame.
        axis = np.column_stack([part.surface.bounds[:, 0], np.zeros((2, 2))])
        deviation = np.linalg.norm(part.local(ends) - axis, axis=1)
        self.limit(part.name, "wire_ends_mm", deviation.max())
        start = system["motion"]["start_mm"]
        length = math.dist(start, ends[1])
        self.limit(part.name, "speaking_mm", length - attr["length_mm"])
        if source.slug in {"fret-wire", "tied-crown", "arched-stop"}:
            gap = surface_distance(source.surface, source.local(start))
            self.limit(part.name, "crown_mm", gap - attr["gauge_mm"] / 2)
            self.counts["crown_contacts"] += 1
        elif source.slug in {"mandal", "tangent-key"}:
            if not movement or movement["mode"] != "travel":
                raise ValueError(f"{source.name}: missing stop travel")
            # Translate the wire centre back along the declared stroke to
            # test the original mesh. Check both endpoints so a reversed
            # axis or a lever already touching the wire cannot pass.
            radius = attr["gauge_mm"] / 2
            depth = movement["depth"]
            point = np.asarray(start) - np.asarray(movement["direction"]) * depth
            rest = surface_distance(source.surface, source.local(start))
            full = surface_distance(source.surface, source.local(point))
            self.limit(source.name, "stop_clearance_mm", rest - radius - depth)
            self.limit(source.name, "stop_contact_mm", full - radius)
            self.counts["moving_stop_contacts"] += 1
        # Fundamental of the tensioned, bending wire over the actual
        # speaking length, before any performance or response adjustment.
        metres = length / 1000
        load = attr["tension_n"] + attr["bending_nm2"] * (math.pi / metres) ** 2
        hz = math.sqrt(load / attr["linear_kg_m"]) / (2 * metres)
        self.limit(part.name, "pitch_cents", 1200 * math.log2(hz / system["hz"]), 0.001)

    def instrument(self, model, net):
        report = model.verify()
        self.counts.update(
            instruments=1,
            parts=report["components"],
            triangles=report["triangles"],
            positions=len(net["ports"]),
            systems=len(net["systems"]),
        )
        for i, surface in model.meshes.items():
            closed_mesh(surface, f"{model.slug} mesh {i}")
        travels = {}
        for target in model.targets:
            self.contact(model[target["node"]], target)
            if target["movement"]["mode"] == "travel":
                travels[target["node"]] = target["movement"]
        columns = {}
        if net["family"] in {"brass", "woodwind"}:
            from design.duct import read_path

            prefixes = (
                ("chanter_", "drone_1_", "drone_2_", "drone_3_")
                if model.slug == "bagpipe"
                else ("",)
            )
            for prefix in prefixes:
                column = read_path(model, prefix)
                columns[column.source] = column
        if model.slug == "theremin":
            self.limit(
                "pitch",
                "aerial_mm",
                net["properties"]["aerial_mm"] - model["pitch"].surface.size[2],
            )
        if model.slug == "ocarina":
            from design.pipes import vessel

            air = vessel(model).systems
            for actual, expected in zip(net["systems"], air, strict=True):
                a, b = actual["attributes"], expected["attributes"]
                self.limit(
                    "top", "conductance_mm", a["conductance_mm"] - b["conductance_mm"]
                )
                self.limit("top", "volume_cm3", a["volume_cm3"] - b["volume_cm3"])
            return
        for port in net["ports"]:
            primary = model[port["node"]]
            for i in port["sources"]:
                system = net["systems"][i]
                part = model[system["node"]]
                motion = system.get("motion", {})
                if motion.get("kind") == "wire":
                    binding = net["structure"]["contacts"][motion["contact"]]
                    self.wire(part, primary, system, binding, travels.get(primary.name))
                else:
                    self.dimensions(model, part, system, port, columns)

    def dimensions(self, model, part, system, port, columns):
        """Re-read dimensions from the same native geometry tools as the solver."""
        law = system["law"]
        attrs = system["attributes"]
        controls = port["controls"]
        x, y, z = part.surface.size
        v = part.values
        if columns:
            column = columns[part.name]
            slide = controls["slide_mm"]
            # The native solver emits numerical controls as floats. Canonical
            # pack JSON represents whole valve masks as integers.
            valves = controls["valves"]
            if (
                not 0 <= slide <= column.slide
                or type(valves) not in (int, float)
                or not 0 <= valves < 1 << len(column.valves)
                or int(valves) != valves
            ):
                raise ValueError(f"{part.name}: impossible valve or slide setting")
            mask = int(valves)
            extra = sum(mm for i, mm in column.valves.items() if mask & (1 << i))
            expected = {
                "length_mm": column.mm + extra + 2 * slide,
                "inlet_mm": 2000 * column.sections[0].inlet,
                "outlet_mm": 2000 * column.sections[-1].outlet,
            }
        elif law == "beam":
            expected = {"width_mm": x, "length_mm": y, "thickness_mm": z}
        elif law == "free-reed":
            from design.reeds import dimensions

            slot = model["slot_" + part.name.removeprefix("reed_")]
            fields = (
                "length_mm",
                "width_mm",
                "stock_mm",
                "set_mm",
                "plate_mm",
                "clearance_mm",
            )
            expected = dict(zip(fields, dimensions(part, slot) * 1000, strict=True))
        elif law == "jet":
            from design.pipes import cane, organ

            if model.slug == "pan-flute":
                _, _, air = cane(part, model[part.name.replace("pipe_", "stop_")])
            else:
                _, _, air = organ(part)
            expected = {k: air[k] for k in ("bore_mm", "length_mm")}
        elif law == "metal-shell":
            from design.shell import strip

            expected = {
                "depth_mm": 1000 * np.ptp(strip(part)[:, :, 1]),
                "diameter_mm": v["diameter"],
            }
        elif law == "jaw-spring":
            expected = {
                "length_mm": x - v["stock"] - v["root"],
                "width_mm": y,
                "tip_mm": z,
            }
        elif law in {"kettle", "coupled-heads", "loaded-skin", "open-film"}:
            from design.drums import film, rim

            hoop = {
                "kettle": "hoop",
                "open-film": "rim",
                "loaded-skin": part.name.replace("_skin", "_rim"),
                "coupled-heads": part.name + "_hoop",
            }[law]
            expected = {
                "thickness_mm": 1000 * film(part).stock,
                "radius_mm": 1000 * rim(part, model[hoop]),
            }
        elif law == "snares":
            expected = {"span_mm": v["diameter"] - 2 * v["inset"]}
        elif law == "heterodyne":
            expected = {"distance_mm": controls["distance_mm"]}
        elif law == "oscillator":
            # The electronic oscillator has no resonating wooden part.
            keys = [t for t in model.play("key") if t["node"] == port["node"]]
            if len(keys) != 1 or keys[0]["sound"]["note"] != system["note"]:
                raise ValueError(f"{part.name}: wrong oscillator key")
            self.limit(
                part.name, "dip_mm", keys[0]["movement"]["depth"] - controls["dip_mm"]
            )
            return
        else:
            raise ValueError(f"{part.name}: unverified resonator {law}")
        for name, value in expected.items():
            self.limit(f"{part.name} {name}", "dimension_mm", attrs[name] - value)
