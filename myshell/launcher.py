"""Start the Ink screen when this computer can run it.

The screen is a Node program in myshell/ui/myshell-ui.mjs, one file with its libraries inside.
It starts `python -m myshell --rpc` as its engine. When Node 20 or newer, the file or a terminal
is missing, the callers fall back to the classic prompt."""
import json
import os
import re
import shutil
import subprocess
import sys
from typing import List, Optional

MIN_NODE = 20


def bundle_path() -> str:
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), "ui", "myshell-ui.mjs")


def find_node() -> Optional[str]:
    """Path to a Node.js that is new enough, or None."""
    exe = os.environ.get("MYSHELL_NODE") or shutil.which("node")
    if not exe:
        return None
    try:
        out = subprocess.run([exe, "--version"], capture_output=True, text=True, timeout=10).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    m = re.match(r"v(\d+)\.", out.strip())
    return exe if m and int(m.group(1)) >= MIN_NODE else None


def available() -> Optional[List[str]]:
    """The command that starts the screen, or None when it cannot run here."""
    if os.environ.get("MYSHELL_UI", "").lower() in ("classic", "plain", "off"):
        return None
    if os.environ.get("TERM", "") == "dumb":
        return None
    if not (sys.stdin.isatty() and sys.stdout.isatty()):
        return None
    if not os.path.isfile(bundle_path()):
        return None
    node = find_node()
    return [node, bundle_path()] if node else None


def why_not() -> str:
    """One line saying why the screen did not start. Empty when the user chose the plain prompt."""
    if os.environ.get("MYSHELL_UI", "").lower() in ("classic", "plain", "off") or os.environ.get("TERM") == "dumb":
        return ""
    if not (sys.stdin.isatty() and sys.stdout.isatty()):
        return ""
    if not os.path.isfile(bundle_path()):
        return "The screen file myshell/ui/myshell-ui.mjs is missing. Unzip the whole release, including the ui folder."
    if find_node() is None:
        return ("The new screen needs Node.js 20 or newer, and it was not found. "
                "Install it from https://nodejs.org, open a new terminal, then run myshell again.")
    return ""


def launch(use_rc: bool = True) -> Optional[int]:
    """Run the screen and return its exit status, or None when it is not available."""
    cmd = available()
    if cmd is None:
        return None
    if getattr(sys, "frozen", False):  # a single-file build has no -m. The program itself is the engine
        engine = [sys.executable, "--rpc"] + ([] if use_rc else ["--norc"])
    else:
        engine = [sys.executable, "-m", "myshell", "--rpc"] + ([] if use_rc else ["--norc"])
    env = dict(os.environ, MYSHELL_ENGINE=json.dumps(engine))
    # the child imports myshell by name, so make sure it finds this copy
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    env["PYTHONPATH"] = root + os.pathsep + env.get("PYTHONPATH", "") if env.get("PYTHONPATH") else root
    try:
        return subprocess.call(cmd, env=env)
    except KeyboardInterrupt:
        return 130
    except OSError:
        return None
