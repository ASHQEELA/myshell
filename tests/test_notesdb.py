import io

import pytest

from myshell import apps, notesdb


@pytest.fixture(autouse=True)
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))


def test_add_update_delete():
    a = notesdb.add("task", " buy milk ")
    b = notesdb.add("note", "Ideas", "one\ntwo")
    assert (a["id"], b["id"]) == (1, 2) and a["title"] == "buy milk" and b["kind"] == "note"
    notesdb.update(1, {"done": True})
    assert notesdb.load()[0]["done"] is True
    notesdb.update(2, {"title": "Plans", "body": "x"})
    assert notesdb.load()[1]["title"] == "Plans"
    assert [i["id"] for i in notesdb.delete(1)] == [2]
    assert notesdb.add("task", "next")["id"] == 3


def test_errors():
    with pytest.raises(notesdb.NotesError):
        notesdb.add("task", "   ")
    with pytest.raises(notesdb.NotesError, match="no item number 9"):
        notesdb.update(9, {})
    notesdb.add("task", "x")
    with pytest.raises(notesdb.NotesError):
        notesdb.update(1, {"title": ""})


def test_broken_file_reads_as_empty():
    import os
    os.makedirs(os.path.dirname(notesdb.store_path()))
    open(notesdb.store_path(), "w").write("{oops")
    assert notesdb.load() == []
    assert notesdb.add("task", "ok")["id"] == 1


def test_clear_done_keeps_notes():
    notesdb.add("task", "a")
    notesdb.add("task", "b")
    notesdb.add("note", "n")
    notesdb.update(1, {"done": True})
    notesdb.update(3, {"done": True})
    assert notesdb.clear_done() == 1
    assert [i["title"] for i in notesdb.load()] == ["b", "n"]


def run(args):
    out, err = io.StringIO(), io.StringIO()
    return apps.builtin_notes(None, args, out, err), out.getvalue(), err.getvalue()


def test_notes_command():
    assert "Nothing yet" in run([])[1]
    assert run(["add", "buy", "milk"])[1].strip() == "Added 1"
    assert run(["note", "Ideas", "-m", "a b"])[1].strip() == "Added 2"
    assert "[ ] buy milk" in run([])[1]
    assert run(["done", "1"])[1].startswith("Ticked")
    assert "[x] buy milk" in run(["list"])[1]
    assert run(["show", "2"])[1].strip() == "Ideas\n\na b"
    assert run(["undo", "1"])[1].startswith("Unticked")
    assert run(["rm", "2"])[1].startswith("Deleted")
    assert run(["done", "x"])[0] == 2
    assert run(["rm", "9"])[0] == 1
    assert run(["bogus"])[0] == 2
