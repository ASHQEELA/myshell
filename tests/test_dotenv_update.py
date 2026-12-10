import io


from myshell import dotenv, selfupdate


def call(fn, state, *args):
    out, err = io.StringIO(), io.StringIO()
    code = fn(state, [str(a) for a in args], out, err)
    return code, out.getvalue(), err.getvalue()


class St:
    def __init__(self):
        self.vars = {}

    def export_variable(self, k, v=None):
        self.vars[k] = v

    def unset_variable(self, k):
        self.vars.pop(k, None)


ENV = '''# comment
NAME=demo
export PORT = 8080  # inline note
API_KEY=abcdef1234567890
PASS=short
QUOTED="a b # not a comment"
SINGLE='x\\n'
MULTI="line1
line2"
EMPTY=
NAME=again
'''


def test_parse_rules():
    d = dict(dotenv.parse(ENV))
    assert d["PORT"] == "8080" and d["NAME"] == "again" and d["EMPTY"] == ""
    assert d["QUOTED"] == "a b # not a comment" and d["SINGLE"] == "x\\n"
    assert d["MULTI"] == "line1\nline2"
    assert [k for k, _ in dotenv.parse(ENV)][:2] == ["PORT", "API_KEY"]  # a repeated key moves to its last place


def test_list_masks_and_show(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    (tmp_path / ".env").write_text(ENV)
    out = call(dotenv.builtin_dotenv, None)[1]
    assert "ab******90" in out and "abcdef1234567890" not in out and "********" in out
    assert "8080" in out
    assert "abcdef1234567890" in call(dotenv.builtin_dotenv, None, "--show")[1]
    assert call(dotenv.builtin_dotenv, None, "get", "PORT")[1].strip() == "8080"
    assert call(dotenv.builtin_dotenv, None, "get", "NOPE")[0] == 1
    assert call(dotenv.builtin_dotenv, None, "get")[0] == 2
    assert call(dotenv.builtin_dotenv, None, "other.env")[0] == 1


def test_load_unload_and_check(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    (tmp_path / ".env").write_text("A=1\nB=\nZ=9\n")
    (tmp_path / ".env.example").write_text("A=\nB=\nC=\n")
    st = St()
    assert "Loaded 3 variables" in call(dotenv.builtin_dotenv, st, "load")[1]
    assert st.vars == {"A": "1", "B": "", "Z": "9"}
    assert "Removed 3" in call(dotenv.builtin_dotenv, st, "unload")[1] and st.vars == {}
    code, out, _ = call(dotenv.builtin_dotenv, st, "check")
    assert code == 1 and "missing  C" in out and "empty    B" in out and "extra    Z" in out
    (tmp_path / ".env.example").unlink()
    assert call(dotenv.builtin_dotenv, st, "check")[0] == 1


def test_update_versions_and_methods(monkeypatch):
    assert selfupdate.vtuple("0.15.0") > selfupdate.vtuple("0.9.2")
    assert selfupdate.install_method("/home/a/.local/share/uv/tools/myshell-py")[0] == "uv tool"
    assert selfupdate.install_method("C:\\Users\\a\\pipx\\venvs\\myshell-py")[0] == "pipx"
    name, cmd = selfupdate.install_method("/usr", "/usr/bin/python3")
    assert name == "pip" and cmd[-3:] == ["install", "--upgrade", "myshell-py"]
    monkeypatch.setattr(selfupdate, "installed_version", lambda: "0.15.0")
    monkeypatch.setattr(selfupdate, "latest_version", lambda timeout=6.0: "0.15.0")
    assert "up to date" in call(selfupdate.builtin_update, None)[1]
    monkeypatch.setattr(selfupdate, "latest_version", lambda timeout=6.0: "0.16.0")
    code, out, _ = call(selfupdate.builtin_update, None)
    assert code == 0 and "0.16.0 is available" in out and "Upgrade with:" in out and "--run" in out
    ran = []
    monkeypatch.setattr(selfupdate.subprocess, "call", lambda cmd: ran.append(cmd) or 0)
    assert call(selfupdate.builtin_update, None, "--run")[0] == 0 and ran
    def boom(timeout=6.0):
        raise OSError("offline")
    monkeypatch.setattr(selfupdate, "latest_version", boom)
    code, _, err = call(selfupdate.builtin_update, None)
    assert code == 1 and "could not reach PyPI" in err
    assert call(selfupdate.builtin_update, None, "--x")[0] == 2
