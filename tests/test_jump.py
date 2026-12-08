import io
import os

import pytest

from myshell import diskuse, jump
from myshell.builtins import BUILTINS


@pytest.fixture
def db(tmp_path, monkeypatch):
    path = tmp_path / "jump.json"
    monkeypatch.setattr(jump, "store_path", lambda: str(path))
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    monkeypatch.setenv("USERPROFILE", str(tmp_path / "home"))
    old = os.getcwd()
    yield tmp_path
    os.chdir(old)


def z(*args):
    out, err = io.StringIO(), io.StringIO()
    code = jump.builtin_z(None, list(args), out, err)
    return code, out.getvalue(), err.getvalue()


def mk(base, *names):
    paths = []
    for n in names:
        p = base / n
        p.mkdir(parents=True, exist_ok=True)
        paths.append(str(p))
    return paths


def test_cd_records_and_z_jumps(db):
    a, b = mk(db, "projects/webapp", "projects/api")
    for p in (a, a, b):
        BUILTINS["cd"](None, [p], io.StringIO(), io.StringIO())
    BUILTINS["cd"](None, [str(db)], io.StringIO(), io.StringIO())
    code, out, _ = z("web")
    assert code == 0 and os.path.samefile(os.getcwd(), a)
    code, out, _ = z("api")
    assert code == 0 and os.path.samefile(os.getcwd(), b) and out.strip().endswith("api")


def test_frecency_prefers_frequent_and_recent():
    now = 1_000_000.0
    d = {"/x/old": {"rank": 50, "last": now - 90 * 86400}, "/x/new": {"rank": 5, "last": now - 60}}
    assert jump.matches(d, ["x"], now)[0][1] == "/x/new"
    d = {"/x/a": {"rank": 5, "last": now}, "/x/b": {"rank": 9, "last": now}}
    assert jump.matches(d, ["x"], now)[0][1] == "/x/b"


def test_words_in_order_and_last_word_names_folder():
    now = 1.0
    d = {"/home/me/web/api": {"rank": 1, "last": now}, "/home/me/api/web": {"rank": 1, "last": now}}
    assert [p for _, p in jump.matches(d, ["web", "api"], now)] == ["/home/me/web/api"]
    assert jump.matches(d, ["web"], now)[0][1] == "/home/me/api/web"


def test_no_match_and_exclude_current(db):
    code, _, err = z("nothing")
    assert code == 1 and "no folder matches" in err
    (a,) = mk(db, "solo")
    jump.record(a)
    os.chdir(a)
    assert z("solo")[0] == 1  # already here


def test_direct_path(db):
    (a,) = mk(db, "plain")
    code, out, _ = z(a)
    assert code == 0 and os.path.samefile(os.getcwd(), a)


def test_forget_and_clean(db):
    a, b = mk(db, "keep", "drop")
    jump.record(a)
    jump.record(b)
    assert z("-x", b)[0] == 0
    assert b not in jump.load()
    import shutil
    shutil.rmtree(a)
    code, out, _ = z("-c")
    assert "Forgot 1 folder." in out and jump.load() == {}


def test_gone_folder_is_dropped_on_jump(db):
    (a,) = mk(db, "temp")
    jump.record(a)
    os.rmdir(a)
    assert z("temp")[0] == 1
    assert jump.load() == {}


def test_list_and_help(db):
    (a,) = mk(db, "listed")
    jump.record(a)
    code, out, _ = z("-l", "list")
    assert code == 0 and a in out
    assert "usage" in z("--help")[1]
    assert z("-q")[0] == 2


def test_aging_keeps_total_bounded(db):
    d = {"/p%d" % i: {"rank": 100.0, "last": 1.0} for i in range(95)}
    jump.save(d)
    (a,) = mk(db, "new")
    jump.record(a)
    assert sum(v["rank"] for v in jump.load().values()) < 9000 * 1.05


def test_corrupt_store_is_ignored(db):
    open(jump.store_path(), "w").write("{not json")
    assert jump.load() == {}
    (a,) = mk(db, "fine")
    jump.record(a)
    assert a in jump.load()


# ---- disk

def test_disk_scan_orders_by_size(tmp_path):
    (tmp_path / "big").mkdir()
    (tmp_path / "big" / "f").write_bytes(b"x" * 200_000)
    (tmp_path / "small.txt").write_bytes(b"y" * 10)
    entries = diskuse.scan(str(tmp_path))
    assert entries[0][0] == "big" and entries[0][2] is True
    assert entries[0][1] >= 200_000 and entries[-1][0] == "small.txt"


def test_disk_counts_hard_links_once(tmp_path):
    if not hasattr(os, "link") or os.name == "nt":
        pytest.skip("directory scans on Windows do not report link counts")
    f = tmp_path / "a"
    f.write_bytes(b"z" * 100_000)
    try:
        os.link(f, tmp_path / "b")
    except OSError:
        pytest.skip("cannot link here")
    total = sum(s for _, s, _ in diskuse.scan(str(tmp_path)))
    assert total < 150_000


def test_disk_command(tmp_path):
    (tmp_path / "d").mkdir()
    (tmp_path / "d" / "f").write_bytes(b"x" * 5000)
    out, err = io.StringIO(), io.StringIO()
    assert diskuse.builtin_disk(None, [str(tmp_path), "-n", "1"], out, err) == 0
    assert "d/" in out.getvalue() and "100%" in out.getvalue()
    assert diskuse.builtin_disk(None, [str(tmp_path / "nope")], out, err) == 1
    assert "disk:" in err.getvalue()


def test_human():
    assert diskuse.human(512) == "512B" and diskuse.human(2048) == "2.0K" and diskuse.human(5 * 1024 ** 3) == "5.0G"
