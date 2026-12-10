"""The dotenv command: read a .env file. Secrets stay hidden until you ask."""
from __future__ import annotations

import os
import re
from typing import Dict, List, TextIO, Tuple

USAGE = """usage:
  dotenv [FILE]               list the keys of FILE (default .env). Secret values are hidden
  dotenv --show [FILE]        show every value
  dotenv get KEY [FILE]       print one value
  dotenv load [FILE]          export every key into this shell
  dotenv unload [FILE]        remove those keys from this shell
  dotenv check [FILE]         compare with FILE.example, .env.example or .env.sample
Hidden: keys that contain KEY, TOKEN, SECRET, PASSWORD, PASS, PRIVATE or CREDENTIAL."""

SECRET = re.compile(r"(KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASS|PRIVATE|CREDENTIAL|AUTH)", re.I)
LINE = re.compile(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.\-]*)\s*=\s*(.*)$")


def is_secret(key: str) -> bool:
    return bool(SECRET.search(key))


def parse(text: str) -> List[Tuple[str, str]]:
    """Returns (key, value) in file order. The last copy of a key wins and keeps its place."""
    out: Dict[str, str] = {}
    lines = text.lstrip("﻿").splitlines()
    i = 0
    while i < len(lines):
        raw = lines[i]
        i += 1
        m = LINE.match(raw)
        if not m or raw.lstrip().startswith("#"):
            continue
        key, val = m.group(1), m.group(2).strip()
        if val[:1] in ("'", '"'):
            q = val[0]
            body = val[1:]
            while q not in body.replace("\\" + q, "") and i < len(lines) and q == '"':
                body += "\n" + lines[i]
                i += 1
            end = _close(body, q)
            val = body[:end] if end >= 0 else body
            if q == '"':
                val = val.replace("\\n", "\n").replace('\\"', '"').replace("\\\\", "\\")
        else:
            val = re.sub(r"\s+#.*$", "", val).strip()
        out.pop(key, None)
        out[key] = val
    return list(out.items())


def _close(body: str, q: str) -> int:
    i = 0
    while i < len(body):
        if body[i] == "\\" and q == '"':
            i += 2
            continue
        if body[i] == q:
            return i
        i += 1
    return -1


def mask(value: str) -> str:
    return "" if not value else "********" if len(value) < 12 else value[:2] + "******" + value[-2:]


def _read(path: str) -> List[Tuple[str, str]]:
    with open(path, encoding="utf-8") as f:
        return parse(f.read())


def builtin_dotenv(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    show = False
    rest: List[str] = []
    for a in args:
        if a == "--show":
            show = True
        elif a in ("-h", "--help"):
            print(USAGE, file=stdout)
            return 0
        else:
            rest.append(a)
    verb = "list"
    if rest and rest[0] in ("get", "load", "unload", "check", "list"):
        verb, rest = rest[0], rest[1:]
    key = ""
    if verb == "get":
        if not rest:
            print("dotenv: get needs a KEY.", file=stderr)
            return 2
        key, rest = rest[0], rest[1:]
    path = os.path.expanduser(rest[0]) if rest else ".env"
    try:
        items = _read(path)
    except OSError as e:
        print("dotenv: %s: %s" % (path, e.strerror or e), file=stderr)
        return 1
    if verb == "list":
        if not items:
            print("%s has no keys." % path, file=stdout)
            return 0
        w = max(len(k) for k, _ in items)
        for k, v in items:
            print("%-*s  %s" % (w, k, v if show or not is_secret(k) else mask(v)), file=stdout)
        return 0
    if verb == "get":
        for k, v in items:
            if k == key:
                print(v, file=stdout)
                return 0
        print("dotenv: %s is not in %s." % (key, path), file=stderr)
        return 1
    if verb in ("load", "unload"):
        for k, v in items:
            if verb == "load":
                state.export_variable(k, v)
            else:
                state.unset_variable(k)
        print("%s %d variable%s." % ("Loaded" if verb == "load" else "Removed", len(items), "" if len(items) == 1 else "s"), file=stdout)
        return 0
    # check
    folder, name = os.path.split(path)
    for cand in (path + ".example", os.path.join(folder, ".env.example"), os.path.join(folder, ".env.sample")):
        if os.path.isfile(cand) and cand != path:
            ref = cand
            break
    else:
        print("dotenv: no example file next to %s." % path, file=stderr)
        return 1
    want = [k for k, _ in _read(ref)]
    have = [k for k, _ in items]
    missing = [k for k in want if k not in have]
    extra = [k for k in have if k not in want]
    empty = [k for k, v in items if k in want and not v]
    for k in missing:
        print("missing  %s" % k, file=stdout)
    for k in empty:
        print("empty    %s" % k, file=stdout)
    for k in extra:
        print("extra    %s" % k, file=stdout)
    if not (missing or empty or extra):
        print("%s matches %s." % (path, os.path.basename(ref)), file=stdout)
    return 1 if missing else 0


BUILTINS = {"dotenv": builtin_dotenv}
