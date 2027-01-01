"""Regression probes for the numerical pack checks. No CAD kernel required."""

import math
from importlib import import_module
from types import SimpleNamespace

import pytest

np = pytest.importorskip("numpy")
geometry = import_module("scripts.dev.instrument_geometry")


def tetrahedron():
    vertices = np.asarray([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], float)
    # Split every face as a CAD exporter does at hard edges.
    faces = [[0, 2, 1], [0, 1, 3], [1, 2, 3], [2, 0, 3]]
    return SimpleNamespace(
        points=vertices[faces].reshape(-1, 3),
        triangles=np.arange(12).reshape(-1, 3),
        bounds=np.asarray([[0, 0, 0], [1, 1, 1]], float),
    )


def test_weld_only_equal_positions():
    shape = tetrahedron()
    geometry.closed_mesh(shape, "closed")
    shape.points[0, 0] += 1e-9
    with pytest.raises(ValueError, match="open or non-manifold edge"):
        geometry.closed_mesh(shape, "crack")


def test_winding_degeneracy_and_extra_faces():
    shape = tetrahedron()
    shape.triangles[0] = shape.triangles[0, ::-1]
    with pytest.raises(ValueError, match="winding"):
        geometry.closed_mesh(shape, "flipped")
    shape.triangles = np.vstack([shape.triangles, shape.triangles[0]])
    with pytest.raises(ValueError, match="non-manifold"):
        geometry.closed_mesh(shape, "duplicate")
    shape.points[0] = (shape.points[1] + shape.points[2]) / 2
    with pytest.raises(ValueError, match="collapsed"):
        geometry.closed_mesh(shape, "collinear")


@pytest.mark.parametrize(
    "point,distance",
    [
        ([0.25, 0.25, 0], 0),
        ([0.25, 0.25, -2], 2),
        ([0.3, -1, -1], math.sqrt(2)),
        ([0, 0, 4], 3),
        ([0.25, 0.25, 0.25], 0.25 / math.sqrt(3)),
    ],
)
def test_nearest_face_edge_and_corner(point, distance):
    assert geometry.surface_distance(tetrahedron(), point) == pytest.approx(distance)


def test_only_solid_controls_must_lie_on_a_face():
    part = SimpleNamespace(
        name="hole",
        slug="tone-vent",
        surface=tetrahedron(),
        local=lambda p: np.asarray(p) - [0, 3, 0],
    )
    datum = {"origin": [0.25, 3.25, 0.25], "normal": [0, 0, 1]}
    target = {"role": "tone_hole", "contact": datum, "movement": {"mode": "fixed"}}
    audit = geometry.GeometryAudit()
    audit.contact(part, target)
    part.slug = "wind-pad"
    with pytest.raises(ValueError, match="surface_mm"):
        audit.contact(part, target)
    datum["origin"][2] = 2
    with pytest.raises(ValueError, match="bounds_mm"):
        audit.contact(part, target)
    datum["origin"][2] = 0
    target["movement"] = {"mode": "travel", "direction": [0, 0, 2], "depth": 1}
    with pytest.raises(ValueError, match="axis"):
        audit.contact(part, target)


def test_closed_string_cut_planes_and_speaking_pitch_are_independent():
    # A 1 m wire along assembly +Y, stopped halfway.
    surface = SimpleNamespace(bounds=np.asarray([[0, -1, -1], [1000, 1, 1]], float))
    wire = SimpleNamespace(
        name="wire",
        slug="instrument-string",
        surface=surface,
        local=lambda p: np.asarray(p)[:, [1, 0, 2]],
    )
    binding = {"ends_mm": [[0, 0, 0], [0, 1000, 0]]}
    attrs = {"length_mm": 500, "tension_n": 100, "linear_kg_m": 0.01, "bending_nm2": 0}
    system = {"attributes": attrs, "motion": {"start_mm": [0, 500, 0]}, "hz": 100}
    audit = geometry.GeometryAudit()
    audit.wire(wire, wire, system, binding)
    with pytest.raises(ValueError, match="pitch_cents"):
        audit.wire(wire, wire, {**system, "hz": 101}, binding)
    with pytest.raises(ValueError, match="speaking_mm"):
        audit.wire(wire, wire, {**system, "motion": {"start_mm": [0, 501, 0]}}, binding)
    with pytest.raises(ValueError, match="wire_ends_mm"):
        audit.wire(wire, wire, system, {"ends_mm": list(reversed(binding["ends_mm"]))})


@pytest.mark.parametrize("kind", ["mandal", "tangent-key"])
def test_stop_closes_the_rest_gap_at_full_travel(kind):
    wire = SimpleNamespace(
        name="wire",
        surface=SimpleNamespace(bounds=np.array([[0, -1, -1], [1000, 1, 1]])),
        local=lambda p: np.asarray(p)[:, [1, 0, 2]],
    )
    # A stop face at X = 3 mm approaches a wire of radius 1 mm along -X.
    stop = SimpleNamespace(
        name="stop",
        slug=kind,
        surface=tetrahedron(),
        local=lambda p: np.asarray(p) - [3, 499.75, -0.25],
    )
    binding = {"ends_mm": [[0, 0, 0], [0, 1000, 0]]}
    system = {
        "attributes": {
            "gauge_mm": 2,
            "length_mm": 500,
            "tension_n": 100,
            "linear_kg_m": 0.01,
            "bending_nm2": 0,
        },
        "motion": {"start_mm": [0, 500, 0]},
        "hz": 100,
    }
    move = {"mode": "travel", "direction": [-1, 0, 0], "depth": 2}
    audit = geometry.GeometryAudit()
    audit.wire(wire, stop, system, binding, move)
    assert audit.counts["moving_stop_contacts"] == 1
    with pytest.raises(ValueError, match="missing stop travel"):
        audit.wire(wire, stop, system, binding)
    with pytest.raises(ValueError, match="stop_clearance_mm"):
        audit.wire(wire, stop, system, binding, {**move, "depth": 1})
    with pytest.raises(ValueError, match="stop_contact_mm"):
        audit.wire(wire, stop, system, binding, {**move, "direction": [1, 0, 0]})


def test_folded_valve_adds_path_only_when_its_button_is_pressed():
    audit = geometry.GeometryAudit()
    head = SimpleNamespace(
        name="head", surface=SimpleNamespace(size=[0, 0, 0]), values={}
    )
    bore = SimpleNamespace(
        mm=1000,
        slide=0,
        valves={0: 170},
        sections=[SimpleNamespace(inlet=0.005, outlet=0.03)],
    )
    system = {
        "law": "lip",
        "attributes": {"length_mm": 1170, "inlet_mm": 10, "outlet_mm": 60},
    }
    port = {"controls": {"valves": 1, "slide_mm": 0}}
    audit.dimensions(None, head, system, port, {"head": bore})
    port["controls"]["valves"] = 1.0
    audit.dimensions(None, head, system, port, {"head": bore})
    for invalid in (-1, 1.5, 2, True, "1", math.inf, math.nan):
        port["controls"]["valves"] = invalid
        with pytest.raises(ValueError, match="valve"):
            audit.dimensions(None, head, system, port, {"head": bore})
    port["controls"]["valves"] = 0
    with pytest.raises(ValueError, match="length_mm"):
        audit.dimensions(None, head, system, port, {"head": bore})
    port["controls"]["slide_mm"] = 2
    with pytest.raises(ValueError, match="slide"):
        audit.dimensions(None, head, system, port, {"head": bore})
