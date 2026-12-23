"""scripts/qa/check_janua_client.py — the deploy reads its stdout.

`--print-client-id` feeds $GITHUB_OUTPUT, whose parser accepts only
`key=value` lines. The first production deploy after the manifest landed
(2026-09-17, run 35192561068) died at that step because the script also
printed its progress lines on stdout. These tests pin the contract: in print
mode stdout is exactly one `client_id=` line; in check mode the report is
human-facing and the exit code carries the verdict.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "qa" / "check_janua_client.py"


def _run(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(SCRIPT), *args],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )


def test_print_mode_stdout_is_exactly_the_output_line():
    result = _run("--client", "studio", "--print-client-id")
    assert result.returncode == 0, result.stderr
    lines = result.stdout.splitlines()
    assert len(lines) == 1, f"stdout must be one line for $GITHUB_OUTPUT, got: {lines!r}"
    key, sep, value = lines[0].partition("=")
    assert (key, sep) == ("client_id", "=")
    assert value.startswith("jnc_") and " " not in value
    # The report still exists — on stderr, where the deploy log shows it.
    assert "checked:" in result.stderr


def test_check_mode_reports_on_stdout_and_passes():
    result = _run()
    assert result.returncode == 0, result.stderr
    assert "OK: janua.client.yaml is consistent with deploy.yml" in result.stdout
    assert "OK: janua.admin-client.yaml is consistent with deploy.yml" in result.stdout
    assert "client_id=" not in result.stdout


def test_print_mode_needs_to_know_which_client():
    result = _run("--print-client-id")
    assert result.returncode != 0
    assert result.stdout == ""


def test_admin_build_gets_its_pin_or_fails():
    """An unpinned admin client must stop the build, never print an empty id."""
    manifest = yaml.safe_load((ROOT / "janua.admin-client.yaml").read_text())
    pin = manifest["spec"].get("client_id")
    result = _run("--client", "admin", "--print-client-id")
    if pin:
        assert (result.returncode, result.stdout) == (0, f"client_id={pin}\n"), result.stderr
    else:
        assert result.returncode != 0
        assert result.stdout == ""
        assert "yantra4d-admin" in result.stderr


def test_deploy_writes_no_client_id_by_hand():
    """The id the admin build carried until December 2026 was unknown to Janua."""
    assert "jnc_" not in (ROOT / ".github" / "workflows" / "deploy.yml").read_text()
