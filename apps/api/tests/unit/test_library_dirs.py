"""The shared libraries and typefaces have to be found in the API image too.

``config.py`` defaults both folders to the repository root. In the image the API
is ``/app/backend``, one level less deep than ``apps/api``, so the defaults were
``/libs`` and ``/libs/yantra4d/fonts``: folders that do not exist there. Native
renders never noticed, because the image sets ``OPENSCADPATH`` itself. Browser
bundles did: until 2026-12-24 production sent 18 of the 28 OpenSCAD projects
without their libraries, and every ``text()`` without a typeface.

The bundle's own tests replace both folders and could not see it; these read the
places that decide them.
"""
import json
import os
import subprocess
import sys
from pathlib import Path, PurePosixPath

import yaml

API_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = API_DIR.parents[1]
DOCKERFILE = API_DIR / "Dockerfile"
SLUG = "cartridge"
# An in-repo library: the third-party ones are submodules and may be absent.
LIBRARY = "yantra4d/cdg_interfaces.scad"
BUILD_BUNDLE = f"""
import json
from manifest import get_manifest
from services.engine.wasm_bundle import build_bundle
bundle = build_bundle(get_manifest("{SLUG}"), "{SLUG}")
print(json.dumps([sorted(bundle.files), sorted(bundle.fonts), bundle.unresolved, bundle.unsupported]))
"""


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


def test_the_image_layout_builds_a_complete_bundle(tmp_path):
    env = _lay_out_image(tmp_path)
    backend = tmp_path / "app" / "backend"
    assert (backend / "config.py").is_file(), "the Dockerfile no longer copies apps/api to /app/backend"
    project = Path(env["USER_PROJECTS_DIR"]) / SLUG
    project.mkdir(parents=True)
    (project / "main.scad").write_text(f'include <../../libs/{LIBRARY}>\ntext("hello");\n')
    (project / "project.json").write_text(json.dumps({
        "project": {"name": SLUG, "slug": SLUG, "version": "1.0.0", "engine": "openscad"},
        "modes": [{"id": "main", "scad_file": "main.scad", "label": {"en": "Main"}, "parts": ["main"]}],
        "parts": [{"id": "main", "render_mode": 0, "label": {"en": "Main"}}],
        "parameters": [],
    }))

    # PYTHONPATH rather than cwd: the interpreter resolves the links of its
    # working directory, which would put the code back in the checkout.
    proc = subprocess.run(
        [sys.executable, "-c", BUILD_BUNDLE],
        cwd=tmp_path, capture_output=True, text=True, timeout=60, check=False,
        env={"PATH": os.environ.get("PATH", ""), "PYTHONDONTWRITEBYTECODE": "1",
             **env, "PYTHONPATH": str(backend), "DATABASE_URL": "sqlite://"},
    )
    assert proc.returncode == 0, proc.stderr
    files, fonts, unresolved, unsupported = json.loads(proc.stdout)
    # The library itself includes a submodule, so only the project's own include
    # can be asserted in a checkout without submodules.
    assert f"libs/{LIBRARY}" in files, unresolved
    assert not [u for u in unresolved if u.startswith("projects/")]
    assert "fonts" not in unsupported
    # Liberation Sans is what a native render uses, both by name and by default.
    assert fonts == [
        "fonts.conf",
        "fonts/AllertaStencil-Regular.ttf",
        "fonts/system/LiberationSans-Bold.ttf",
        "fonts/system/LiberationSans-Regular.ttf",
    ]


def test_dev_compose_points_inside_the_mounted_libraries():
    compose = yaml.safe_load((REPO_ROOT / "docker-compose.dev.yml").read_text())
    backend = compose["services"]["backend"]
    mount = dict(v.split(":")[:2] for v in backend["volumes"])["./libs"]
    assert backend["environment"]["LIBS_DIR"] == mount
    fonts = PurePosixPath(backend["environment"]["FONTS_DIR"]).relative_to(mount)
    assert (REPO_ROOT / "libs" / fonts).is_dir()
