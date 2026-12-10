"""The update command: compare with PyPI and show how to upgrade."""
from __future__ import annotations

import json
import re
import subprocess
import sys
from typing import List, Optional, TextIO, Tuple
from urllib import request

USAGE = """usage:
  update          check PyPI and print the command that upgrades this install
  update --run    run that command
Install methods found: uv tool, pipx, pip."""

URL = "https://pypi.org/pypi/myshell-py/json"


def installed_version() -> str:
    try:
        from importlib.metadata import version
        return version("myshell-py")
    except Exception:
        return ""


def latest_version(timeout: float = 6.0) -> str:
    req = request.Request(URL, headers={"User-Agent": "myshell-update"})
    with request.urlopen(req, timeout=timeout) as r:
        return str(json.load(r)["info"]["version"])


def vtuple(v: str) -> Tuple[int, ...]:
    return tuple(int(x) for x in re.findall(r"\d+", v.split("+")[0].split("-")[0])[:4])


def install_method(prefix: Optional[str] = None, executable: Optional[str] = None) -> Tuple[str, List[str]]:
    """Guesses how myshell was installed from the Python path. Returns (name, upgrade command)."""
    p = (prefix or sys.prefix).replace("\\", "/").lower()
    if "/uv/tools/" in p:
        return "uv tool", ["uv", "tool", "upgrade", "myshell-py"]
    if "/pipx/venvs/" in p:
        return "pipx", ["pipx", "upgrade", "myshell-py"]
    return "pip", [executable or sys.executable, "-m", "pip", "install", "--upgrade", "myshell-py"]


def builtin_update(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    run = False
    for a in args:
        if a == "--run":
            run = True
        elif a in ("-h", "--help"):
            print(USAGE, file=stdout)
            return 0
        else:
            print(USAGE, file=stderr)
            return 2
    cur = installed_version()
    try:
        new = latest_version()
    except Exception as e:
        print("update: could not reach PyPI: %s" % (getattr(e, "reason", None) or e), file=stderr)
        return 1
    name, cmd = install_method()
    if cur and vtuple(new) <= vtuple(cur):
        print("myshell %s is up to date." % cur, file=stdout)
        return 0
    print("myshell %s is available. You have %s." % (new, cur or "an unknown version"), file=stdout)
    line = " ".join(cmd)
    print("Install method: %s" % name, file=stdout)
    print("Upgrade with: %s" % line, file=stdout)
    if not run:
        print("Run update --run to do it now. Restart myshell afterwards.", file=stdout)
        return 0
    try:
        code = subprocess.call(cmd)
    except OSError as e:
        print("update: could not start %s: %s" % (cmd[0], e.strerror or e), file=stderr)
        return 1
    if code == 0:
        print("Done. Restart myshell to use %s." % new, file=stdout)
    return code


BUILTINS = {"update": builtin_update}
