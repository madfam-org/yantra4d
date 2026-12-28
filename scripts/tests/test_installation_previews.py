"""The installation preview update is an offline proposal for two files."""

import hashlib
import json
import shutil
import struct
import subprocess
import sys
from collections import Counter
from pathlib import Path

import pytest

from scripts.dev.installation_previews import check_landing, check_mesh, check_notice

REPO = Path(__file__).resolve().parents[2]
SCRIPT = REPO / "scripts/dev/installation_previews.py"
ASSETS = Path("apps/studio/src/assets/installation-previews")
MODELS = Path("apps/landing/public/models/manifest.json")
CI = Path(".github/workflows/ci.yml")
STUDIES = {
    "plate": ("outlet-plate", "single_gang", "rocker_outline"),
    "pair": ("shelf-bracket", "bracket_pair", "undrilled_pair"),
}
# Independent of the asset manifest, including the controls that have no
# visible effect. A changed preset requires review before a pin-only update.
STUDY_CONTROLS = {
    "plate": {
        "device": "rocker",
        "thickness": 5.08,
        "oversize": 9.398,
        "extra_width": 2.032,
        "corner_r": 5,
        "countersink": True,
        "eu_dia": 55,
    },
    "pair": {
        "arm_h": 247.65,
        "arm_v": 196.85,
        "width": 28.575,
        "thickness": 3.175,
        "brace": False,
        "screw_d": 4.5,
        "holes_per_arm": 0,
        "gap": 381.425,
    },
}


def test_released_illustrations_are_available_at_the_landing_revision():
    # The browser falls back to the generic design if the public index moves.
    # Compare the two committed inputs even in a checkout without submodules.
    models = json.loads((REPO / MODELS).read_bytes())
    previews = json.loads((REPO / ASSETS / "manifest.json").read_bytes())
    check_landing(models, previews)
    check_notice((REPO / ASSETS / "NOTICE.md").read_text(), previews["commonsPin"])
    assert set(previews["samples"]) == {"sheet", "panel", "roller", "plate", "pair"}
    for key, row in previews["samples"].items():
        check_mesh((REPO / ASSETS / f"{key}.glb").read_bytes(), row)


@pytest.mark.parametrize("key", STUDIES)
def test_native_study_has_the_reviewed_size_and_openings(key):
    # Inspect uncompressed FLOAT positions and UINT triangle indices. No CAD install in CI.
    row = json.loads((REPO / ASSETS / "manifest.json").read_bytes())["samples"][key]
    assert (row["slug"], row["mode"], row["preset"]) == STUDIES[key]
    assert json.dumps(row["params"], sort_keys=True) == json.dumps(STUDY_CONTROLS[key], sort_keys=True)
    data = (REPO / ASSETS / row["file"]).read_bytes()
    end = 20 + struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:end])
    assert data[end + 4 : end + 8] == b"BIN\0"
    assert all(not {"matrix", "scale", "rotation", "translation"}.intersection(n) for n in doc["nodes"])
    primitive = doc["meshes"][0]["primitives"][0]

    def values(index, component, fmt):
        accessor = doc["accessors"][index]
        assert accessor["componentType"] == component
        view = doc["bufferViews"][accessor["bufferView"]]
        start = end + 8 + view["byteOffset"]
        return list(struct.iter_unpack(fmt, data[start : start + view["byteLength"]]))

    points = values(primitive["attributes"]["POSITION"], 5126, "<fff")
    faces = values(primitive["indices"], 5125, "<III")
    assert len(faces) == row["triangles"] == (72 if key == "pair" else 1088)
    # Split the pair at X=0. Neither a bridge nor an open boundary is permitted.
    groups = (
        [faces]
        if key == "plate"
        else [[face for face in faces if all(sign * points[i][0] > 0 for i in face)] for sign in (-1, 1)]
    )
    assert sum(map(len, groups)) == len(faces)
    for group in groups:
        vertices = {i for face in group for i in face}
        edges = Counter(tuple(sorted(e)) for a, b, c in group for e in ((a, b), (b, c), (c, a)))
        assert set(edges.values()) == {2}
        # A closed plate with one rocker and two screw openings, or an undrilled bracket.
        assert len(vertices) - len(edges) + len(group) == (-4 if key == "plate" else 2)
        xs, ys, zs = zip(*(points[i] for i in vertices))
        extent = [max(v) - min(v) for v in (xs, ys, zs)]
        expected = [81.28, 123.698, 5.08] if key == "plate" else [28.575, 247.65, 196.85]
        assert extent == pytest.approx(expected, abs=0.0001)
        if key == "pair":
            assert abs((min(xs) + max(xs)) / 2) == pytest.approx(205, abs=0.0001)


def test_catalogue_selection_matches_studio_when_only_one_level_is_usable():
    catalog = json.loads((REPO / MODELS).read_bytes())
    previews = json.loads((REPO / ASSETS / "manifest.json").read_bytes())
    catalog["models"] = [
        None,
        {"slug": "rectangular-sheet-stock", "lod0": {"file": 42}, "lod1": {"file": "stock-A_1.lod1.glb"}},
        {"slug": "paint-roller", "lod0": {"file": "roller.glb"}, "lod1": None},
        {"slug": "outlet-plate", "lod1": {"file": "outlet-plate.glb"}},
        {"slug": "shelf-bracket", "lod0": {"file": "shelf-bracket.glb"}},
    ]
    check_landing(catalog, previews)
    catalog["models"][1]["lod1"]["file"] = "stock.glb?retry"
    with pytest.raises(ValueError, match="no usable landing model for rectangular-sheet-stock"):
        check_landing(catalog, previews)


def git(repo, *args, data=None):
    return (
        subprocess.check_output(
            ["git", "-C", repo, "-c", "user.name=Preview Test", "-c", "user.email=test@example.invalid", *args],
            input=data,
        )
        .decode()
        .strip()
    )


def commit(repo):
    git(repo, "add", "-A")
    git(repo, "commit", "-qm", "fixture", "--no-gpg-sign")
    return git(repo, "rev-parse", "HEAD")


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(value)


def verify(root, *args):
    return subprocess.run([sys.executable, "-IB", SCRIPT, "--repo", root, *args], capture_output=True)


def set_pin(root, pin):
    git(root, "update-index", "--add", "--cacheinfo", f"160000,{pin},projects")
    models = [
        {"slug": "rectangular-sheet-stock", "lod1": {"file": "blank.lod1.glb"}},
        {"slug": "paint-roller", "lod0": {"file": "roller.glb"}},
        {"slug": "outlet-plate", "lod0": {"file": "plate.glb"}},
        {"slug": "shelf-bracket", "lod1": {"file": "pair.glb"}},
    ]
    write(root / MODELS, json.dumps({"version": 2, "source": {"commons_pin": pin}, "models": models}))


@pytest.fixture
def revisions(tmp_path):
    # Make two tiny local commits. No network, installed geometry kernel or initialized submodule.
    root = tmp_path / "reader"
    projects = root / "projects"
    git(tmp_path, "init", "-q", "--template=", str(root))
    git(tmp_path, "init", "-q", "--template=", str(projects))
    assets = shutil.copytree(REPO / ASSETS, root / ASSETS)
    manifest = json.loads((assets / "manifest.json").read_bytes())
    write(projects / CI, "env:\n  SPEC_PIN: " + manifest["specPin"] + "\n")
    for path in manifest["sourceSha256"]:
        content = path
        if path.endswith("/project.json"):
            samples = manifest["samples"]
            if path.startswith("paint-roller/"):
                project = {"modes": [{"id": "roller"}], "presets": []}
            elif path.startswith("rectangular-sheet-stock/"):
                project = {
                    "modes": [{"id": "blank"}],
                    "presets": [
                        {"id": "sheet-48x96", "mode": "blank", "values": samples["sheet"]["params"]},
                        {"id": "panel-24x12", "mode": "blank", "values": samples["panel"]["params"]},
                    ],
                }
            else:
                key = "plate" if path.startswith("outlet-plate/") else "pair"
                _, mode, preset = STUDIES[key]
                params = STUDY_CONTROLS[key]
                project = {
                    "modes": [{"id": "other"}, {"id": mode, "parts": [mode], "cq_file": "main.py"}],
                    "parameters": [{"id": name} for name in params],
                    "presets": [{"id": preset, "mode": mode, "values": params}],
                }
            content = json.dumps(project)
        write(projects / path, content)
        manifest["sourceSha256"][path] = hashlib.sha256(content.encode()).hexdigest()
    before = commit(projects)
    previous = manifest["commonsPin"]
    notice = assets / "NOTICE.md"
    write(notice, notice.read_text().replace(previous, before))
    manifest["commonsPin"] = before
    write(assets / "manifest.json", json.dumps(manifest, indent=2) + "\n")
    set_pin(root, before)
    git(root, "add", ASSETS, MODELS)
    git(root, "commit", "-qm", "old catalogue", "--no-gpg-sign")
    write(projects / "other-design", "unrelated")
    after = commit(projects)
    set_pin(root, after)
    return root, before, after


def test_only_two_metadata_files_change(revisions):
    root, old, new = revisions
    files = {p: p.read_bytes() for p in (root / ASSETS).iterdir() if p.is_file()}
    stale = verify(root)
    assert stale.returncode and b"landing pin changed" in stale.stderr
    proposed = verify(root, "--pin-patch")
    assert proposed.returncode == 0, proposed.stderr
    assert all(p.read_bytes() == body for p, body in files.items())
    git(root, "apply", "--check", "-", data=proposed.stdout)
    git(root, "apply", "-", data=proposed.stdout)
    for p, body in files.items():
        occurrences = {"manifest.json": 1, "NOTICE.md": 9}.get(p.name, 0)
        assert body.count(old.encode()) == occurrences
        assert p.read_bytes() == body.replace(old.encode(), new.encode())
    git(root, "add", ASSETS, MODELS)
    git(root, "commit", "-qm", "reviewed pin", "--no-gpg-sign")
    checked = verify(root)
    assert checked.returncode == 0, checked.stderr
    again = verify(root, "--pin-patch")
    assert again.returncode == 0 and not again.stdout


@pytest.mark.parametrize(
    "changed",
    [
        "LICENSE",
        "paint-roller/LICENSE",
        "rectangular-sheet-stock/LICENSE",
        "paint-roller/main.py",
        "paint-roller/project.json",
        "rectangular-sheet-stock/stock.graph.json",
        "rectangular-sheet-stock/project.json",
        "outlet-plate/LICENSE",
        "outlet-plate/main.py",
        "outlet-plate/project.json",
        "shelf-bracket/LICENSE",
        "shelf-bracket/main.py",
        "shelf-bracket/project.json",
        str(CI),
    ],
)
def test_refuse_different_inputs(revisions, changed):
    root, _, _ = revisions
    write(root / "projects" / changed, "changed\n")
    set_pin(root, commit(root / "projects"))
    result = verify(root, "--pin-patch")
    assert result.returncode and not result.stdout
    assert (b"Spec pin changed" if changed == str(CI) else b"source changed") in result.stderr


@pytest.mark.parametrize(
    "key, field, replacement",
    [
        ("plate", "preset", "duplex_us"),
        ("pair", "mode", "bracket"),
        ("plate", "countersink", 1),
        ("plate", "device", "duplex"),
        ("plate", "extra_width", 0),
        ("plate", "eu_dia", None),
        ("pair", "brace", 0),
        ("pair", "holes_per_arm", False),
        ("pair", "gap", 410),
        ("pair", "screw_d", None),
        ("pair", "triangles", 36),
        ("plate", "boundsMm", [0] * 6),
    ],
)
def test_no_patch_for_a_different_study(revisions, key, field, replacement):
    root, _, _ = revisions
    path = root / ASSETS / "manifest.json"
    manifest = json.loads(path.read_bytes())
    row = manifest["samples"][key]
    obj = row if field in row else row["params"]
    if replacement is None:
        del obj[field]
    else:
        obj[field] = replacement
    write(path, json.dumps(manifest))
    result = verify(root, "--pin-patch")
    assert result.returncode and not result.stdout
    assert any(marker in result.stderr for marker in (b"wrong", b"triangle count", b"mesh bounds"))


@pytest.mark.parametrize(
    "target", ["notice", "roller.glb", "plate.glb", "pair.glb", "stage", "checkout", "mode", "link"]
)
def test_no_partial_output_on_disagreement(revisions, target):
    root, old, _ = revisions
    notice = root / ASSETS / "NOTICE.md"
    if target == "notice":
        write(notice, notice.read_text().replace(old, "a" * 40, 1))
    elif target == "link":
        write(notice, notice.read_text().replace("/paint-roller/LICENSE", "/wrong/LICENSE"))
    elif target.endswith(".glb"):
        (root / ASSETS / target).write_bytes(b"not a preview")
    elif target == "mode":
        path = root / ASSETS / "manifest.json"
        write(path, path.read_text().replace('"mode": "roller"', '"mode": "other"'))
    elif target == "stage":
        git(root, "restore", "--staged", "projects")
    else:
        git(root / "projects", "checkout", "-q", "--detach", old)
    result = verify(root, "--pin-patch")
    assert result.returncode and not result.stdout


@pytest.mark.parametrize("problem", ["missing", "bad-lod", "first-invalid", "not-a-list"])
def test_no_patch_when_studio_cannot_select_a_design(revisions, problem):
    root, _, _ = revisions
    catalog = json.loads((root / MODELS).read_bytes())
    rows = catalog["models"]
    if problem == "missing":
        rows.pop()
    elif problem == "bad-lod":
        rows[0]["lod1"]["file"] = "inventory.txt"
    elif problem == "first-invalid":
        rows.insert(0, {"slug": rows[1]["slug"], "lod1": {"file": "../roller.glb"}})
    else:
        catalog["models"] = {}
    write(root / MODELS, json.dumps(catalog))
    proposed = verify(root, "--pin-patch")
    assert proposed.returncode and not proposed.stdout and b"landing model" in proposed.stderr
