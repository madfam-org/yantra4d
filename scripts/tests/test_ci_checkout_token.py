"""Every checkout a pull request runs with the bot token must fall back to the default one.

Run standalone:

    python3 -m pytest scripts/tests/test_ci_checkout_token.py -q

GitHub gives a run started by Dependabot (or from a fork) no repository secrets,
so ``token: ${{ secrets.MADFAM_BOT_PAT }}`` is an empty string there and
actions/checkout stops with "Input required and not supplied: token". Seven jobs
failed that way on every Dependabot pull request, whatever it changed, and the
commons prerender on those that touched its workflow. The submodules these jobs
fetch are public, so the run's own token is enough.

Workflows without a ``pull_request`` trigger always have their secrets, so they
are left alone.

Stdlib and regex only, like test_ruff_pin.py: this lane installs no PyYAML.
"""
from __future__ import annotations

import re
from pathlib import Path

WORKFLOWS = Path(__file__).resolve().parents[2] / ".github" / "workflows"
ON_PULL_REQUEST = re.compile(r"^  pull_request:|^on:.*\bpull_request\b", re.MULTILINE)
TOKEN = re.compile(r"^\s*token:\s*(\$\{\{.*MADFAM_BOT_PAT.*\}\})\s*$", re.MULTILINE)
WITH_FALLBACK = "${{ secrets.MADFAM_BOT_PAT || github.token }}"


def test_pull_request_checkouts_survive_a_run_without_secrets():
    tokens = {}
    for path in sorted(WORKFLOWS.glob("*.y*ml")):
        text = path.read_text(encoding="utf-8")
        if ON_PULL_REQUEST.search(text):
            tokens[path.name] = TOKEN.findall(text)
    for name in ("ci.yml", "prerender-commons.yml"):
        assert tokens.get(name), f"no checkout in {name} names MADFAM_BOT_PAT: this guard misses it"
    bare = {name: [t for t in found if t != WITH_FALLBACK] for name, found in tokens.items()}
    assert {name: found for name, found in bare.items() if found} == {}
