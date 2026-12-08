import io
import os


from myshell import follow


class St:
    def __init__(self, cwd=None):
        self.stdin = None


def tail(tmp, *args):
    out, err = io.StringIO(), io.StringIO()
    old = os.getcwd()
    os.chdir(tmp)
    try:
        code = follow.builtin_tail(St(), list(args), out, err)
    finally:
        os.chdir(old)
    return code, out.getvalue(), err.getvalue()


def test_last_lines_reads_from_the_end(tmp_path):
    f = tmp_path / "log"
    f.write_bytes(b"".join(b"line %d\n" % i for i in range(1, 2001)))
    assert follow.last_lines(str(f), 3) == [b"line 1998", b"line 1999", b"line 2000"]
    assert len(follow.last_lines(str(f), 5000)) == 2000
    assert follow.last_lines(str(f), 0) == []


def test_tail_options(tmp_path):
    (tmp_path / "a").write_bytes(b"1\n2\n3\n4\n5\n")
    assert tail(tmp_path, "-n", "2", "a")[1] == "4\n5\n"
    assert tail(tmp_path, "-2", "a")[1] == "4\n5\n"
    assert tail(tmp_path, "-n3", "a")[1] == "3\n4\n5\n"
    assert tail(tmp_path, "a")[1] == "1\n2\n3\n4\n5\n"


def test_tail_no_trailing_newline_and_empty(tmp_path):
    (tmp_path / "a").write_bytes(b"x\ny")
    assert tail(tmp_path, "-n", "1", "a")[1] == "y\n"
    (tmp_path / "e").write_text("")
    assert tail(tmp_path, "e")[1] == ""


def test_tail_several_files_and_missing(tmp_path):
    (tmp_path / "a").write_bytes(b"A\n")
    (tmp_path / "b").write_bytes(b"B\n")
    code, out, _ = tail(tmp_path, "a", "b")
    assert "==> a <==" in out and "==> b <==" in out
    code, _, err = tail(tmp_path, "nope")
    assert code == 1 and "cannot open" in err
    assert tail(tmp_path, "-z", "a")[0] == 2


def test_follow_sees_new_text_and_truncation(tmp_path, monkeypatch):
    f = tmp_path / "log"
    f.write_bytes(b"one\n")
    out, err = io.StringIO(), io.StringIO()
    items = [{"name": "log", "path": str(f), "pos": 4, "ino": follow._ino(str(f))}]
    ticks = []

    def fake_sleep(_):
        ticks.append(1)
        if len(ticks) == 1:
            with open(f, "ab") as h:
                h.write(b"two\n")
        elif len(ticks) == 2:
            f.write_bytes(b"new\n")

    monkeypatch.setattr(follow, "_sleep", fake_sleep)
    follow._follow(items, False, out, err, 0, False, max_polls=4)
    assert out.getvalue() == "two\nnew\n" and "truncated" in err.getvalue()


def test_follow_sees_a_replaced_file(tmp_path, monkeypatch):
    f = tmp_path / "log"
    f.write_bytes(b"old line that is long\n")
    items = [{"name": "log", "path": str(f), "pos": f.stat().st_size, "ino": follow._ino(str(f))}]
    out = io.StringIO()
    n = []

    def fake_sleep(_):
        n.append(1)
        if len(n) == 1:
            f.rename(tmp_path / "log.1")
            f.write_bytes(b"fresh\n")

    monkeypatch.setattr(follow, "_sleep", fake_sleep)
    follow._follow(items, True, out, io.StringIO(), 0, False, max_polls=3)
    assert out.getvalue() == "fresh\n"


def test_changed_lines():
    assert follow.changed_lines(["a", "b"], ["a", "c", "d"]) == [False, True, True]


def test_watch_runs_count_times(monkeypatch):
    seen = []
    monkeypatch.setattr(follow, "run_once", lambda c, cwd=None: seen.append(c) or "out\n")
    monkeypatch.setattr(follow, "_sleep", lambda s: None)
    out, err = io.StringIO(), io.StringIO()
    code = follow.builtin_watch(St("."), ["-n", "1", "--count", "3", "echo", "hi"], out, err)
    assert code == 0 and seen == ["echo hi"] * 3
    assert out.getvalue().count("Every 1.0s: echo hi") == 3


def test_watch_usage_errors():
    out, err = io.StringIO(), io.StringIO()
    assert follow.builtin_watch(St("."), [], out, err) == 2
    assert follow.builtin_watch(St("."), ["-n", "x", "ls"], out, err) == 2
    assert follow.builtin_watch(St("."), ["--bad", "ls"], out, err) == 2


def test_watch_really_runs_a_command(tmp_path):
    out = follow.run_once("echo hello from watch")
    assert "hello from watch" in out
