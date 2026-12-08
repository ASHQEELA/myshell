"""Disk usage: how much space each folder and file takes.

Used by the plain `disk` command. The full-screen disk program does the same work in TypeScript.
Sizes are the space on disk (blocks) where the system reports it, else the file length.
Symbolic links are not followed. Files linked twice count once.
"""
from __future__ import annotations

import os
import stat
import time
from typing import List, Optional, Set, TextIO, Tuple

Entry = Tuple[str, int, bool]  # name, bytes, is_dir


def human(n: int) -> str:
    v = float(n)
    for unit in ("B", "K", "M", "G", "T"):
        if v < 1024 or unit == "T":
            return ("%d%s" % (v, unit)) if unit == "B" else ("%.1f%s" % (v, unit))
        v /= 1024
    return "%dB" % n


def file_size(st: os.stat_result) -> int:
    blocks = getattr(st, "st_blocks", None)
    return blocks * 512 if blocks is not None else st.st_size


def tree_size(path: str, seen: Set[Tuple[int, int]], deadline: Optional[float] = None) -> int:
    """Total size of everything under path. Unreadable parts count as zero."""
    total = 0
    stack = [path]
    while stack:
        if deadline is not None and time.time() > deadline:
            break
        d = stack.pop()
        try:
            it = list(os.scandir(d))
        except OSError:
            continue
        for e in it:
            try:
                st = e.stat(follow_symlinks=False)
            except OSError:
                continue
            if stat.S_ISDIR(st.st_mode):
                stack.append(e.path)
                total += file_size(st)
                continue
            if st.st_nlink > 1 and st.st_ino:
                key = (st.st_dev, st.st_ino)
                if key in seen:
                    continue
                seen.add(key)
            total += file_size(st)
    return total


def scan(path: str, deadline: Optional[float] = None) -> List[Entry]:
    """The entries of one folder with their sizes, biggest first."""
    seen: Set[Tuple[int, int]] = set()
    out: List[Entry] = []
    for e in os.scandir(path):
        try:
            st = e.stat(follow_symlinks=False)
        except OSError:
            continue
        if stat.S_ISDIR(st.st_mode):
            out.append((e.name, file_size(st) + tree_size(e.path, seen, deadline), True))
        else:
            if st.st_nlink > 1 and st.st_ino:
                key = (st.st_dev, st.st_ino)
                if key in seen:
                    continue
                seen.add(key)
            out.append((e.name, file_size(st), False))
    out.sort(key=lambda t: (-t[1], t[0].lower()))
    return out


def builtin_disk(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    limit, path = 15, "."
    it = iter(args)
    for a in it:
        if a in ("-h", "--help"):
            print("usage: disk [PATH] [-n COUNT]   show what takes space, biggest first. In the screen, disk opens a browser.", file=stdout)
            return 0
        if a == "-n":
            try:
                limit = max(1, int(next(it)))
            except (StopIteration, ValueError):
                print("disk: -n needs a number.", file=stderr)
                return 2
        else:
            path = a
    path = os.path.expanduser(path)
    try:
        entries = scan(path, deadline=time.time() + 60)
    except OSError as e:
        print("disk: %s: %s" % (path, e.strerror), file=stderr)
        return 1
    total = sum(s for _, s, _ in entries)
    print("%s  %s in %d items" % (os.path.abspath(path), human(total), len(entries)), file=stdout)
    width = max([len(human(s)) for _, s, _ in entries[:limit]] + [1])
    for name, size, is_dir in entries[:limit]:
        pct = int(100 * size / total) if total else 0
        print("%*s %3d%%  %s%s" % (width, human(size), pct, name, "/" if is_dir else ""), file=stdout)
    if len(entries) > limit:
        rest = sum(s for _, s, _ in entries[limit:])
        print("%*s       ... %d more" % (width, human(rest), len(entries) - limit), file=stdout)
    return 0


BUILTINS = {"disk": builtin_disk}
