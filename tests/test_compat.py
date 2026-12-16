"""Keeps the bash compatibility rate from dropping. See tests/compat/run.py."""
import os
import shutil
import sys

import pytest

from conftest import unix_only

pytestmark = [unix_only, pytest.mark.skipif(not shutil.which("bash"), reason="bash is needed")]

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "compat"))

FLOOR = 91  # cases that match bash today out of the full list


def test_compatibility_floor():
    import run
    results = run.evaluate()
    passed = sum(r[3] for r in results)
    failing = [f"{r[0]}: {r[1]}" for r in results if not r[3]]
    assert passed >= FLOOR, f"{passed}/{len(results)} match bash, failing: {failing}"
