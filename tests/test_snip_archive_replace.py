import io
import os
import tarfile
import zipfile

import pytest

from myshell import archive, replace, snippets


def call(fn, state, *args):
    out, err = io.StringIO(), io.StringIO()
    code = fn(state, [str(a) for a in args], out, err)
    return code, out.getvalue(), err.getvalue()


class St:
    def __init__(self):
        self.ran = []

    def execute(self, line, more=None):
        self.ran.append(line)
        return 0


@pytest.fixture
def home(tmp_path, monkeypatch):
    h = tmp_path / "home"
    h.mkdir()
    monkeypatch.setenv("HOME", str(h))
    monkeypatch.setenv("USERPROFILE", str(h))
    work = tmp_path / "work"
    work.mkdir()
    monkeypatch.chdir(work)
    return work


def test_snip_add_list_show_rm(home):
    st = St()
    assert call(snippets.builtin_snip, st)[1].startswith("No snippets")
    assert call(snippets.builtin_snip, st, "add", "up", "git", "pull", "{remote}")[1].strip() == "Saved up"
    assert call(snippets.builtin_snip, st, "add", "up", "git", "pull")[1].strip() == "Replaced up"
    assert "git pull" in call(snippets.builtin_snip, st)[1]
    assert call(snippets.builtin_snip, st, "show", "up")[1].strip() == "git pull"
    assert call(snippets.builtin_snip, st, "rm", "up")[1].strip() == "Removed up"
    assert call(snippets.builtin_snip, st, "show", "up")[0] == 1
    code, _, err = call(snippets.builtin_snip, st, "add", "run", "x")
    assert code == 2 and "not a good name" in err
    assert call(snippets.builtin_snip, st, "add", "a")[0] == 2


def test_snip_slots_and_run(home):
    st = St()
    call(snippets.builtin_snip, st, "add", "cp2", "cp {src} {dst}")
    assert call(snippets.builtin_snip, st, "cp2", "a.txt", "b.txt")[0] == 0 and st.ran[-1] == "cp a.txt b.txt"
    call(snippets.builtin_snip, st, "run", "cp2", "dst=z", "a")
    assert st.ran[-1] == "cp a z"
    code, _, err = call(snippets.builtin_snip, st, "cp2", "a")
    assert code == 2 and "{dst}" in err
    call(snippets.builtin_snip, st, "add", "ls2", "ls -l")
    call(snippets.builtin_snip, st, "ls2", "my dir")
    assert st.ran[-1] == "ls -l 'my dir'"
    code, _, err = call(snippets.builtin_snip, st, "cp")
    assert code == 1 and "cp2" in err


def test_zip_unzip_roundtrip_and_safety(home):
    (home / "d").mkdir()
    (home / "d" / "a.txt").write_text("hi")
    (home / "b.txt").write_text("yo")
    assert call(archive.builtin_zip, None, "-q", "out", "d", "b.txt")[0] == 0
    names = zipfile.ZipFile("out.zip").namelist()
    assert "d/a.txt" in names and "b.txt" in names and "d/" in names
    assert "2 entries" not in call(archive.builtin_unzip, None, "-l", "out.zip")[1]
    code, out, _ = call(archive.builtin_unzip, None, "-q", "-d", "x", "out.zip")
    assert code == 0 and (home / "x" / "d" / "a.txt").read_text() == "hi"
    assert call(archive.builtin_zip, None, "o2", "nope")[0] == 1
    assert call(archive.builtin_unzip, None, "missing.zip")[0] == 1
    with zipfile.ZipFile("evil.zip", "w") as z:
        z.writestr("../evil.txt", "x")
    code, _, err = call(archive.builtin_unzip, None, "-d", "y", "evil.zip")
    assert code == 1 and "leave the target" in err and not (home / "evil.txt").exists()


def test_tar_roundtrip_and_guessing(home):
    (home / "d").mkdir()
    (home / "d" / "a.txt").write_text("hi")
    assert call(archive.builtin_tar, None, "-czf", "o.tar.gz", "d")[0] == 0
    assert call(archive.builtin_tar, None, "-tf", "o.tar.gz")[1].split() == ["d", "d/a.txt"]
    os.makedirs("x")
    assert call(archive.builtin_tar, None, "-xzf", "o.tar.gz", "-C", "x")[0] == 0
    assert (home / "x" / "d" / "a.txt").read_text() == "hi"
    assert call(archive.builtin_tar, None, "-cf", "o.tar", "-C", "d", "a.txt")[0] == 0
    assert tarfile.open("o.tar").getnames() == ["a.txt"]
    assert call(archive.builtin_tar, None, "-cf", "z.tar", "gone")[0] == 1
    assert call(archive.builtin_tar, None, "-c")[0] == 2
    assert call(archive.builtin_tar, None, "-q", "-f", "a")[0] == 2


def test_replace_preview_apply_regex(home):
    (home / "a.py").write_text("foo = 1\nbar = foo + foo\n")
    (home / "b.txt").write_text("foo\n")
    (home / "bin.dat").write_bytes(b"foo\0foo")
    (home / "sub").mkdir()
    (home / "sub" / "c.py").write_text("Foo\n")
    code, out, _ = call(replace.builtin_replace, None, "foo", "baz")
    assert code == 0 and "Found 4 changes in 2 files. Add --apply" in out
    assert (home / "a.py").read_text().startswith("foo")
    code, out, _ = call(replace.builtin_replace, None, "foo", "baz", "-g", "*.py", "--apply")
    assert "Wrote 3 changes in 1 file." in out
    assert (home / "a.py").read_text() == "baz = 1\nbar = baz + baz\n" and (home / "b.txt").read_text() == "foo\n"
    assert (home / "bin.dat").read_bytes() == b"foo\0foo"
    call(replace.builtin_replace, None, "foo", "X", "-i", "--apply", "sub")
    assert (home / "sub" / "c.py").read_text() == "X\n"
    (home / "r.txt").write_text("v1 v22\n")
    call(replace.builtin_replace, None, r"v(\d+)", r"ver\1", "-r", "--apply", "r.txt")
    assert (home / "r.txt").read_text() == "ver1 ver22\n"
    (home / "w.txt").write_text("cat concat\n")
    call(replace.builtin_replace, None, "cat", "dog", "-w", "--apply", "w.txt")
    assert (home / "w.txt").read_text() == "dog concat\n"


def test_replace_errors(home):
    assert call(replace.builtin_replace, None, "a")[0] == 2
    assert call(replace.builtin_replace, None, "(", "x", "-r")[0] == 2
    assert call(replace.builtin_replace, None, "", "x")[0] == 2
    assert call(replace.builtin_replace, None, "zzz", "y")[0] == 1
