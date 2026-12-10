"""The snip command: save a command under a name and run it by name.

A snippet may hold {name} slots. Values come from NAME=VALUE words or from $1, $2 style order.
"""
from __future__ import annotations

import json
import os
import re
from typing import Dict, List, TextIO

USAGE = """usage:
  snip                          list saved snippets
  snip add NAME COMMAND...      save a snippet. Use {slot} for values
  snip run NAME [slot=value]... run a snippet. Slots can also be given in order
  snip show NAME                print the command
  snip rm NAME                  remove a snippet
  snip NAME [slot=value]...     same as run
Example:
  snip add up "git pull && git push {remote}"
  snip up remote=origin"""

SLOT = re.compile(r"\{([A-Za-z_][A-Za-z0-9_]*)\}")
NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.\-]{0,39}$")
VERBS = ("add", "run", "show", "rm", "list", "-h", "--help")


def store_path() -> str:
    return os.path.join(os.path.expanduser("~"), ".myshell", "snippets.json")


def load() -> Dict[str, str]:
    try:
        with open(store_path(), encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return {}
    return {str(k): str(v) for k, v in data.items()} if isinstance(data, dict) else {}


def save(data: Dict[str, str]) -> None:
    path = store_path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1, sort_keys=True)
    os.replace(tmp, path)


def slots(command: str) -> List[str]:
    out: List[str] = []
    for m in SLOT.finditer(command):
        if m.group(1) not in out:
            out.append(m.group(1))
    return out


def fill(command: str, words: List[str]) -> str:
    """Fills the slots. A word NAME=VALUE sets one slot. Other words fill the open slots in order."""
    want = slots(command)
    given: Dict[str, str] = {}
    plain: List[str] = []
    for w in words:
        m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)=(.*)$", w, re.S)
        if m and m.group(1) in want:
            given[m.group(1)] = m.group(2)
        else:
            plain.append(w)
    open_slots = [s for s in want if s not in given]
    for s, w in zip(open_slots, plain):
        given[s] = w
    extra = plain[len(open_slots):]
    missing = [s for s in want if s not in given]
    if missing:
        raise ValueError("missing value for %s" % ", ".join("{%s}" % s for s in missing))
    text = SLOT.sub(lambda m: given[m.group(1)], command)
    if extra:
        text += " " + " ".join(_quote(x) for x in extra)
    return text


def _quote(w: str) -> str:
    return "'%s'" % w.replace("'", "'\\''") if re.search(r"[^A-Za-z0-9_./:=@%+,-]", w) or not w else w


def builtin_snip(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    data = load()
    if not args or args[0] == "list":
        if not data:
            print("No snippets yet. Save one with: snip add NAME COMMAND", file=stdout)
            return 0
        w = max(len(k) for k in data)
        for k in sorted(data):
            print("%-*s  %s" % (w, k, data[k]), file=stdout)
        return 0
    verb = args[0]
    if verb in ("-h", "--help"):
        print(USAGE, file=stdout)
        return 0
    if verb not in VERBS:
        verb, rest = "run", args
    else:
        rest = args[1:]
    if verb == "add":
        if len(rest) < 2:
            print("snip: add needs a name and a command.", file=stderr)
            return 2
        name, cmd = rest[0], " ".join(rest[1:])
        if not NAME.match(name) or name in VERBS:
            print("snip: %s is not a good name. Use letters, digits, dash, dot or underscore." % name, file=stderr)
            return 2
        existed = name in data
        data[name] = cmd
        try:
            save(data)
        except OSError as e:
            print("snip: could not save: %s" % (e.strerror or e), file=stderr)
            return 1
        print("%s %s" % ("Replaced" if existed else "Saved", name), file=stdout)
        return 0
    if not rest:
        print("snip: %s needs a name." % verb, file=stderr)
        return 2
    name = rest[0]
    if name not in data:
        close = [k for k in data if k.startswith(name)]
        print("snip: no snippet named %s.%s" % (name, " Did you mean %s?" % ", ".join(sorted(close)) if close else ""), file=stderr)
        return 1
    if verb == "show":
        print(data[name], file=stdout)
        return 0
    if verb == "rm":
        del data[name]
        try:
            save(data)
        except OSError as e:
            print("snip: could not save: %s" % (e.strerror or e), file=stderr)
            return 1
        print("Removed %s" % name, file=stdout)
        return 0
    try:
        cmd = fill(data[name], rest[1:])
    except ValueError as e:
        print("snip: %s. Command: %s" % (e, data[name]), file=stderr)
        return 2
    from .errors import ShellError
    try:
        return state.execute(cmd)
    except ShellError as e:
        print("snip: %s" % e, file=stderr)
        return 2


BUILTINS = {"snip": builtin_snip}
