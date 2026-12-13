"""Folder listing for the files panel: what kind each entry is and how it is colored."""
import os
from typing import List, Tuple


CODE = {".js", ".ts", ".tsx", ".jsx", ".go", ".rs", ".c", ".h", ".cpp", ".java", ".sh", ".php",
        ".rb", ".css", ".html", ".vue", ".msh", ".sql"}
TEXT = {".md", ".txt", ".rst", ".toml", ".ini", ".cfg", ".yml", ".yaml", ".log"}
DATA = {".json", ".csv", ".xml", ".db", ".sqlite"}
IMAGE = {".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".ico", ".bmp"}
ARCHIVE = {".zip", ".tar", ".gz", ".tgz", ".7z", ".whl", ".bz2"}


def kind_of(path: str, is_dir: bool) -> str:
    if is_dir:
        return "dir"
    ext = os.path.splitext(path)[1].lower()
    if ext == ".py":
        return "py"
    for name, group in (("code", CODE), ("text", TEXT), ("data", DATA), ("image", IMAGE),
                        ("archive", ARCHIVE)):
        if ext in group:
            return name
    if os.name != "nt" and os.access(path, os.X_OK):
        return "exec"
    return "file"


KIND_STYLE = {"dir": "class:dir", "py": "class:success", "code": "class:info", "text": "class:text",
              "data": "class:warn", "image": "class:info", "archive": "class:warn",
              "exec": "class:success", "file": "class:muted", "up": "class:muted"}


def list_dir(path: str, hidden: bool) -> List[Tuple[str, str, int]]:
    """(name, kind, size) for the folder: parent link, folders, then files."""
    rows = []
    try:
        names = os.listdir(path)
    except OSError:
        names = []
    dirs, files = [], []
    for name in sorted(names, key=str.lower):
        if not hidden and name.startswith("."):
            continue
        full = os.path.join(path, name)
        is_dir = os.path.isdir(full)
        size = 0
        if not is_dir:
            try:
                size = os.path.getsize(full)
            except OSError:
                pass
        (dirs if is_dir else files).append((name + ("/" if is_dir else ""), kind_of(full, is_dir), size))
    if os.path.dirname(os.path.abspath(path)) != os.path.abspath(path):
        rows.append(("..", "up", 0))
    return rows + dirs + files
