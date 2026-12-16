"""Fails when a script that matched bash stops matching. See tests/compat/run.py."""
import os
import shutil
import sys

import pytest

from conftest import unix_only

pytestmark = [unix_only, pytest.mark.skipif(not shutil.which("bash"), reason="bash is needed")]

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "compat"))

# Known gaps. Every other case must match. A case bash itself cannot run is skipped.
KNOWN_GAPS = {
    "arrays: indexed array", "arrays: array loop", "arrays: associative array",
    "arrays: process substitution",
}


def test_only_known_gaps_differ():
    import run
    results = run.evaluate()
    failing = {f"{r[0]}: {r[1]}" for r in results if r[3] is False}
    assert failing <= KNOWN_GAPS, f"new differences from bash: {sorted(failing - KNOWN_GAPS)}"
