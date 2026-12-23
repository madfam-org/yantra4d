"""Every ci.yml checkout that names the bot token must fall back to the default one.

Run standalone:

    python3 -m pytest scripts/tests/test_ci_checkout_token.py -q

GitHub gives a run started by Dependabot (or from a fork) no repository secrets,
so ``token: ${{ secrets.MADFAM_BOT_PAT }}`` is an empty string there and
actions/checkout stops with "Input required and not supplied: token". Seven jobs
failed that way on every Dependabot pull request, whatever it changed. The
submodules these jobs fetch are public, so the run's own token is enough.

Stdlib and regex only, like test_ruff_pin.py: this lane installs no PyYAML.
"""
from __future__ import annotations

import re
from pathlib import Path

CI = Path(__file__).resolve().parents[2] / ".github" / "workflows" / "ci.yml"
TOKEN = re.compile(r"^\s*token:\s*(\$\{\{.*MADFAM_BOT_PAT.*\}\})\s*$", re.MULTILINE)
WITH_FALLBACK = "${{ secrets.MADFAM_BOT_PAT || github.token }}"


def test_ci_checkouts_survive_a_run_without_secrets():
    tokens = TOKEN.findall(CI.read_text(encoding="utf-8"))
    assert tokens, "no checkout in ci.yml names MADFAM_BOT_PAT: this guard matches nothing"
    assert [t for t in tokens if t != WITH_FALLBACK] == []
