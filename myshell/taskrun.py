"""The tasks command: find the jobs a project defines and run them.

Reads Makefile targets, package.json scripts, justfile recipes and pyproject.toml scripts.
"""
from __future__ import annotations

import json
import os
import re
from typing import Dict, List, TextIO

USAGE = """usage:
  tasks                list the tasks of this folder
  tasks NAME           run a task. Same as the command shown in the list
  tasks -n NAME        show the command without running it
Files read: Makefile, package.json, justfile, pyproject.toml ([project.scripts] and [tool.poe.tasks])."""

_MAKE = re.compile(r"^([A-Za-z0-9_][A-Za-z0-9_.\-/]*)\s*:(?!=)(?:\s|$)")
_JUST = re.compile(r"^([A-Za-z0-9_][A-Za-z0-9_\-]*)(?:\s+[^:]*)?:(?!=)")


def _make(path: str) -> List[Dict[str, str]]:
    out: List[Dict[str, str]] = []
    try:
        lines = open(path, encoding="utf-8", errors="replace").read().splitlines()
    except OSError:
        return out
    prev = ""
    for line in lines:
        m = _MAKE.match(line)
        if m and not line.startswith("."):
            name = m.group(1)
            if "%" not in name and "=" not in line.split(":", 1)[0]:
                doc = prev[1:].strip() if prev.startswith("#") else ""
                if "##" in line:
                    doc = line.split("##", 1)[1].strip()
                out.append({"name": name, "source": "make", "command": "make " + name, "info": doc})
        prev = line
    seen = set()
    return [t for t in out if not (t["name"] in seen or seen.add(t["name"]))]


def _npm(path: str) -> List[Dict[str, str]]:
    try:
        data = json.load(open(path, encoding="utf-8"))
    except (OSError, ValueError):
        return []
    scripts = data.get("scripts") if isinstance(data, dict) else None
    if not isinstance(scripts, dict):
        return []
    folder = os.path.dirname(path)
    runner = "pnpm" if os.path.exists(os.path.join(folder, "pnpm-lock.yaml")) else "yarn" if os.path.exists(os.path.join(folder, "yarn.lock")) else "npm"
    return [{"name": k, "source": "npm", "command": "%s run %s" % (runner, k), "info": str(v)} for k, v in scripts.items()]


def _just(path: str) -> List[Dict[str, str]]:
    out: List[Dict[str, str]] = []
    try:
        lines = open(path, encoding="utf-8", errors="replace").read().splitlines()
    except OSError:
        return out
    prev = ""
    for line in lines:
        m = _JUST.match(line)
        if m and not line.startswith((" ", "\t")):
            out.append({"name": m.group(1), "source": "just", "command": "just " + m.group(1), "info": prev[1:].strip() if prev.startswith("#") else ""})
        prev = line
    return out


def _pyproject(path: str) -> List[Dict[str, str]]:
    try:
        text = open(path, encoding="utf-8").read()
    except OSError:
        return []
    out: List[Dict[str, str]] = []
    section = ""
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("["):
            section = s.strip("[] ")
            continue
        m = re.match(r'^([A-Za-z0-9_\-]+)\s*=\s*(.+)$', s)
        if not m:
            continue
        if section == "project.scripts":
            out.append({"name": m.group(1), "source": "py", "command": m.group(1), "info": m.group(2).strip("\"'")})
        elif section == "tool.poe.tasks":
            out.append({"name": m.group(1), "source": "poe", "command": "poe " + m.group(1), "info": m.group(2).strip("\"'")[:80]})
    return out


def find_tasks(folder: str = ".") -> List[Dict[str, str]]:
    folder = folder or "."
    out: List[Dict[str, str]] = []
    for name, fn in (("Makefile", _make), ("makefile", _make), ("GNUmakefile", _make), ("package.json", _npm), ("justfile", _just), ("Justfile", _just), ("pyproject.toml", _pyproject)):
        p = os.path.join(folder, name)
        if os.path.isfile(p):
            out.extend(fn(p))
    return out


def builtin_tasks(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    dry = False
    names: List[str] = []
    for a in args:
        if a in ("-h", "--help"):
            print(USAGE, file=stdout)
            return 0
        if a == "-n":
            dry = True
        else:
            names.append(a)
    found = find_tasks(".")
    if not names:
        if not found:
            print("tasks: no Makefile, package.json, justfile or pyproject scripts in this folder.", file=stderr)
            return 1
        w = max(len(t["name"]) for t in found)
        for t in found:
            print("%-*s  %-5s %s" % (w, t["name"], t["source"], t["info"]), file=stdout)
        return 0
    hit = [t for t in found if t["name"] == names[0]]
    if not hit:
        print("tasks: no task named %s. Run tasks to see the list." % names[0], file=stderr)
        return 1
    cmd = hit[0]["command"] + ("" if len(names) == 1 else " " + " ".join(names[1:]))
    if dry:
        print(cmd, file=stdout)
        return 0
    from .errors import ShellError
    try:
        return state.execute(cmd)
    except ShellError as e:
        print("tasks: %s" % e, file=stderr)
        return 2


BUILTINS = {"tasks": builtin_tasks}
