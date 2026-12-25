"""The materials folder has to be found in a checkout and in the API image.

The API lives at ``apps/api`` in a checkout and at ``/app/backend`` in the
image, one level less deep. Until 2026-12-24 the service counted parent
directories, which is the repository root in the first and ``/`` in the second,
and the image did not contain the folder at all: production answered
``GET /api/materials`` with 200 and ``[]``. The service's own tests replace the
directory and could not see it; these read the places that decide it.
"""
import json
import logging
import os
import re
import subprocess
import sys
from pathlib import Path, PurePosixPath

import pytest
import yaml

import services.core.material_service as mat_mod
from config import AppConfig, Config

API_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = API_DIR.parents[1]
DOCKERFILE = API_DIR / "Dockerfile"
MATERIALS = REPO_ROOT / "materials"
SLUGS = sorted(p.parent.name for p in MATERIALS.glob("*/material.json"))
LIST_SLUGS = """
import json
from services.core.material_service import discover_materials
print(json.dumps(sorted(m["material"]["slug"] for m in discover_materials())))
"""


@pytest.fixture(autouse=True)
def _reset_cache(monkeypatch):
    monkeypatch.setattr(mat_mod, "_materials_cache", None)


def test_the_repository_ships_materials():
    assert "polymaker-polylite-pla" in SLUGS


def test_config_default_is_the_repository_folder(monkeypatch):
    monkeypatch.delenv("MATERIALS_DIR", raising=False)
    assert AppConfig().MATERIALS_DIR.resolve() == MATERIALS


def test_config_honours_the_env_override(monkeypatch, tmp_path):
    monkeypatch.setenv("MATERIALS_DIR", str(tmp_path))
    assert AppConfig().MATERIALS_DIR == tmp_path


def _lay_out_image(root: Path) -> dict[str, str]:
    """Reproduce the image's /app under ``root`` from the Dockerfile; return its ENV.

    Every directory the Dockerfile COPYs is linked where COPY puts it, and
    nothing else is, so a folder the image lacks is missing here too.
    """
    workdir = PurePosixPath("/")
    env = {}
    for line in DOCKERFILE.read_text().splitlines():
        parts = line.split()
        if parts[:1] == ["WORKDIR"]:
            workdir = workdir / parts[1]
        elif parts[:1] == ["COPY"] and len(parts) == 3 and (REPO_ROOT / parts[1]).is_dir():
            target = root / (workdir / parts[2]).relative_to("/")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.symlink_to(REPO_ROOT / parts[1], target_is_directory=True)
        elif parts[:1] == ["ENV"] and "$" not in line:
            name, _, value = parts[1].partition("=")
            env[name] = value.replace("/app/", f"{root}/app/")
    return env


def test_the_image_layout_serves_every_material(tmp_path):
    env = _lay_out_image(tmp_path)
    backend = tmp_path / "app" / "backend"
    assert (backend / "config.py").is_file(), "the Dockerfile no longer copies apps/api to /app/backend"

    # PYTHONPATH rather than cwd: the interpreter resolves the links of its
    # working directory, which would put the code back in the checkout.
    proc = subprocess.run(
        [sys.executable, "-c", LIST_SLUGS],
        cwd=tmp_path, capture_output=True, text=True, timeout=60, check=False,
        env={"PATH": os.environ.get("PATH", ""), "PYTHONDONTWRITEBYTECODE": "1",
             **env, "PYTHONPATH": str(backend), "DATABASE_URL": "sqlite://"},
    )
    assert proc.returncode == 0, proc.stderr
    assert json.loads(proc.stdout) == SLUGS, proc.stderr


def _backend_filter() -> list[str]:
    """The paths whose change makes the deploy rebuild this image."""
    workflow = yaml.safe_load((REPO_ROOT / ".github" / "workflows" / "deploy.yml").read_text())
    steps = workflow["jobs"]["detect-changes"]["steps"]
    filters = next(s["with"]["filters"] for s in steps if s.get("id") == "filter")
    return yaml.safe_load(filters)["backend"]


def test_a_material_change_rebuilds_the_image():
    assert "materials/**" in _backend_filter()


def test_a_change_to_anything_the_image_copies_rebuilds_it():
    """`packages/commons-sandbox` was copied and installed, but not watched."""
    copied = [parts[1].rstrip("/") for parts in map(str.split, DOCKERFILE.read_text().splitlines())
              if parts[:1] == ["COPY"] and len(parts) == 3]
    assert "packages/commons-sandbox" in copied, "the Dockerfile is no longer read as expected"

    watched = _backend_filter()
    folders = tuple(w.removesuffix("**") for w in watched if w.endswith("/**"))
    missed = [c for c in copied if c not in watched and not f"{c}/".startswith(folders)]
    assert missed == []


def test_dev_compose_mounts_the_folder_where_its_env_points():
    compose = yaml.safe_load((REPO_ROOT / "docker-compose.dev.yml").read_text())
    backend = compose["services"]["backend"]
    mounts = dict(v.split(":")[:2] for v in backend["volumes"])
    assert mounts["./materials"] == backend["environment"]["MATERIALS_DIR"]


class TestStartupCheck:
    """An empty list is a packaging fault, so startup says so."""

    def test_ok_when_materials_are_found(self):
        from app import _check_capabilities
        assert _check_capabilities()["materials"] == {
            "status": "ok", "path": str(Config.MATERIALS_DIR), "count": len(SLUGS)}

    def test_a_missing_folder_is_logged_at_startup(self, monkeypatch, tmp_path, caplog):
        import app
        monkeypatch.setattr(Config, "MATERIALS_DIR", tmp_path / "nope")
        with caplog.at_level(logging.WARNING, logger="app"):
            flask_app = app.create_app()
        assert flask_app.config["STARTUP_CAPABILITIES"]["materials"]["status"] == "missing"
        assert re.search(r"Startup capability warning in materials: .*nope", caplog.text)

    def test_an_unreadable_folder_does_not_stop_startup(self, monkeypatch):
        import app

        def denied():
            raise PermissionError("denied")

        monkeypatch.setattr(app, "discover_materials", denied)
        assert app._check_capabilities()["materials"]["status"] == "missing"
