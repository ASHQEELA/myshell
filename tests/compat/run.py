"""Run the bash compatibility cases against bash and myshell.

    python tests/compat/run.py            print a table
    python tests/compat/run.py --md       print a markdown table for the README
    python tests/compat/run.py -v         show each failing case

The comparison uses standard output and the exit code. Both shells run each
script in the same empty temp folder."""
import os
import shutil
import subprocess
import sys
import tempfile
from collections import OrderedDict

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
from cases import CASES  # noqa: E402


def run(cmd, script, cwd):
    env = dict(os.environ, PYTHONPATH=ROOT, MYSHELL_UI="classic", MYSHELL_HOME=cwd + "-home", LC_ALL="C")
    try:
        p = subprocess.run(cmd + ["-c", script], cwd=cwd, env=env, capture_output=True, text=True, timeout=30)
        return p.stdout, p.returncode, p.stderr
    except subprocess.TimeoutExpired:
        return "<timeout>", -1, ""


def evaluate():
    bash = shutil.which("bash")
    if not bash:
        raise SystemExit("bash is needed to compare against")
    results = []
    for area, name, script in CASES:
        outs = []
        for cmd in ([bash], [sys.executable, "-m", "myshell", "--norc"]):
            d = tempfile.mkdtemp(prefix="compat-")
            try:
                outs.append(run(cmd, script, d))
            finally:
                shutil.rmtree(d, ignore_errors=True)
                shutil.rmtree(d + "-home", ignore_errors=True)
        # macOS ships bash 3.2. When bash itself cannot run a script, the case is skipped.
        # The script can still exit 0 (declare -A fails, the next command runs), so the exit code is not checked.
        if any(m in outs[0][2] for m in ("bad substitution", "invalid option")):
            results.append((area, name, script, None, outs))
            continue
        results.append((area, name, script, outs[0][:2] == outs[1][:2], outs))
    return results


def summary(results):
    areas = OrderedDict()
    for area, _n, _s, ok, _o in results:
        if ok is None:
            continue
        a = areas.setdefault(area, [0, 0])
        a[1] += 1
        a[0] += ok
    return areas


def main(argv):
    results = evaluate()
    areas = summary(results)
    passed = sum(1 for r in results if r[3])
    total = sum(1 for r in results if r[3] is not None)
    skipped = len(results) - total
    if "--md" in argv:
        print("| Area | Passing | Cases |\n|---|---|---|")
        for k, (p, t) in areas.items():
            print(f"| {k} | {p} | {t} |")
        print(f"| **All** | **{passed}** | **{total}** |")
    else:
        for k, (p, t) in areas.items():
            print(f"{k:<12} {p:>3}/{t}")
        print(f"{'all':<12} {passed:>3}/{total}  ({100 * passed // total}%)")
        if skipped:
            print(f"{skipped} skipped: this bash cannot run them")
    if "-v" in argv:
        for area, name, script, ok, outs in results:
            if ok is False:
                print(f"\nFAIL {area}: {name}\n  script: {script!r}\n  bash:    {outs[0][:2]!r}\n  myshell: {outs[1][:2]!r}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
