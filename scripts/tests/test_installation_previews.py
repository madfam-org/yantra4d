"""The installation preview update is an offline proposal for two files."""

import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
SCRIPT = REPO / "scripts/dev/installation_previews.py"
ASSETS = Path("apps/studio/src/assets/installation-previews")
MODELS = Path("apps/landing/public/models/manifest.json")
CI = Path(".github/workflows/ci.yml")


def test_released_illustrations_are_available_at_the_landing_revision():
    # The browser falls back to the generic design if the public index moves.
    # Compare the two committed inputs even in a checkout without submodules.
    models = json.loads((REPO / MODELS).read_bytes())
    previews = json.loads((REPO / ASSETS / "manifest.json").read_bytes())
    assert previews["commonsPin"] == models["source"]["commons_pin"], (
        "Landing and the temporary Studio previews name different Commons revisions. "
        "Review docs/reference/installation-previews.md and run installation_previews.py --pin-patch."
    )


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
    write(root / MODELS, json.dumps({"version": 2, "source": {"commons_pin": pin}}))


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
            roller = path.startswith("paint-roller/")
            content = json.dumps(
                {
                    "modes": [{"id": "roller" if roller else "blank"}],
                    "presets": []
                    if roller
                    else [
                        {"id": "sheet-48x96", "values": samples["sheet"]["params"]},
                        {"id": "panel-24x12", "values": samples["panel"]["params"]},
                    ],
                }
            )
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
        occurrences = {"manifest.json": 1, "NOTICE.md": 5}.get(p.name, 0)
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


@pytest.mark.parametrize("target", ["notice", "mesh", "stage", "checkout", "mode", "link"])
def test_no_partial_output_on_disagreement(revisions, target):
    root, old, _ = revisions
    notice = root / ASSETS / "NOTICE.md"
    if target == "notice":
        write(notice, notice.read_text().replace(old, "a" * 40, 1))
    elif target == "link":
        write(notice, notice.read_text().replace("/paint-roller/LICENSE", "/wrong/LICENSE"))
    elif target == "mesh":
        (root / ASSETS / "roller.glb").write_bytes(b"not a preview")
    elif target == "mode":
        path = root / ASSETS / "manifest.json"
        write(path, path.read_text().replace('"mode": "roller"', '"mode": "other"'))
    elif target == "stage":
        git(root, "restore", "--staged", "projects")
    else:
        git(root / "projects", "checkout", "-q", "--detach", old)
    result = verify(root, "--pin-patch")
    assert result.returncode and not result.stdout
