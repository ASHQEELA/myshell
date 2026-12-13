"""Run one command line with its output captured, for the full-screen app."""
import io
import os
import sys
from typing import Tuple

from .errors import ShellError
from .state import ShellState


def run_captured(state: ShellState, line: str) -> Tuple[str, int]:
    """Run one line in this shell and return (everything it printed, exit status).
    File descriptors 1 and 2 point at a temp file while it runs, so child programs are caught too."""
    import tempfile
    sink = tempfile.TemporaryFile(mode="w+b")
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.flush()
        except Exception:
            pass
    keep_in = os.name != "nt"  # on Windows the screen reads the console handle, so leave stdin alone
    saved = {fd: os.dup(fd) for fd in ((0, 1, 2) if keep_in else (1, 2))}
    old = (sys.stdout, sys.stderr, sys.stdin)
    writer = io.TextIOWrapper(os.fdopen(os.dup(sink.fileno()), "wb"), encoding="utf-8",
                              errors="replace", line_buffering=True, newline="\n")
    null = open(os.devnull)
    status = 0
    try:
        os.dup2(sink.fileno(), 1)
        os.dup2(sink.fileno(), 2)
        if keep_in:
            os.dup2(null.fileno(), 0)
        sys.stdout = sys.stderr = writer
        sys.stdin = null
        try:
            state.execute(line)
            status = state.last_status
        except ShellError as e:
            print(e)
            status = state.last_status = 2
        except KeyboardInterrupt:
            print("^C")
            status = 130
    finally:
        try:
            writer.flush()
        except Exception:
            pass
        sys.stdout, sys.stderr, sys.stdin = old
        for fd, copy in saved.items():
            os.dup2(copy, fd)
            os.close(copy)
        null.close()
        sink.seek(0)
        data = sink.read().decode("utf-8", errors="replace")
        writer.close()
        sink.close()
    return data, status
