"""Parity coverage requires two evaluated meshes and the same part selector."""
import importlib.util
import logging
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
import trimesh


@pytest.fixture
def checker(tmp_path, monkeypatch):
    script = Path(__file__).resolve().parents[1] / "scripts" / "geometric_regression.py"
    spec = importlib.util.spec_from_file_location("parity_coverage", script)
    module = importlib.util.module_from_spec(spec)
    monkeypatch.setattr(sys, "path", list(sys.path))
    spec.loader.exec_module(module)
    project = tmp_path / "sample"
    project.mkdir()
    for file in ("part.scad", "part.py"):
        (project / file).touch()
    manifest = SimpleNamespace(
        modes=[{"id": "main", "parts": ["body"], "scad_file": "part.scad", "cq_file": "part.py"}],
        parameters=[], get_mode_map=lambda: {"body": 7}, get_cq_file=lambda: "part.py",
    )
    monkeypatch.setattr(module.Config, "PROJECTS_DIR", tmp_path)
    monkeypatch.setattr(module, "get_manifest", lambda _: manifest)
    monkeypatch.setattr(sys, "argv", ["check", "--project", "sample"])
    for engine in ("scad", "cq"):
        monkeypatch.setattr(module, f"run_{engine}_render", Mock(return_value=(True, "")))
    monkeypatch.setattr(module, "build_openscad_command", Mock())
    monkeypatch.setattr(module, "build_cadquery_command", Mock())
    monkeypatch.setattr(trimesh, "load", Mock(return_value=trimesh.creation.box()))
    return module


def test_matches_worker_selectors(checker):
    assert checker.geometric_regression("sample")
    assert checker.build_openscad_command.call_args.args[3] == 7
    assert checker.build_cadquery_command.call_args.args[2]["target_part"] == "body"


@pytest.mark.parametrize("engine", ["scad", "cq"])
@pytest.mark.parametrize("enforced", [False, True])
def test_failed_engine_is_never_a_comparison(checker, engine, enforced, caplog):
    caplog.set_level(logging.INFO)
    if enforced:
        checker.VERIFIED_PARITY_PROJECTS.add("sample")
    getattr(checker, f"run_{engine}_render").return_value = (False, "no model")
    with pytest.raises(SystemExit) as outcome:
        checker.main()
    assert outcome.value.code == int(enforced)
    assert "compared              : 0" in caplog.text
    assert "incomplete            : 1" in caplog.text


@pytest.fixture
def pair(checker, monkeypatch):
    manifest = checker.get_manifest("sample")
    manifest.modes[0]["parts"] = ["body", "tray"]
    manifest.get_mode_map = lambda: {"body": 7, "tray": 0}
    monkeypatch.setattr(checker, "get_manifest", lambda _: manifest)
    return checker


def test_project_checks_every_part_with_its_own_selector(pair):
    assert pair.geometric_regression("sample")
    assert [c.args[3] for c in pair.build_openscad_command.call_args_list] == [7, 0]
    assert [c.args[2]["target_part"] for c in pair.build_cadquery_command.call_args_list] == ["body", "tray"]
    assert pair.COMPARED == ["sample/body", "sample/tray"]


@pytest.mark.parametrize("missing", [0, 1])
def test_missing_sibling_cannot_be_hidden_by_completed_part(pair, missing, caplog):
    caplog.set_level(logging.INFO)
    results = [(True, ""), (True, "")]
    results[missing] = (False, "no geometry")
    pair.run_cq_render.side_effect = results
    with pytest.raises(SystemExit) as outcome:
        pair.main()
    assert outcome.value.code == 0  # advisory projects remain advisory
    assert "compared              : 1" in caplog.text
    assert "incomplete            : 1" in caplog.text
    assert pair.INCOMPLETE == [["sample/body", "sample/tray"][missing]]


@pytest.mark.parametrize("enforced", [True, False])
def test_swapped_targets_are_two_divergences(pair, caplog, enforced):
    caplog.set_level(logging.INFO)
    if enforced:
        pair.VERIFIED_PARITY_PROJECTS.add("sample")
    box = trimesh.creation.box
    pair.trimesh.load.side_effect = [box(), box([1, 1, 2]), box([1, 1, 2]), box()]
    with pytest.raises(SystemExit) as outcome:
        pair.main()
    assert outcome.value.code == int(enforced)
    assert pair.COMPARED == ["sample/body", "sample/tray"]
    assert pair.DIVERGED == ["sample/body", "sample/tray"]
    assert not pair.INCOMPLETE


def test_catalog_keeps_bounded_sampling(pair, monkeypatch, caplog):
    caplog.set_level(logging.INFO)
    (pair.Config.PROJECTS_DIR / "sample" / "project.json").touch()
    monkeypatch.setattr(sys, "argv", ["check"])
    with pytest.raises(SystemExit) as outcome:
        pair.main()
    assert outcome.value.code == 0
    assert pair.run_cq_render.call_count == 1
    assert "unsampled parts       : 1" in caplog.text


def test_empty_output_is_incomplete_even_if_process_succeeded(pair):
    pair.trimesh.load.side_effect = [trimesh.creation.box(), trimesh.Trimesh(),
                                       trimesh.creation.box(), trimesh.creation.box()]
    assert pair.geometric_regression("sample")
    assert pair.INCOMPLETE == ["sample/body"]
    assert pair.COMPARED == ["sample/tray"]


def test_unexpected_reader_error_fails_run_and_preserves_other_evidence(pair):
    pair.trimesh.load.side_effect = [ValueError("invalid file"), trimesh.creation.box(), trimesh.creation.box()]
    with pytest.raises(SystemExit) as outcome:
        pair.main()
    assert outcome.value.code == 1
    assert pair.INCOMPLETE == ["sample/body"]
    assert pair.COMPARED == ["sample/tray"]
