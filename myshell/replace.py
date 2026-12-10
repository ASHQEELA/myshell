"""The replace command: change text in many files, with a preview first."""
from __future__ import annotations

import fnmatch
import os
import re
from typing import List, Optional, TextIO, Tuple

USAGE = """usage: replace [options] OLD NEW [PATH...]
  Shows every change and writes nothing. Add --apply to write the files.
options:
  --apply        write the changes
  -r, --regex    OLD is a regular expression. NEW may use \\1 style groups
  -i             ignore case
  -w             whole words only
  -g GLOB        only files that match, such as '*.py'. Can repeat
  --hidden       also look inside hidden folders
Skipped: .git, node_modules, __pycache__, binary files."""

SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", ".mypy_cache", ".pytest_cache", ".tox"}
MAX_BYTES = 5 * 1024 * 1024


def _files(paths: List[str], globs: List[str], hidden: bool):
    for p in paths:
        if os.path.isfile(p):
            yield p
            continue
        for root, dirs, names in os.walk(p):
            dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS and (hidden or not d.startswith(".")))
            for n in sorted(names):
                if globs and not any(fnmatch.fnmatch(n, g) for g in globs):
                    continue
                if not hidden and n.startswith("."):
                    continue
                yield os.path.join(root, n)


def _read(path: str) -> Optional[Tuple[str, str]]:
    try:
        if os.path.getsize(path) > MAX_BYTES:
            return None
        raw = open(path, "rb").read()
    except OSError:
        return None
    if b"\0" in raw[:4096]:
        return None
    try:
        return raw.decode("utf-8"), "utf-8"
    except UnicodeDecodeError:
        return None


def builtin_replace(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    apply = regex = icase = word = hidden = False
    globs: List[str] = []
    pos: List[str] = []
    i = 0
    while i < len(args):
        a = args[i]
        if a in ("-h", "--help"):
            print(USAGE, file=stdout)
            return 0
        if a == "--apply":
            apply = True
        elif a in ("-r", "--regex"):
            regex = True
        elif a == "-i":
            icase = True
        elif a == "-w":
            word = True
        elif a == "--hidden":
            hidden = True
        elif a == "-g" and i + 1 < len(args):
            globs.append(args[i + 1])
            i += 1
        elif a == "--":
            pos.extend(args[i + 1:])
            break
        else:
            pos.append(a)
        i += 1
    if len(pos) < 2:
        print(USAGE, file=stderr)
        return 2
    old, new, paths = pos[0], pos[1], pos[2:] or ["."]
    if not old:
        print("replace: OLD cannot be empty.", file=stderr)
        return 2
    pat = old if regex else re.escape(old)
    if word:
        pat = r"\b(?:%s)\b" % pat
    try:
        rx = re.compile(pat, re.I if icase else 0)
        if regex:
            rx.sub(new, "")
    except (re.error, IndexError) as e:
        print("replace: bad pattern or replacement: %s" % e, file=stderr)
        return 2
    repl = new if regex else (lambda m: new)
    changed = total = 0
    for path in _files(paths, globs, hidden):
        got = _read(path)
        if got is None:
            continue
        text, enc = got
        count = len(rx.findall(text))
        if not count:
            continue
        changed += 1
        total += count
        print("%s  (%d)" % (path, count), file=stdout)
        shown = 0
        for n, line in enumerate(text.split("\n"), 1):
            if rx.search(line):
                if shown < 5:
                    print("  %d- %s" % (n, line.strip()[:110]), file=stdout)
                    print("  %d+ %s" % (n, rx.sub(repl, line).strip()[:110]), file=stdout)
                shown += 1
        if shown > 5:
            print("  ... %d more lines" % (shown - 5), file=stdout)
        if apply:
            try:
                with open(path, "w", encoding=enc, newline="") as f:
                    f.write(rx.sub(repl, text))
            except OSError as e:
                print("replace: %s: %s" % (path, e.strerror or e), file=stderr)
                return 1
    if not changed:
        print("No matches.", file=stdout)
        return 1
    print("%s %d change%s in %d file%s.%s" % ("Wrote" if apply else "Found", total, "" if total == 1 else "s", changed, "" if changed == 1 else "s", "" if apply else " Add --apply to write them."), file=stdout)
    return 0


BUILTINS = {"replace": builtin_replace}
