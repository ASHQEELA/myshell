"""Tasks and notes for the notes program and the notes command, kept in ~/.myshell/notes.json."""
from __future__ import annotations

import json
import os
import time
from typing import Any, Dict, List


class NotesError(Exception):
    """An error with a message that is fit to show to the person."""


def store_path() -> str:
    return os.path.join(os.path.expanduser("~"), ".myshell", "notes.json")


def _now() -> str:
    return time.strftime("%Y-%m-%d %H:%M")


def load() -> List[Dict[str, Any]]:
    try:
        with open(store_path(), encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return []
    out: List[Dict[str, Any]] = []
    for r in data.get("items", []) if isinstance(data, dict) else []:
        if isinstance(r, dict) and isinstance(r.get("id"), int):
            out.append({"id": r["id"], "kind": "note" if r.get("kind") == "note" else "task",
                        "title": str(r.get("title", "")), "body": str(r.get("body", "")),
                        "done": bool(r.get("done", False)), "created": str(r.get("created", "")),
                        "updated": str(r.get("updated", ""))})
    return out


def _write(items: List[Dict[str, Any]]) -> None:
    path = store_path()
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8", newline="\n") as f:
            json.dump({"items": items}, f, indent=2, ensure_ascii=False)
        os.replace(tmp, path)
    except OSError as e:
        raise NotesError("Could not save the notes: %s" % (e.strerror or e))


def _find(items: List[Dict[str, Any]], nid: int) -> Dict[str, Any]:
    for it in items:
        if it["id"] == nid:
            return it
    raise NotesError("There is no item number %d." % nid)


def add(kind: str, title: str, body: str = "") -> Dict[str, Any]:
    title = (title or "").strip()
    if not title:
        raise NotesError("Write something first.")
    items = load()
    nid = max((i["id"] for i in items), default=0) + 1
    item = {"id": nid, "kind": "note" if kind == "note" else "task", "title": title, "body": body or "",
            "done": False, "created": _now(), "updated": _now()}
    items.append(item)
    _write(items)
    return item


def update(nid: int, fields: Dict[str, Any]) -> Dict[str, Any]:
    items = load()
    it = _find(items, nid)
    if "title" in fields:
        t = str(fields["title"]).strip()
        if not t:
            raise NotesError("The title cannot be empty.")
        it["title"] = t
    if "body" in fields:
        it["body"] = str(fields["body"])
    if "done" in fields:
        it["done"] = bool(fields["done"])
    if "kind" in fields:
        it["kind"] = "note" if fields["kind"] == "note" else "task"
    it["updated"] = _now()
    _write(items)
    return it


def delete(nid: int) -> List[Dict[str, Any]]:
    items = load()
    _find(items, nid)
    items = [i for i in items if i["id"] != nid]
    _write(items)
    return items


def clear_done() -> int:
    items = load()
    keep = [i for i in items if not (i["kind"] == "task" and i["done"])]
    _write(keep)
    return len(items) - len(keep)
