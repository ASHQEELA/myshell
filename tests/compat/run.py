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
        return p.stdout, p.returncode
    except subprocess.TimeoutExpired:
        return "<timeout>", -1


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
        results.append((area, name, script, outs[0] == outs[1], outs))
    return results


def summary(results):
    areas = OrderedDict()
    for area, _n, _s, ok, _o in results:
        a = areas.setdefault(area, [0, 0])
        a[1] += 1
        a[0] += ok
    return areas


def main(argv):
    results = evaluate()
    areas = summary(results)
    passed = sum(r[3] for r in results)
    total = len(results)
    if "--md" in argv:
        print("| Area | Passing | Cases |\n|---|---|---|")
        for k, (p, t) in areas.items():
            print(f"| {k} | {p} | {t} |")
        print(f"| **All** | **{passed}** | **{total}** |")
    else:
        for k, (p, t) in areas.items():
            print(f"{k:<12} {p:>3}/{t}")
        print(f"{'all':<12} {passed:>3}/{total}  ({100 * passed // total}%)")
    if "-v" in argv:
        for area, name, script, ok, outs in results:
            if not ok:
                print(f"\nFAIL {area}: {name}\n  script: {script!r}\n  bash:    {outs[0]!r}\n  myshell: {outs[1]!r}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
