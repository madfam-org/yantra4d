"""Wave E: functions in formulas, and the nodes the converted commons need.

The converter (hyperobjects-spec `graph_convert`) writes graphs from cartridge scripts, so
every node here exists because scripts use what it does. Shapes are measured through the
same sandboxed runner a render uses.
"""
import dis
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


def _globals_read(code) -> set[str]:
    names = {i.argval for i in dis.get_instructions(code)
             if i.opname in ("LOAD_GLOBAL", "LOAD_NAME")}
    for inner in code.co_consts:
        if hasattr(inner, "co_code"):
            names |= _globals_read(inner)
    return names


def test_every_helper_uses_only_names_the_sandbox_has():
    # A missing name inside a `try` does not fail a render: it changes the shape. The
    # functions of a formula were all "not a number" until this was checked.
    helpers = {name: value for name, value in vars(graph_engine).items()
               if name.endswith(("_HELPER", "_HELPERS"))}
    assert len(helpers) > 10
    codes = {name: compile(text, name, "exec") for name, text in helpers.items()}
    defined = {name for code in codes.values() for name in code.co_names if name[:3] in ("_g_", "_G_")}
    allowed = set(build_sandbox_builtins("t")) | {"cq", "math"} | defined
    for name, code in codes.items():
        assert _globals_read(code) <= allowed, name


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


    @pytest.mark.parametrize(("match", "bad"), [
        ("printable characters", node("t", "text", text="x" * 65)),
        ("printable characters", node("t", "text", text="a\nb")),
        ("must be one of Liberation Sans", node("t", "text", font="Comic Sans")),
        ("literal values", node("t", "text", text={"expr": "1"})),
        ("different point numbers", node("t", "polyhedron", faces=[[0, 1, 1]] * 4)),
        ("different point numbers", node("t", "polyhedron", faces=[[0, 1]] * 4)),
        (r"\[x, y, z\]", node("t", "polyhedron", points=[[0, 0]] * 4)),
        ("between 3 and 2000", node("t", "skin", rings=2)),
        ("must be one of all", node("t", "fillet", {"shape": "b"}, pick="longest")),
        (r"\[x, y, z\]", node("t", "fillet", {"shape": "b"}, point=[1, 2])),
    ])
    def test_a_malformed_setting(self, match, bad):
        self.refuse(match, node("b", "box"), bad)

    @pytest.mark.parametrize(("match", "path"), [
        ("where the path starts", [{"via": [1, 1], "to": [0, 0]}, {"to": [1, 0]}]),
        ("expected 2", [{"to": [0, 0]}]),
        ("through", [{"to": [0, 0]}, {"through": [], "to": [1, 0]}]),
        ("must be", [{"to": [0, 0]}, {"through": [[1, 1]], "via": [1, 1], "to": [1, 0]}]),
        ("must be", [{"to": [0, 0]}, {"radii": [1, 1], "to": [1, 0]}]),
    ])
    def test_a_malformed_open_path(self, match, path):
        self.refuse(match, circle(), node("w", "sweep_path", {"profile": "c"}, path=path))

    def test_j_is_read_only_where_a_skin_is_drawn(self):
        self.refuse(r"reads \['j'\]", node("p", "profile_series", x={"expr": "j"}),
                    node("e", "extrude", {"profile": "p"}))

    @pytest.mark.parametrize(("match", "spec"), [
        ("'measure' is", {"default": "AB", "measure": "width"}),
        ("goes without a 'map'", {"default": "AB", "measure": "length", "map": {"AB": 2}}),
        ("printable characters", {"default": 3, "measure": "length"}),
        ("printable characters", {"default": "x" * 65, "measure": "length"}),
    ])
    def test_a_malformed_measured_text(self, match, spec):
        self.refuse(match, node("b", "box", w={"expr": "word"}), parameters={"word": spec})

    def test_a_measured_text_reaches_the_script_only_as_a_literal(self):
        words = "'); import os #\\"
        script = transpile(graph(node("b", "box", w={"expr": "word"}), parameters={
            "word": {"default": words, "measure": "length"}}), {}, "t")
        assert f"_g_p_word = _g_length(_param(lambda: word, None), {ascii(words)})" in script

    def test_a_text_reaches_the_script_only_as_a_literal(self):
        words = "'); import os #\\"
        script = transpile(graph(node("t", "text", text=words)), {}, "t")
        assert f"_g_text({ascii(words)}, " in script
        bound = transpile(graph(node("t", "text", text="ok")), {("t", "text"): "name"}, "t")
        assert "_g_text(_param(lambda: name, 'ok'), " in bound


@pytest.mark.skipif(importlib.util.find_spec("jsonschema") is None, reason="jsonschema missing")
def test_the_schema_accepts_every_default_and_the_new_segments():
    import jsonschema

    check = jsonschema.Draft7Validator(json.loads(SCHEMA.read_text()))
    for name, spec in graph_engine.NODE_TYPES.items():
        inputs = dict.fromkeys(spec["inputs"], "b")
        written = node("n", name, inputs, **{p: d for p, (_, d) in spec["params"].items()})
        assert not list(check.iter_errors(graph(node("b", "box"), written))), name
    curve = [{"to": [0, 0]}, {"through": [[1, 1], [2, 0]], "to": [3, 1]}]
    assert check.is_valid(graph(circle(), node("w", "sweep_path", {"profile": "c"}, path=curve)))
    both = [{"to": [0, 0]}, {"through": [[1, 1]], "via": [1, 1], "to": [3, 1]}]
    assert not check.is_valid(graph(node("p", "profile_path", segments=both)))
    bow = {"centre": [0, 0], "radii": [{"expr": "2 * 4"}, 5], "to": [-8, 0]}
    assert check.is_valid(graph(node("p", "profile_path", segments=[bow, {"to": [8, 0]}])))
    for broken in ({**bow, "via": [0, 5]}, {"centre": [0, 0], "to": [1, 1]}):
        assert not check.is_valid(graph(node("p", "profile_path", segments=[broken, broken])))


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


RING = [node("o", "cylinder", r=10, h=5), node("i", "cylinder", r=5, h=5),
        node("r", "cut", {"a": "o", "b": "i"})]
RING_VOLUME = math.pi * 75 * 5
# What a 0.5 chamfer takes off one edge of the bore, and off one outer edge.
BORE_EDGE, OUTER_EDGE = (2 * math.pi * r * 0.125 for r in (5 + 0.5 / 3, 10 - 0.5 / 3))


def by_angle(radius, count, offset=0):
    """x and y formulas for `count` points round a circle."""
    turn = f"i * 2 * 3.141592653589793 / {count}"
    return {"x": {"expr": f"{offset} + {radius} * cos({turn})"},
            "y": {"expr": f"{radius} * sin({turn})"}}


def polygon_area(radius, count):
    return count / 2 * radius**2 * math.sin(2 * math.pi / count)


HALF_RING = [-10.5, 0, -1, 10.5, 10.5, 1]


@pytest.mark.skipif(not HAS_CADQUERY, reason="cadquery not installed")
class TestShapesFromFormulas:
    @pytest.mark.parametrize(("nodes", "volume", "bounds"), [
        ([node("p", "profile_series", count=12, **by_angle(10, 12)),
          node("e", "extrude", {"profile": "p"}, height=10)],
         3000, [-10, -10, 0, 10, 10, 10]),
        ([node("p", "profile_series", count=24, smooth=True, **by_angle(10, 24)),
          node("e", "extrude", {"profile": "p"}, height=10)],
         1000 * math.pi, [-10, -10, 0, 10, 10, 10]),
        ([node("p", "profile_rect", w=10, d=2),
          node("e", "extrude_twist", {"profile": "p"}, height=10, angle=90)],
         200, [-5.1, -5.1, 0, 5.1, 5.1, 10]),
        ([node("t", "polyhedron")], 1000 / 6, [0, 0, 0, 10, 10, 10]),
        # The same tetrahedron with every face turned inside out.
        ([node("t", "polyhedron", faces=[[0, 1, 2], [0, 3, 1], [1, 3, 2], [2, 3, 0]])],
         1000 / 6, [0, 0, 0, 10, 10, 10]),
        ([node("s", "skin", around=24, rings=4, z={"expr": "5 * j"}, **by_angle(10, 24))],
         15 * polygon_area(10, 24), [-10, -10, 0, 10, 10, 15]),
        ([node("p", "profile_rect", w=4, d=2),
          node("w", "sweep_path", {"profile": "p"}, plane="XZ", path=[
              {"to": [0, 0]}, {"to": [20, 0]},
              {"via": [20 + 10 * math.sin(math.pi / 4), 10 - 10 * math.cos(math.pi / 4)],
               "to": [30, 10]}])],
         8 * (20 + 5 * math.pi), [0, -1, -2, 32, 1, 10]),
        # A section drawn in another plane and off its centre: x across, y up.
        ([node("p", "profile_rect", w=4, d=2, x=3, plane="YZ"),
          node("w", "sweep_path", {"profile": "p"}, plane="XY",
               path=[{"to": [0, 0]}, {"to": [20, 0]}])],
         160, [0, 1, -1, 20, 5, 1]),
        ([node("p", "profile_circle", r=0.5, x=10, plane="XZ"),
          node("w", "sweep_helix", {"profile": "p"}, pitch=5, height=10, radius=10,
               square=True)],
         math.pi / 4 * 2 * math.hypot(20 * math.pi, 5), [-10.5, -10.5, -0.5, 10.5, 10.5, 10.5]),
        ([node("p", "profile_circle", r=0.5, x=10, plane="XZ"),
          node("w", "sweep_helix", {"profile": "p"}, pitch=5, height=10, radius=10,
               square=True, left_handed=True)],
         math.pi / 4 * 2 * math.hypot(20 * math.pi, 5), [-10.5, -10.5, -0.5, 10.5, 10.5, 10.5]),
        ([node("b", "box"), node("s", "scale", {"shape": "b"}, factor=1.5)],
         3375, [-7.5, -7.5, -7.5, 7.5, 7.5, 7.5]),
        # Two cubes that run into each other are still two cubes.
        ([node("a", "box"), node("b", "translate", {"shape": "a"}, x=3),
          node("g", "group", {"a": "a", "b": "b"})],
         2000, [-5, -5, -5, 8, 5, 5]),
        ([node("b", "box"), node("r", "repeat", {"shape": "b"}, count=3, joined=False,
                                 x={"expr": "4 * i"})],
         3000, [-5, -5, -5, 13, 5, 5]),
        # Half a ring, 1 wide and 2 high: its section times the length of its middle line.
        ([node("b", "bent_bar", count=25, radius=10, angle={"expr": "i * 7.5"}, z=0,
               wide=1, high=2)],
         2 * 10 * math.pi, HALF_RING),
    ], ids=["series", "smooth", "twist", "faces", "faces inside out", "skin", "sweep",
            "sweep offset", "square thread", "square left thread", "scale", "group", "apart",
            "bent bar"])
    def test_a_node_makes_what_its_formula_says(self, nodes, volume, bounds, tmp_path):
        got, box = measure(graph(*nodes), tmp_path)
        assert got == pytest.approx(volume, rel=0.01)
        assert box == pytest.approx(bounds, abs=0.11)

    @pytest.mark.parametrize("nodes", [
        [node("t", "tube", count=36, radius=3, sides=12, z=0, **by_angle(20, 36))],
        [node("t", "skin", around=12, rings=36, closed=True,
              x={"expr": "(20 + 3 * cos(i * 3.141592653589793 / 6)) * "
                         "cos(j * 3.141592653589793 / 18)"},
              y={"expr": "(20 + 3 * cos(i * 3.141592653589793 / 6)) * "
                         "sin(j * 3.141592653589793 / 18)"},
              z={"expr": "3 * sin(i * 3.141592653589793 / 6)"})],
    ], ids=["tube", "skin"])
    def test_a_ring_closes_on_itself(self, nodes, tmp_path):
        volume, box = measure(graph(*nodes), tmp_path)
        around = 36 * 2 * 20 * math.sin(math.pi / 36)
        assert volume == pytest.approx(around * polygon_area(3, 12), rel=0.01)
        assert box == pytest.approx([-23, -23, -3, 23, 23, 3], abs=0.11)

    def test_a_tube_keeps_its_section_round_a_knot(self, tmp_path):
        turn = "i * 2 * 3.141592653589793 / 72"
        doc = graph(node("t", "tube", count=72, radius=2, sides=8,
                         x={"expr": f"(20 + 8 * cos(3 * {turn})) * cos(2 * {turn})"},
                         y={"expr": f"(20 + 8 * cos(3 * {turn})) * sin(2 * {turn})"},
                         z={"expr": f"8 * sin(3 * {turn})"}))
        at = [((20 + 8 * math.cos(3 * t)) * math.cos(2 * t),
               (20 + 8 * math.cos(3 * t)) * math.sin(2 * t), 8 * math.sin(3 * t))
              for t in (k * math.pi / 36 for k in range(72))]
        length = sum(math.dist(at[k - 1], at[k]) for k in range(72))
        assert measure(doc, tmp_path)[0] == pytest.approx(length * polygon_area(2, 8), rel=0.02)

    def test_a_gear_has_its_circles_and_its_tooth_thickness(self, tmp_path):
        doc = graph(node("p", "profile_gear", teeth=20, module=2, flank_points=40),
                    node("e", "extrude", {"profile": "p"}, height=5))
        volume, box = measure(doc, tmp_path)
        assert box == pytest.approx([-22, -22, 0, 22, 22, 5], abs=0.11)
        assert 5 * math.pi * 17.5**2 < volume < 5 * math.pi * 22**2
        names = {"__builtins__": build_sandbox_builtins("t"), "math": math}
        exec(graph_engine._GEAR_HELPER, names)  # noqa: S102 - the engine's own helper
        outline = names["_g_gear"](20, 2, 20, 2, 2.5, 400)
        radii = [math.hypot(x, y) for x, y in outline]
        assert (min(radii), max(radii)) == pytest.approx((17.5, 22))
        # Half a pitch of tooth and half of gap, measured round the pitch circle.
        first = min(range(400), key=lambda k: abs(radii[k] - 20))
        angle = math.atan2(outline[first][1], outline[first][0])
        assert -2 * angle * 20 == pytest.approx(math.pi, rel=0.01)

    def test_a_smooth_curve_passes_through_its_points(self, tmp_path):
        wave = [{"to": [10, 0]}, {"through": [[7.5, 6], [2.5, 4]], "to": [0, 5]}, {"to": [0, 0]}]
        doc = graph(node("p", "profile_path", segments=wave),
                    node("e", "extrude", {"profile": "p"}, height=10),
                    node("c", "box", w=0.02, d=20, h=30),
                    node("m", "translate", {"shape": "c"}, x=2.5),
                    node("s", "intersect", {"a": "e", "b": "m"}))
        assert measure(doc, tmp_path)[1][4] == pytest.approx(4, abs=0.11)

    def test_a_piece_of_an_ellipse_turned_is_a_spheroid(self, tmp_path):
        half = [{"centre": [0, 0], "radii": [8, 5], "to": [-8, 0]}, {"to": [8, 0]}]
        doc = graph(node("p", "profile_path", segments=half),
                    node("r", "revolve", {"profile": "p"}, axis="x"),
                    # Its poles are drilled away: a mesh closes badly at a point.
                    node("d", "cylinder", r=1, h=20),
                    node("t", "rotate", {"shape": "d"}, axis="y", angle=90),
                    node("b", "cut", {"a": "r", "b": "t"}))
        volume, box = measure(doc, tmp_path)
        whole = 4 / 3 * math.pi * 8 * 5 * 5
        assert volume == pytest.approx(whole * (1 - (1 / 5) ** 2) ** 1.5, rel=0.01)
        reach = 8 * math.sqrt(1 - (1 / 5) ** 2)
        assert box == pytest.approx([-reach, -5, -5, reach, 5, 5], abs=0.11)

    def test_a_piece_of_an_ellipse_starts_and_ends_on_it(self, tmp_path):
        off = [{"centre": [0, 0], "radii": [8, 5], "to": [-7, 0]}, {"to": [8, 0]}]
        run, _ = render(graph(node("p", "profile_path", segments=off),
                              node("e", "extrude", {"profile": "p"}, height=1)), tmp_path)
        assert run.returncode != 0
        assert "off the ellipse" in run.stderr + run.stdout

    @pytest.mark.parametrize(("pick", "taken"), [
        ({"pick": "by_radius"}, 2 * BORE_EDGE),
        ({"pick": "by_radius", "rank": -1}, 2 * OUTER_EDGE),
        ({"pick": "by_radius", "rank": -1, "faces": ">Z"}, OUTER_EDGE),
        ({"pick": "inside", "point": [-1, -1, 0], "corner": [1, 1, {"expr": "9"}]},
         BORE_EDGE + OUTER_EDGE),
        ({}, 2 * (BORE_EDGE + OUTER_EDGE)),
    ], ids=["smallest", "largest", "largest on top", "inside", "all"])
    def test_only_the_edges_picked_are_finished(self, pick, taken, tmp_path):
        picked = node("f", "chamfer", {"shape": "r"}, distance=0.5, **pick)
        plain, _ = measure(graph(*RING), tmp_path)
        assert plain == pytest.approx(RING_VOLUME, rel=0.001)
        volume, _ = measure(graph(*RING, picked), tmp_path)
        assert plain - volume == pytest.approx(taken, rel=0.02)

    @pytest.mark.parametrize("x", [9, -9])
    def test_the_nearest_edge_is_the_only_one_finished(self, x, tmp_path):
        # A block's upright edges stand apart, so only one can be nearest.
        volume, _ = measure(graph(
            node("b", "box", w=20, d=20, h=20),
            node("f", "chamfer", {"shape": "b"}, distance=2, pick="nearest", point=[x, 9, 0]),
            node("c", "box", w=10, d=10, h=20),
            node("m", "translate", {"shape": "c"}, x=5 if x > 0 else -5, y=5),
            node("q", "intersect", {"a": "f", "b": "m"})), tmp_path)
        assert volume == pytest.approx(10 * 10 * 20 - 2 * 2 / 2 * 20, rel=1e-6)


@pytest.mark.skipif(not HAS_CADQUERY, reason="cadquery not installed")
class TestText:
    def solid(self, tmp_path, params=None, **settings):
        doc = graph(node("t", "text", **settings))
        return measure(doc, tmp_path, params)

    def test_it_is_as_deep_as_asked_either_way(self, tmp_path):
        up, box = self.solid(tmp_path, text="HI", size=20, depth=2)
        down, below = self.solid(tmp_path, text="HI", size=20, depth=-3)
        assert (box[2], box[5], below[2], below[5]) == (0, 2, -3, 0)
        assert down == pytest.approx(up * 1.5, rel=0.001)
        # Capitals of this font are 0.7 of its size, more or less.
        assert 12 < box[4] - box[1] < 16

    def test_centred_is_on_the_letters_themselves(self, tmp_path):
        box = self.solid(tmp_path, text="gy", size=20, centred=True)[1]
        assert (box[0] + box[3], box[1] + box[4]) == pytest.approx((0, 0), abs=0.11)

    def test_a_blank_text_reads_as_its_stand_in_or_is_refused(self, tmp_path):
        assert self.solid(tmp_path, text="  ", instead="AB") \
            == self.solid(tmp_path, text=" AB ", limit=5)
        assert render(graph(node("t", "text", text=" ")), tmp_path)[0].returncode != 0

    @pytest.mark.parametrize(("word", "width"), [(None, 5), (" SIX  6 ", 6), ("", 0.5)])
    def test_a_formula_can_count_its_letters(self, word, width, tmp_path):
        doc = graph(node("b", "box", w={"expr": "max(word, 0.5)"}, d=1, h=1),
                    parameters={"word": {"default": "LABEL", "measure": "length"}})
        params = None if word is None else {"word": word}
        assert measure(doc, tmp_path, params)[0] == pytest.approx(width)

    def test_a_long_text_is_cut_to_its_limit(self, tmp_path):
        assert self.solid(tmp_path, text="HELLO", limit=2) == self.solid(tmp_path, text="HE")
