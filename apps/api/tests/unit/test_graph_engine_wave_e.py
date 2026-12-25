"""Wave E: functions in formulas, and the nodes the converted commons need.

The converter (hyperobjects-spec `graph_convert`) writes graphs from cartridge scripts, so
every node here exists because scripts use what it does. Shapes are measured through the
same sandboxed runner a render uses.
"""
import importlib.util
import json
import math
import subprocess
import sys
from pathlib import Path

import pytest
from commons_sandbox import build_sandbox_builtins

from services.engine import graph_engine
from services.engine.graph_engine import GraphError, transpile

HAS_CADQUERY = importlib.util.find_spec("cadquery") is not None
RUNNER = Path(__file__).resolve().parents[2] / "services" / "engine" / "cq_runner.py"
SCHEMA = Path(__file__).resolve().parents[4] / "packages" / "schemas" / "graph.schema.json"


def graph(*nodes, parameters=None, derived=None, outputs=None):
    doc = {"version": "1.1.0", "nodes": list(nodes),
           "outputs": outputs or {"part": nodes[-1]["id"]}}
    if parameters:
        doc["parameters"] = parameters
    if derived:
        doc["derived"] = derived
    return doc


def node(node_id, node_type, inputs=None, **params):
    out = {"id": node_id, "type": node_type}
    if inputs:
        out["inputs"] = inputs
    if params:
        out["params"] = params
    return out


def circle(node_id="c", r=5, **params):
    return node(node_id, "profile_circle", r=r, **params)


class TestFunctions:
    def value(self, source, **env):
        # Under the names a render has, and no others.
        namespace: dict = {"__builtins__": build_sandbox_builtins("t")}
        exec(graph_engine._EXPR_HELPERS, namespace)  # noqa: S102 - the engine's own helpers
        exec(graph_engine._CALL_HELPER, namespace)  # noqa: S102
        scope = graph_engine._ExprScope()
        for name, value in env.items():
            scope.variables[name] = f"_g_p_{name}"
            namespace[f"_g_p_{name}"] = value
        return eval(scope.compile({"expr": source}, "t"), namespace)

    @pytest.mark.parametrize(("source", "expected"), [
        ("sqrt(16)", 4), ("abs(0 - 3)", 3), ("min(3, 1, 2)", 1), ("max(3, a)", 7),
        ("floor(0 - 1.5)", -2), ("ceil(1.2)", 2), ("round(2.5)", 2), ("round(3.5)", 4),
        ("sin(0)", 0), ("cos(0)", 1), ("tan(0)", 0), ("asin(1)", math.pi / 2),
        ("acos(1)", 0), ("atan(1)", math.pi / 4), ("atan2(1, 0 - 1)", 3 * math.pi / 4),
        ("hypot(3, 4)", 5), ("pow(2, 10)", 1024), ("exp(0)", 1), ("log(1)", 0),
        ("max(a, 1) * 2 + min(1, a)", 15), ("a > 2 ? sqrt(a + 2) : 0", 3),
    ])
    def test_value(self, source, expected):
        assert self.value(source, a=7) == pytest.approx(expected)

    @pytest.mark.parametrize("source", ["sqrt(0 - 1)", "asin(2)", "log(0)", "pow(0, 0 - 1)"])
    def test_outside_its_domain_is_nan_and_only_a_node_refuses_it(self, source):
        assert math.isnan(self.value(source))
        assert self.value(f"1 > 2 ? {source} : 5") == 5

    def test_the_helper_is_emitted_only_when_a_formula_calls(self):
        plain = graph(node("b", "box", w={"expr": "a"}), parameters={"a": {"default": 4}})
        calls = graph(node("b", "box", w={"expr": "max(a, 1)"}), parameters={"a": {"default": 4}})
        assert "_g_call" not in transpile(plain, {}, "t")
        assert "def _g_call" in transpile(calls, {}, "t")


class TestValidation:
    def refuse(self, match, *nodes, **more):
        with pytest.raises(GraphError, match=match):
            transpile(graph(*nodes, **more), {}, "t")

    def test_a_loft_needs_a_stack(self):
        self.refuse("a loft needs a stack", circle(), node("l", "loft", {"profile": "c"}))

    def test_a_stack_only_feeds_a_loft(self):
        self.refuse("feeds a loft", circle("a"), circle("b"),
                    node("s", "profile_stack", {"lower": "a", "upper": "b"}),
                    node("e", "extrude", {"profile": "s"}))

    def test_a_stack_is_not_an_upper_section(self):
        self.refuse("feeds a loft", circle("a"), circle("b"), circle("c"),
                    node("s", "profile_stack", {"lower": "a", "upper": "b"}),
                    node("t", "profile_stack", {"lower": "c", "upper": "s"}),
                    node("l", "loft", {"profile": "t"}))

    @pytest.mark.parametrize("segments", [
        [], [{"to": [1, 0]}], [{"to": [1, 0]}, {"via": [1, 1]}], [{"to": [1]}, {"to": [0, 0]}],
        [{"to": [1, 0], "bulge": 2}, {"to": [0, 0]}], "M0 0",
    ])
    def test_a_malformed_path(self, segments):
        self.refuse("segment", node("p", "profile_path", segments=segments),
                    node("e", "extrude", {"profile": "p"}))

    def test_i_is_read_only_where_copies_are_placed(self):
        self.refuse(r"reads \['i'\]", node("b", "box", w={"expr": "i"}))
        self.refuse(r"reads \['i'\]", node("b", "box"),
                    node("r", "repeat", {"shape": "b"}, count={"expr": "i"}))

    def test_i_cannot_name_a_parameter(self):
        self.refuse("reserved", node("b", "box", w={"expr": "i"}),
                    parameters={"i": {"default": 1}})

    def test_series_params_are_not_bindable(self):
        with pytest.raises(GraphError, match="takes one or the other"):
            transpile(graph(node("b", "box"), node("r", "repeat", {"shape": "b"})),
                      {("r", "x"): "gap"}, "t")
        with pytest.raises(GraphError, match="cannot be bound"):
            transpile(graph(node("b", "box"), node("r", "repeat", {"shape": "b"}, x=1)),
                      {("r", "x"): "gap"}, "t")


@pytest.mark.skipif(importlib.util.find_spec("jsonschema") is None, reason="jsonschema missing")
def test_the_schema_has_a_rule_for_every_node_and_its_params():
    schema = json.loads(SCHEMA.read_text())
    rules = {}
    for rule in schema["$defs"]["node"]["allOf"]:
        kind = rule["if"]["properties"]["type"]
        for name in kind.get("enum", [kind.get("const")]):
            rules[name] = rule["then"]["properties"]["params"].get("properties", {})
    assert set(rules) == set(graph_engine.NODE_TYPES)
    for name, spec in graph_engine.NODE_TYPES.items():
        assert set(rules[name]) == set(spec["params"]), name


# ── Real geometry ─────────────────────────────────────────────────────────────

def render(doc, tmp_path, params=None, part="part"):
    script, out = tmp_path / "graph.py", tmp_path / "out.stl"
    script.write_text(transpile(doc, {}, "wave_e"))
    run = subprocess.run(
        [sys.executable, str(RUNNER), str(script), str(out),
         json.dumps({"target_part": part, **(params or {})}), "stl"],
        capture_output=True, text=True, timeout=180, check=False)
    return run, out


def measure(doc, tmp_path, params=None, part="part"):
    """(volume, bounding box) of a graph rendered through the sandboxed runner."""
    trimesh = pytest.importorskip("trimesh")
    run, out = render(doc, tmp_path, params, part)
    assert run.returncode == 0 and out.exists(), run.stderr[-600:]
    mesh = trimesh.load(out)
    assert mesh.is_watertight
    return mesh.volume, [round(float(v), 1) for v in (*mesh.bounds[0], *mesh.bounds[1])]


@pytest.mark.skipif(not HAS_CADQUERY, reason="cadquery not installed")
class TestGeometry:
    @pytest.mark.parametrize(("nodes", "volume", "bounds"), [
        ([node("k", "cone", r1=6, r2=3, h=10)], math.pi * 10 * (36 + 18 + 9) / 3,
         [-6, -6, -5, 6, 6, 5]),
        ([node("t", "torus", major=10, minor=2)], 2 * math.pi**2 * 10 * 4,
         [-12, -12, -2, 12, 12, 2]),
        ([node("p", "profile_slot", length=20, width=8, x=1),
          node("e", "extrude", {"profile": "p"}, height=5)],
         5 * (12 * 8 + math.pi * 16), [-9, -4, 0, 11, 4, 5]),
        ([node("p", "profile_ellipse", rx=8, ry=3, plane="XZ"),
          node("e", "extrude", {"profile": "p"}, height=4)],
         4 * math.pi * 24, [-8, -4, -3, 8, 0, 3]),
        ([node("p", "profile_path", segments=[{"to": [10, 0]}, {"via": [5, 5], "to": [0, 0]}]),
          node("e", "extrude", {"profile": "p"}, height=2)],
         2 * math.pi * 12.5, [0, 0, 0, 10, 5, 2]),
        ([node("p", "profile_rect", w=20, d=20),
          node("e", "extrude_taper", {"profile": "p"}, height=10,
               taper=math.degrees(math.atan(0.5)))],
         10 * (400 + 200 + 100) / 3, [-10, -10, 0, 10, 10, 10]),
        ([circle("a", 6), circle("b", 3), node("s", "profile_stack",
          {"lower": "a", "upper": "b"}, height=10), node("l", "loft", {"profile": "s"},
                                                          ruled=True)],
         math.pi * 10 * 63 / 3, [-6, -6, 0, 6, 6, 10]),
        ([node("b", "box", w=4, d=4, h=4), node("r", "repeat", {"shape": "b"}, count=3,
          x={"expr": "10 * i"}, y={"expr": "i % 2 == 0 ? 0 : 6"})],
         3 * 64, [-2, -2, -2, 22, 8, 2]),
        ([node("b", "box", w=4, d=2, h=2), node("m", "translate", {"shape": "b"}, x=10),
          node("r", "repeat", {"shape": "m"}, count=4, x=0, angle={"expr": "90 * i"})],
         4 * 16, [-12, -12, -1, 12, 12, 1]),
    ], ids=["cone", "torus", "slot", "ellipse", "path", "taper", "loft", "repeat", "ring"])
    def test_a_node_makes_what_its_formula_says(self, nodes, volume, bounds, tmp_path):
        got, box = measure(graph(*nodes), tmp_path)
        assert got == pytest.approx(volume, rel=0.01)
        assert box == pytest.approx(bounds, abs=0.11)

    def test_three_sections_make_one_loft(self, tmp_path):
        doc = graph(circle("a", 6), circle("b", 3), circle("c", 6),
                    node("s", "profile_stack", {"lower": "a", "upper": "b"}, height=10),
                    node("t", "profile_stack", {"lower": "s", "upper": "c"}, height=20),
                    node("l", "loft", {"profile": "t"}, ruled=True))
        volume, box = measure(doc, tmp_path)
        assert volume == pytest.approx(2 * math.pi * 10 * 63 / 3, rel=0.01)
        assert box[5] == 20

    def test_a_thread_has_its_pitch_and_length(self, tmp_path):
        rib = node("p", "profile_polyline", plane="XZ",
                   points=[[5, -0.6], [6, -0.2], [6, 0.2], [5, 0.6]])
        doc = graph(rib, node("w", "sweep_helix", {"profile": "p"}, pitch=2, height=6,
                              radius=5))
        volume, box = measure(doc, tmp_path)
        # Each of the three turns carries the rib's area round its centre of area.
        assert volume == pytest.approx(3 * 0.8 * 2 * math.pi * (5 + 2 / 4.8), rel=0.01)
        assert box[5] - box[2] == pytest.approx(7.2, abs=0.2)

    def test_the_side_not_chosen_is_not_built(self, tmp_path):
        # A hole of diameter 0 cannot be drawn; with `drill` off nobody asks for it.
        doc = graph(node("b", "box"), node("h", "hole", {"shape": "b"}, diameter={"expr": "d"}),
                    node("s", "select", {"if_true": "h", "if_false": "b"},
                         when={"expr": "d > 0"}), parameters={"d": {"default": 3}})
        assert measure(doc, tmp_path, {"d": 0})[0] == pytest.approx(1000)
        assert measure(doc, tmp_path)[0] == pytest.approx(1000 - math.pi * 22.5, rel=0.01)

    def test_a_part_does_not_fail_for_another(self, tmp_path):
        doc = graph(node("a", "box"), node("z", "box", w={"expr": "d"}),
                    parameters={"d": {"default": 0}}, outputs={"good": "a", "bad": "z"})
        assert measure(doc, tmp_path, part="good")[0] == pytest.approx(1000)
        run, _ = render(doc, tmp_path, part="bad")
        assert run.returncode != 0

    def test_require_refuses_by_name(self, tmp_path):
        doc = graph(node("b", "box", w={"expr": "w"}),
                    node("limits", "require", {"shape": "b"}, when={"expr": "w <= 20"}),
                    parameters={"w": {"default": 10}})
        assert measure(doc, tmp_path)[0] == pytest.approx(1000)
        run, _ = render(doc, tmp_path, {"w": 21})
        assert run.returncode != 0
        assert "limits: this design does not allow these settings" in run.stderr + run.stdout

    # At half the cube the kernel raises; past it, it returns a broken body in silence.
    @pytest.mark.parametrize("radius", [5, 6, 8])
    def test_a_rounding_that_does_not_fit_is_skipped_when_asked(self, radius, tmp_path):
        doc = graph(node("b", "box"),
                    node("f", "fillet", {"shape": "b"}, radius=radius, if_possible=True))
        assert measure(doc, tmp_path)[0] == pytest.approx(1000)

    def test_a_rounding_that_does_not_fit_fails_when_not_asked(self, tmp_path):
        doc = graph(node("b", "box"), node("f", "fillet", {"shape": "b"}, radius=5))
        assert render(doc, tmp_path)[0].returncode != 0

    def test_a_rounding_can_name_the_faces_whose_edges_it_takes(self, tmp_path):
        doc = graph(node("b", "box"),
                    node("f", "chamfer", {"shape": "b"}, faces=">Z", edges="|X", distance=1))
        assert measure(doc, tmp_path)[0] == pytest.approx(1000 - 2 * 5, rel=0.001)
