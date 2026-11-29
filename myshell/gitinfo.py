"""Git facts for the screen's Git panel. Every call runs the git program in the current folder."""
import os
import subprocess
from typing import Any, Dict, List, Optional

LIMIT = 400  # lines of diff kept


def _run(args: List[str], cwd: Optional[str] = None, timeout: float = 15.0) -> subprocess.CompletedProcess:
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    return subprocess.run(["git", "-c", "color.ui=never", "-c", "core.quotepath=off"] + args,
                          cwd=cwd or os.getcwd(), capture_output=True, text=True, errors="replace",
                          timeout=timeout, creationflags=flags)


def parse_status(text: str) -> Dict[str, Any]:
    """Parse `git status --porcelain=v1 -b`. Each file has x (staged) and y (working tree) letters."""
    branch, ahead, behind, files = "", 0, 0, []  # type: str, int, int, List[Dict[str, str]]
    for line in text.splitlines():
        if line.startswith("## "):
            head = line[3:]
            info = ""
            if " [" in head:
                head, info = head.split(" [", 1)
            branch = head.split("...")[0]
            if branch.startswith("No commits yet on "):
                branch = branch[len("No commits yet on "):]
            for part in info.rstrip("]").split(", "):
                if part.startswith("ahead "):
                    ahead = int(part[6:])
                elif part.startswith("behind "):
                    behind = int(part[7:])
        elif len(line) > 3:
            path = line[3:]
            if " -> " in path:
                path = path.split(" -> ", 1)[1]
            files.append({"path": path.strip('"'), "x": line[0], "y": line[1]})
    return {"branch": branch, "ahead": ahead, "behind": behind, "files": files}


def status() -> Dict[str, Any]:
    try:
        res = _run(["status", "--porcelain=v1", "-b", "-uall"])
    except (OSError, subprocess.SubprocessError):
        return {"repo": False, "error": "git is not installed"}
    if res.returncode != 0:
        return {"repo": False, "error": "not a git folder"}
    out = parse_status(res.stdout)
    out["repo"] = True
    try:
        top = _run(["rev-parse", "--show-toplevel"]).stdout.strip()
        out["root"] = top
    except (OSError, subprocess.SubprocessError):
        out["root"] = ""
    return out


def diff(path: str, staged: bool = False, untracked: bool = False) -> Dict[str, Any]:
    args = ["diff", "--no-ext-diff"]
    if staged:
        args.append("--cached")
    args += ["--", path]
    if untracked:  # a new file has no diff, so show its content as added lines
        args = ["diff", "--no-index", "--no-ext-diff", "--", os.devnull, path]
    try:
        res = _run(args)
    except (OSError, subprocess.SubprocessError) as e:
        return {"lines": [f"error: {e}"], "truncated": False}
    lines = res.stdout.splitlines()
    return {"lines": lines[:LIMIT], "truncated": len(lines) > LIMIT}


def stage(path: str, on: bool) -> Dict[str, Any]:
    if path == "*":
        args = ["add", "-A"] if on else ["reset", "-q"]
    elif on:
        args = ["add", "--", path]
    else:
        args = ["reset", "-q", "--", path]
    res = _run(args)
    return {"ok": res.returncode == 0, "error": res.stderr.strip()}


def branches() -> List[str]:
    try:
        res = _run(["branch", "--format=%(refname:short)"])
    except (OSError, subprocess.SubprocessError):
        return []
    return [b for b in res.stdout.splitlines() if b.strip()]
