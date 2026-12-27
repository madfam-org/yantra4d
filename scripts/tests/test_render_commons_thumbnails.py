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
