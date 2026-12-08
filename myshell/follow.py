"""tail and watch, the same on every system.

  tail [-n N] [-f|-F] [FILE...]      the last lines of files, and new lines as they come with -f
  watch [-n SECONDS] [-d] [-t] COMMAND...   run a command again and again and show the latest output

In the full-screen app, `tail -f FILE` and `watch COMMAND` open a live viewer instead.
"""
from __future__ import annotations

import os
import subprocess
import sys
import time
from typing import List, Optional, TextIO

from .state import ShellState

_sleep = time.sleep  # tests replace this so nothing waits


def last_lines(path: str, n: int) -> List[bytes]:
    """The last n lines of a file, read from the end."""
    if n <= 0:
        return []
    with open(path, "rb") as f:
        f.seek(0, os.SEEK_END)
        end = f.tell()
        block, data, pos = 8192, b"", end
        while pos > 0 and data.count(b"\n") <= n:
            step = min(block, pos)
            pos -= step
            f.seek(pos)
            data = f.read(step) + data
    lines = data.split(b"\n")
    if lines and lines[-1] == b"":
        lines.pop()
    return lines[-n:]


def _emit(stdout: TextIO, raw: bytes) -> None:
    stdout.write(raw.decode("utf-8", errors="replace"))
    stdout.flush()


def _parse_tail(args: List[str]):
    n, follow, retry, files = 10, False, False, []
    it = iter(args)
    for a in it:
        if a == "-n" or a == "--lines":
            try:
                n = int(next(it).lstrip("+"))
            except (StopIteration, ValueError):
                raise ValueError("-n needs a number")
        elif a.startswith("-n") and a[2:].lstrip("+").isdigit():
            n = int(a[2:].lstrip("+"))
        elif a.startswith("-") and a[1:].isdigit():
            n = int(a[1:])
        elif a in ("-f", "--follow"):
            follow = True
        elif a in ("-F", "--follow=name"):
            follow = retry = True
        elif a == "--":
            files.extend(it)
        elif a.startswith("-") and a != "-":
            raise ValueError("unknown option %s" % a)
        else:
            files.append(a)
    return n, follow, retry, files


def builtin_tail(state: ShellState, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    try:
        n, follow, retry, files = _parse_tail(args)
    except ValueError as e:
        print("tail: %s" % e, file=stderr)
        return 2
    if not files or files == ["-"]:
        data = (state.stdin if getattr(state, "stdin", None) else sys.stdin).read()
        for line in data.splitlines()[-n:] if n > 0 else []:
            print(line, file=stdout)
        return 0
    status = 0
    opened = []
    for i, name in enumerate(files):
        path = name
        try:
            lines = last_lines(path, n)
            size = os.path.getsize(path)
        except OSError as e:
            print("tail: cannot open '%s': %s" % (name, e.strerror), file=stderr)
            status = 1
            if not retry:
                continue
            lines, size = [], 0
        if len(files) > 1:
            print(("\n" if i else "") + "==> %s <==" % name, file=stdout)
        for ln in lines:
            _emit(stdout, ln + b"\n")
        opened.append({"name": name, "path": path, "pos": size, "ino": _ino(path)})
    if follow:
        return _follow(opened, retry, stdout, stderr, status, len(files) > 1)
    return status


def _ino(path: str) -> Optional[int]:
    try:
        return os.stat(path).st_ino
    except OSError:
        return None


def _follow(items, retry: bool, stdout: TextIO, stderr: TextIO, status: int, headers: bool,
            max_polls: Optional[int] = None) -> int:
    last = None
    polls = 0
    try:
        while max_polls is None or polls < max_polls:
            polls += 1
            for it in items:
                try:
                    st = os.stat(it["path"])
                except OSError:
                    continue
                if retry and it["ino"] is not None and st.st_ino != it["ino"]:
                    it["pos"], it["ino"] = 0, st.st_ino  # the file was replaced (log rotation)
                elif it["ino"] is None:
                    it["pos"], it["ino"] = 0, st.st_ino
                if st.st_size < it["pos"]:
                    it["pos"] = 0  # the file was cut short
                    print("tail: %s: file truncated" % it["name"], file=stderr)
                if st.st_size > it["pos"]:
                    with open(it["path"], "rb") as f:
                        f.seek(it["pos"])
                        data = f.read()
                    it["pos"] += len(data)
                    if headers and last is not it["name"]:
                        print("\n==> %s <==" % it["name"], file=stdout)
                        last = it["name"]
                    _emit(stdout, data)
            _sleep(0.25)
    except KeyboardInterrupt:
        return status
    return status


# ---------------------------------------------------------------- watch

def run_once(command: str, cwd: Optional[str] = None) -> str:
    """Run a command line in a fresh myshell and return its output."""
    env = dict(os.environ)
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    env["PYTHONPATH"] = root + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")  # a clone runs without install
    p = subprocess.run([sys.executable, "-m", "myshell", "--norc", "-c", command], cwd=cwd, env=env,
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL)
    return p.stdout.decode("utf-8", errors="replace")


def changed_lines(old: List[str], new: List[str]) -> List[bool]:
    return [i >= len(old) or old[i] != line for i, line in enumerate(new)]


def builtin_watch(state: ShellState, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    secs, diff, header, count, rest = 2.0, False, True, None, []
    it = iter(args)
    for a in it:
        if rest:
            rest.append(a)
        elif a in ("-n", "--interval"):
            try:
                secs = max(0.1, float(next(it)))
            except (StopIteration, ValueError):
                print("watch: -n needs a number of seconds.", file=stderr)
                return 2
        elif a in ("-d", "--differences"):
            diff = True
        elif a in ("-t", "--no-title"):
            header = False
        elif a == "--count":
            try:
                count = int(next(it))
            except (StopIteration, ValueError):
                print("watch: --count needs a number.", file=stderr)
                return 2
        elif a.startswith("-") and len(a) > 1:
            print("watch: unknown option %s" % a, file=stderr)
            return 2
        else:
            rest.append(a)
    if not rest:
        print("usage: watch [-n SECONDS] [-d] [-t] COMMAND...", file=stderr)
        return 2
    command = " ".join(rest)
    tty = bool(getattr(stdout, "isatty", lambda: False)())
    prev: List[str] = []
    runs = 0
    try:
        while count is None or runs < count:
            lines = run_once(command).rstrip("\n").split("\n")
            if tty:
                stdout.write("\x1b[H\x1b[2J")
            if header:
                print("Every %.1fs: %s    %s" % (secs, command, time.strftime("%H:%M:%S")), file=stdout)
                print(file=stdout)
            marks = changed_lines(prev, lines) if diff and runs else [False] * len(lines)
            for line, mark in zip(lines, marks):
                print(("\x1b[7m%s\x1b[0m" % line) if mark and tty else line, file=stdout)
            stdout.flush()
            prev = lines
            runs += 1
            if count is None or runs < count:
                _sleep(secs)
    except KeyboardInterrupt:
        return 130
    return 0


BUILTINS = {"tail": builtin_tail, "watch": builtin_watch}
