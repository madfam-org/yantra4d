"""Keep preview defaults on the same parameter contract as live renders."""
import json

import pytest

from scripts.dev import render_commons_thumbnails as previews


def choices(name, default, *values):
    return {"id": name, "default": default, "type": "select",
            "options": [{"value": item} for item in values]}


def test_numeric_options_reach_openscad_as_numbers():
    # The motor mount's square plate tests mounting_style == 0. Quoting it
    # instead selects the width and bolt pattern of the wide plate.
    manifest = {"parameters": [choices("mounting_style", "0", 0, 1, 2),
                               choices("nema_size", 17, 17, 23, 34)]}
    params = previews.default_params(manifest, "mount")
    assert params == {"mounting_style": 0, "nema_size": 17}
    assert previews.openscad_d_args(params) == ["-D", "mounting_style=0", "-D", "nema_size=17"]


def test_literal_string_choices_keep_their_type_and_quoting():
    text = 'Left "A"'
    manifest = {"parameters": [choices("font", "1", 1, "1"),
                               choices("label", text, text, "Right")]}
    params = previews.default_params(manifest, "view")
    assert params == {"font": "1", "label": text}
    assert previews.openscad_d_args(params) == ["-D", 'font="1"', "-D",
                                               "label=" + json.dumps(text)]


def test_bounds_and_mode_filtering_preserve_integer_kernel_arguments():
    manifest = {"parameters": [
        {"id": "diameter", "type": "slider", "min": 26, "default": 18},
        {"id": "offset", "type": "slider", "default": 1.5},
        {"id": "teeth", "type": "slider", "default": "13.0"},
        {"id": "solid", "type": "checkbox", "default": True},
        {"id": "other", "modes": ["side"], "default": 7},
        {"id": "missing", "type": "slider"},
        choices("mode", "floor", "floor", "wall"),
    ]}
    params = previews.default_params(manifest, "front")
    assert params == {"diameter": 26, "offset": 1.5, "teeth": 13, "solid": 1}
    assert isinstance(params["teeth"], int)


@pytest.mark.parametrize("definition", [
    choices("style", "unknown", "known"),
    choices("style", "1", 1, 1),
    {"id": "radius", "default": "nan"},
])
def test_rejected_defaults_fail_the_design_without_running_a_kernel(monkeypatch, tmp_path, definition):
    manifest = {
        "project": {"thumbnail": "/projects/example.webp"},
        "modes": [{"id": "front", "parts": ["body"], "scad_file": "item.scad"}],
        "parts": [{"id": "body"}],
        "parameters": [definition],
    }
    monkeypatch.setattr(previews, "load_manifest", lambda _: manifest)
    monkeypatch.setattr(previews, "run_openscad_stl", lambda *_: pytest.fail("unexpected render"))
    row = previews.render_slug("example", tmp_path, tmp_path / "work", "openscad", False)
    assert row["status"] == "failed"
    assert "default" in row["error"] and definition["id"] in row["error"]
    assert not (tmp_path / "example.webp").exists()


@pytest.mark.parametrize("suffix", ["stl", "png"])
@pytest.mark.parametrize("diagnostic", [
    "WARNING: Can't find include file 'BOSL2/std.scad'.",
    "WARNING: Can't open library 'parts.scad'.",
    "WARNING: Can't open import file 'plate.stl', import() at line 1",
    "WARNING: The file 'elevation.dat' couldn't be opened.",
    'WARNING: Ignoring unknown variable "diameter" in file mount.scad, line 6',
    "WARNING: Unable to convert translate([undef, 0, 0]) parameter to a vec3 or vec2 of numbers",
    "WARNING: Ignoring unknown module 'cuboid' in file mount.scad, line 54",
    "WARNING: Ignoring unknown function 'part_size' in file base.scad, line 21",
    "ERROR: Unable to convert the selected object",
])
def test_incomplete_scad_is_a_failure_even_with_a_file_and_zero_exit(
        monkeypatch, tmp_path, suffix, diagnostic):
    source = tmp_path / "plate.scad"
    target = source.with_suffix("." + suffix)

    def run(cmd, **_):
        target.write_bytes(b"partial")
        return previews.subprocess.CompletedProcess(
            cmd, 0, "", diagnostic + "\n" + "Rendering statistics\n" * 10)

    monkeypatch.setattr(previews.subprocess, "run", run)
    args = ("openscad", source, target, {}, 1)
    if suffix == "stl":
        ok, reason = previews.run_openscad_stl(*args)
    else:
        ok, reason = previews.run_openscad_png(*args, [1, 2, 3])
    assert not ok
    assert diagnostic in reason


@pytest.mark.parametrize("suffix", ["stl", "png"])
def test_open_scad_ignores_an_echo_and_unrelated_advisory(monkeypatch, tmp_path, suffix):
    source = tmp_path / "plate.scad"
    target = source.with_suffix("." + suffix)
    output = ('ECHO: "WARNING: Ignoring unknown module"\nWARNING: Viewport adjusted\n'
              "WARNING: The file 'plate.scad' is newer.\n")

    def run(cmd, **_):
        target.write_bytes(b"complete")
        return previews.subprocess.CompletedProcess(cmd, 0, "", output)

    monkeypatch.setattr(previews.subprocess, "run", run)
    args = ("openscad", source, target, {}, 1)
    result = (previews.run_openscad_stl(*args) if suffix == "stl"
              else previews.run_openscad_png(*args, [1, 2, 3]))
    assert result == (True, "")


def test_missing_library_cannot_stage_a_partial_assembly_or_replace_a_good_image(monkeypatch, tmp_path):
    manifest = {
        "project": {"thumbnail": "/projects/example.webp", "engine": "openscad"},
        "parts": [{"id": "plate", "render_mode": 1}, {"id": "foot", "render_mode": 2}],
        "modes": [{"id": "mode", "scad_file": "plate.scad", "parts": ["plate", "foot"]}],
    }
    monkeypatch.setattr(previews, "load_manifest", lambda _: manifest)
    monkeypatch.setattr(previews, "load_mesh", lambda _: object())
    target = tmp_path / "example.webp"
    target.write_bytes(b"previous good image")

    def run(cmd, **_):
        out = previews.Path(cmd[cmd.index("-o") + 1])
        out.write_bytes(b"mesh")
        message = "WARNING: Can't find include file 'shape.scad'." if "render_mode=2" in cmd else ""
        return previews.subprocess.CompletedProcess(cmd, 0, "", message)

    monkeypatch.setattr(previews.subprocess, "run", run)
    monkeypatch.setattr(previews, "rasterize", lambda *_: target.write_bytes(b"should not publish"))
    entry = previews.render_slug("example", tmp_path, tmp_path / "work", "openscad", False)
    assert entry["status"] == "failed"
    assert "shape.scad" in entry["error"]
    assert target.read_bytes() == b"previous good image"


@pytest.mark.parametrize("engine", ["openscad", "cadquery"])
@pytest.mark.parametrize("alternate", ["fresh", "missing", "malformed", "diagnostic"])
def test_fallback_uses_a_new_loadable_mesh_or_preserves_the_good_image(
        monkeypatch, tmp_path, engine, alternate):
    manifest = {
        "project": {"thumbnail": "/projects/example.webp", "engine": engine},
        "parts": [{"id": "plate", "render_mode": 1}, {"id": "foot", "render_mode": 2}],
        "modes": [{"id": "mode", "engine": engine, "scad_file": "plate.scad",
                   "cq_file": "plate.py", "parts": ["plate", "foot"]}],
    }
    sources = tmp_path / "projects" / "example"
    sources.mkdir(parents=True)
    (sources / "plate.scad").touch()
    (sources / "plate.py").touch()
    monkeypatch.setattr(previews, "PROJECTS_DIR", sources.parent)
    monkeypatch.setattr(previews, "load_manifest", lambda _: manifest)
    target = tmp_path / "example.webp"
    target.write_bytes(b"previous")
    scratch = tmp_path / "work" / "example"
    scratch.mkdir(parents=True)
    previous = scratch / "foot.stl"
    previous.write_bytes(b"old")
    diagnostic = "WARNING: Can't find include file 'stand.scad'."
    calls, seen = [], []

    def run(cmd, **_):
        scad = "-o" in cmd
        out = previews.Path(cmd[cmd.index("-o") + 1] if scad else cmd[3])
        calls.append(out)
        # The first part succeeds. The next leaves unusable bytes behind.
        code, message = 0, ""
        if len(calls) == 1:
            out.write_bytes(b"plate")
        elif len(calls) == 2:
            out.write_bytes(b"incomplete")
            code, message = (0, diagnostic) if scad else (1, "cadquery rejected")
        elif alternate == "diagnostic":
            out.write_bytes(b"also incomplete")
            code, message = (0, diagnostic) if scad else (1, "cadquery rejected")
        elif alternate != "missing":
            out.write_bytes(alternate.encode())
        return previews.subprocess.CompletedProcess(cmd, code, "", message)

    def load(path):
        data = path.read_bytes()
        seen.append(data)
        if data == b"malformed":
            raise ValueError("invalid mesh")
        return data

    monkeypatch.setattr(previews.subprocess, "run", run)
    monkeypatch.setattr(previews, "load_mesh", load)
    monkeypatch.setattr(previews, "rasterize",
                        lambda meshes, *_: target.write_bytes(b"+".join(m[0] for m in meshes)))
    entry = previews.render_slug("example", tmp_path, scratch.parent, "openscad", True)
    if alternate == "fresh":
        assert entry["status"] == "rendered"
        assert entry["method"] == ("mesh+cq-fallback" if engine == "openscad" else "mesh+scad-fallback")
        assert entry["parts"] == ["plate", "foot"]
        assert target.read_bytes() == b"plate+fresh"
    else:
        assert entry["status"] == "failed"
        if engine == "openscad" or alternate == "diagnostic":
            assert diagnostic in entry["error"]
        if alternate == "malformed":
            assert "invalid mesh" in entry["error"]
        assert target.read_bytes() == b"previous"
    assert b"incomplete" not in seen and b"old" not in seen
    assert len(set(calls)) == len(calls) == 3
    assert previous.read_bytes() == b"old"


def test_cadquery_fallback_loads_each_target_even_for_a_shared_preview_mode(monkeypatch, tmp_path):
    manifest = {
        "project": {"thumbnail": "/projects/example.webp", "engine": "openscad"},
        "parts": [{"id": "plate"}, {"id": "foot"}],
        "modes": [{"id": "mode", "scad_file": "plate.scad", "cq_file": "plate.py",
                   "parts": ["plate", "foot"]}],
    }
    calls = []
    monkeypatch.setattr(previews, "load_manifest", lambda _: manifest)
    monkeypatch.setattr(previews, "run_openscad_stl", lambda *_: (False, "missing library"))
    monkeypatch.setattr(previews, "load_mesh", lambda p: p.read_text())

    def render_part(src, target, params, name):
        calls.append(name)
        target.write_text(name)
        return True, ""

    result = []
    monkeypatch.setattr(previews, "run_cadquery_part", render_part)
    monkeypatch.setattr(previews, "rasterize",
                        lambda meshes, *_: result.extend(m[0] for m in meshes))
    entry = previews.render_slug("example", tmp_path, tmp_path / "work", "openscad", False)
    assert result == calls == entry["parts"] == ["plate", "foot"]
    assert entry["method"] == "mesh+cq-fallback"
    assert entry["status"] == "rendered"
    assert not list((tmp_path / "work").iterdir())


@pytest.mark.parametrize("old_image", [False, True])
def test_command_records_a_failed_single_part_and_keeps_staging_intact(
        monkeypatch, tmp_path, old_image):
    manifest = {
        "project": {"thumbnail": "/projects/example.webp", "engine": "openscad"},
        "parts": [{"id": "plate", "render_mode": 1}],
        "modes": [{"id": "mode", "scad_file": "plate.scad", "parts": ["plate"]}],
    }
    monkeypatch.setattr(previews, "load_manifest", lambda _: manifest)
    monkeypatch.setattr(previews, "find_openscad", lambda _: "openscad")
    target = tmp_path / "example.webp"
    if old_image:
        target.write_bytes(b"old")
    outputs = []

    def run(cmd, **_):
        out = previews.Path(cmd[cmd.index("-o") + 1])
        outputs.append(out.suffix)
        out.write_bytes(b"partial")
        message = "WARNING: Can't open import file 'stand.stl', import() at line 1"
        return previews.subprocess.CompletedProcess(cmd, 0, "", message)

    monkeypatch.setattr(previews.subprocess, "run", run)
    args = previews.argparse.Namespace(out=tmp_path, log=None, slugs="example",
                                       openscad=None, force=True, keep_work=False, jobs=1)
    assert previews.cmd_render(args) == 1
    entry = json.loads((tmp_path / "render-log.jsonl").read_text())
    assert entry["status"] == "failed"
    assert "stand.stl" in entry["error"]
    assert outputs == [".stl"]
    assert target.exists() == old_image
    if old_image:
        assert target.read_bytes() == b"old"


@pytest.mark.parametrize("declaration", [None, "rail.py", "retired.scad", "other.scad"])
def test_reverse_fallback_requires_the_declared_scad_source(monkeypatch, tmp_path, declaration):
    # A neighboring rail.scad can model a completely different rail.
    mode = {"id": "rail", "engine": "cadquery", "cq_file": "rail.py", "parts": ["rail"]}
    if declaration:
        mode["scad_file"] = declaration
    manifest = {"project": {"thumbnail": "/projects/example.webp"},
                "modes": [mode], "parts": [{"id": "rail", "render_mode": 1}]}
    sources = tmp_path / "projects" / "example"
    sources.mkdir(parents=True)
    for name in ("rail.py", "rail.scad", "other.scad"):
        (sources / name).touch()
    monkeypatch.setattr(previews, "PROJECTS_DIR", sources.parent)
    monkeypatch.setattr(previews, "load_manifest", lambda _: manifest)
    monkeypatch.setattr(previews, "run_cadquery_part", lambda *_: (False, "CQ failure"))
    calls = []

    def render(_, path, stl, *args):
        calls.append(path.name)
        stl.write_bytes(path.name.encode())
        return True, ""

    target = tmp_path / "example.webp"
    target.write_bytes(b"previous")
    monkeypatch.setattr(previews, "run_openscad_stl", render)
    monkeypatch.setattr(previews, "load_mesh", lambda path: path.read_bytes())
    monkeypatch.setattr(previews, "rasterize", lambda meshes, *_: target.write_bytes(meshes[0][0]))
    entry = previews.render_slug("example", tmp_path, tmp_path / "work", "openscad", False)
    if declaration == "other.scad":
        assert calls == [declaration]
        assert entry["status"] == "rendered" and entry["method"] == "mesh+scad-fallback"
        assert target.read_bytes() == b"other.scad"
    else:
        assert calls == []
        assert entry["status"] == "failed" and "CQ failure" in entry["error"]
        assert target.read_bytes() == b"previous"


@pytest.mark.parametrize(("project", "mode", "expected"), [
    ({}, {"scad_file": "part.graph.json"}, "graph"),
    ({"engine": "graph"}, {"scad_file": "part.scad"}, "graph"),
    ({"engine": "graph"}, {"scad_file": "part.py"}, "cadquery"),
    ({"engine": "implicit"}, {"engine": "graph", "scad_file": "part.graph.json"}, "implicit"),
    ({}, {"scad_file": "part.scad", "graph_file": "part.graph.json"}, "openscad"),
    ({}, {"scad_file": "part.py", "graph_file": "part.graph.json"}, "cadquery"),
])
def test_primary_engine_preserves_script_twins_and_implicit_priority(project, mode, expected):
    assert previews.mode_engine({"project": project}, mode) == expected


@pytest.mark.parametrize("mode", [
    {"scad_file": "plate.graph.json"},
    {"engine": "graph", "scad_file": "plate.graph.json"},
    {"engine": "graph", "scad_file": "plate.scad"},
    {"engine": "openscad", "scad_file": "plate.graph.json", "cq_file": "plate.py"},
    {"engine": "cadquery", "scad_file": "plate.graph.json"},
])
def test_graph_primary_never_reaches_a_script_renderer(monkeypatch, tmp_path, mode):
    manifest = {"project": {"thumbnail": "/projects/example.webp"},
                "modes": [{"id": "base", "parts": ["plate"], **mode}]}
    monkeypatch.setattr(previews, "load_manifest", lambda _: manifest)
    monkeypatch.setattr(previews, "find_openscad", lambda _: "openscad")
    monkeypatch.setattr(previews.subprocess, "run", lambda *_a, **_kw: pytest.fail("kernel called"))
    args = previews.argparse.Namespace(out=tmp_path, log=None, slugs="example",
                                       openscad=None, force=True, keep_work=False, jobs=1)
    target = tmp_path / "example.webp"
    target.write_bytes(b"previous")
    assert previews.cmd_render(args) == 1
    entry = json.loads((tmp_path / "render-log.jsonl").read_text())
    assert entry["status"] == "failed" and "graph" in entry["error"]
    assert target.read_bytes() == b"previous"
    args.force = False
    assert previews.cmd_render(args) == 0
    assert len((tmp_path / "render-log.jsonl").read_text().splitlines()) == 1


def test_depth_projection_resolves_intersecting_plates_in_both_orders(tmp_path):
    """Mean triangle depth cannot show two different foreground colours."""
    from types import SimpleNamespace

    np = pytest.importorskip("numpy")
    image = pytest.importorskip("PIL.Image")

    def plate(slope, colour):
        # Two coincident silhouettes. Their nearer surface switches at x=0.
        vertices = np.array([[-1, -1, -slope], [1, -1, slope], [0, 1, 0]])
        return SimpleNamespace(
            vertices=vertices,
            faces=np.array([[0, 1, 2]]),
            face_normals=np.array([[-slope, 0, 1]]) / np.sqrt(2),
        ), colour

    meshes = [plate(1, (1, 0, 0)), plate(-1, (0, 0, 1))]
    for i, order in enumerate([meshes, meshes[::-1]]):
        target = tmp_path / f"overlap-{i}.png"
        previews.rasterize_depth(order, [0, 0, 1], target, ".png")
        with image.open(target) as img:
            assert img.size == (800, 600)
            assert img.getpixel((300, 420))[2] > 160
            assert img.getpixel((500, 420))[0] > 160
            assert img.getpixel((300, 57)) == (244, 244, 242)


def test_edge_on_projection_cannot_overwrite_a_staged_image(tmp_path):
    from types import SimpleNamespace

    np = pytest.importorskip("numpy")
    pytest.importorskip("PIL.Image")
    plate = SimpleNamespace(vertices=np.array([[-1, -1, 0], [1, -1, 0], [0, 1, 0]]))
    target = tmp_path / "plate.webp"
    target.write_bytes(b"old")
    with pytest.raises(ValueError, match="degenerate projected mesh"):
        previews.rasterize_depth([(plate, (1, 0, 0))], [1, 0, 0], target, ".webp")
    assert target.read_bytes() == b"old"
