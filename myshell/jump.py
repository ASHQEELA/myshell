"""The z command: jump to a folder you have used before.

myshell notes each folder you enter with cd or z. Folders you use often and lately rank higher.
`z web` goes to the best folder whose path contains "web". The list lives in ~/.myshell/jump.json.
"""
from __future__ import annotations

import json
import os
import time
from typing import Dict, List, Optional, TextIO, Tuple

USAGE = """usage:
  z WORDS...      jump to the best folder whose path holds every word. The last word should match the folder name
  z PATH          go to a folder you name, and remember it
  z               list the top folders
  z -l [WORDS...] list matches with their scores
  z -x [PATH]     forget a folder (default: the current one)
  z -c            forget folders that no longer exist
  z -             go back to the last folder"""

MAX_TOTAL = 9000.0
MAX_ENTRIES = 1000


def store_path() -> str:
    return os.path.join(os.path.expanduser("~"), ".myshell", "jump.json")


def load() -> Dict[str, Dict[str, float]]:
    try:
        with open(store_path(), encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return {}
    out: Dict[str, Dict[str, float]] = {}
    items = data.get("dirs", {}) if isinstance(data, dict) else {}
    for p, v in items.items() if isinstance(items, dict) else []:
        try:
            out[str(p)] = {"rank": float(v["rank"]), "last": float(v["last"])}
        except (KeyError, TypeError, ValueError):
            continue
    return out


def save(db: Dict[str, Dict[str, float]]) -> None:
    path = store_path()
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8", newline="\n") as f:
            json.dump({"dirs": db}, f, indent=1)
        os.replace(tmp, path)
    except OSError:
        pass  # the list is a convenience. A read-only home must not break cd


def _norm(path: str) -> str:
    return os.path.normpath(os.path.abspath(path))


def record(path: str, now: Optional[float] = None) -> None:
    """Called after a successful cd. Never raises."""
    try:
        path = _norm(path)
        if path == _norm(os.path.expanduser("~")) or os.path.dirname(path) == path:
            return  # home and the root are one keystroke away already
        now = time.time() if now is None else now
        db = load()
        e = db.setdefault(path, {"rank": 0.0, "last": now})
        e["rank"] += 1.0
        e["last"] = now
        total = sum(v["rank"] for v in db.values())
        if total > MAX_TOTAL:
            for k in list(db):
                db[k]["rank"] *= 0.9
                if db[k]["rank"] < 1.0:
                    del db[k]
        if len(db) > MAX_ENTRIES:
            for k, _ in sorted(db.items(), key=lambda kv: score(kv[1], now))[:len(db) - MAX_ENTRIES]:
                del db[k]
        save(db)
    except Exception:
        pass


def score(entry: Dict[str, float], now: float) -> float:
    age = max(0.0, now - entry["last"])
    if age < 3600:
        w = 4.0
    elif age < 86400:
        w = 2.0
    elif age < 7 * 86400:
        w = 0.5
    else:
        w = 0.25
    return entry["rank"] * w


def matches(db: Dict[str, Dict[str, float]], words: List[str], now: Optional[float] = None,
            exclude: str = "") -> List[Tuple[float, str]]:
    now = time.time() if now is None else now
    ws = [w.lower() for w in words]
    out: List[Tuple[float, str]] = []
    for path, e in db.items():
        if path == exclude:
            continue
        low = path.lower()
        pos, ok = 0, True
        for w in ws:  # the words must appear in order
            i = low.find(w, pos)
            if i < 0:
                ok = False
                break
            pos = i + len(w)
        if not ok:
            continue
        s = score(e, now)
        if ws and ws[-1] in os.path.basename(low):
            s *= 2.0  # the last word names the folder
        out.append((s, path))
    out.sort(key=lambda t: (-t[0], t[1]))
    return out


def builtin_z(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    from .builtins import builtin_cd
    if args and args[0] in ("-h", "--help"):
        print(USAGE, file=stdout)
        return 0
    if args == ["-"]:
        return builtin_cd(state, ["-"], stdout, stderr)
    db = load()
    try:
        here = _norm(os.getcwd())
    except OSError:
        here = ""
    if args and args[0] == "-c":
        gone = [p for p in db if not os.path.isdir(p)]
        for p in gone:
            del db[p]
        save(db)
        print("Forgot %d folder%s." % (len(gone), "" if len(gone) == 1 else "s"), file=stdout)
        return 0
    if args and args[0] == "-x":
        target = _norm(os.path.expanduser(args[1])) if len(args) > 1 else here
        if target in db:
            del db[target]
            save(db)
            print("Forgot %s." % target, file=stdout)
            return 0
        print("z: %s is not in the list." % target, file=stderr)
        return 1
    if not args or args[0] == "-l":
        words = args[1:] if args else []
        found = matches(db, words)
        if not found:
            print("z: no folders yet. Move around with cd and they will show up here." if not words else "z: no match for %s." % " ".join(words), file=stderr)
            return 1 if words else 0
        for s, p in found[:15 if not words else 30]:
            print("%7.1f  %s" % (s, p), file=stdout)
        return 0
    if args[0].startswith("-"):
        print("z: unknown option %s. Try z --help." % args[0], file=stderr)
        return 2
    if len(args) == 1:
        direct = os.path.expanduser(args[0])
        looks_like_path = args[0].startswith(("/", ".", "~")) or os.sep in args[0] or (os.altsep and os.altsep in args[0])
        if os.path.isdir(direct) and (looks_like_path or not matches(db, args, exclude=here)):
            code = builtin_cd(state, [args[0]], stdout, stderr)
            if code == 0:
                print(os.getcwd(), file=stdout)
            return code
    for s, p in matches(db, args, exclude=here):
        if os.path.isdir(p):
            code = builtin_cd(state, [p], stdout, stderr)
            if code == 0:
                print(os.getcwd(), file=stdout)
            return code
        db.pop(p, None)  # gone since last time
        save(db)
    print("z: no folder matches %s. Use cd to visit it once." % " ".join(args), file=stderr)
    return 1


BUILTINS = {"z": builtin_z}
