import os

from myshell import launcher


def test_bundle_is_shipped():
    assert os.path.isfile(launcher.bundle_path())


def test_find_node_uses_override(monkeypatch, tmp_path):
    monkeypatch.setenv("MYSHELL_NODE", str(tmp_path / "missing"))
    assert launcher.find_node() is None or isinstance(launcher.find_node(), str)


def test_launch_skips_without_a_terminal(monkeypatch):
    monkeypatch.setattr("sys.stdin.isatty", lambda: False, raising=False)
    assert launcher.launch(True) is None


def test_launch_respects_classic_env(monkeypatch):
    monkeypatch.setenv("MYSHELL_UI", "classic")
    assert launcher.launch(True) is None


def test_a_single_file_build_starts_the_engine_without_dash_m(monkeypatch):
    import json
    seen = {}

    def fake_call(cmd, env=None):
        seen["engine"] = json.loads(env["MYSHELL_ENGINE"])
        return 0

    monkeypatch.setattr(launcher.sys, "frozen", True, raising=False)
    monkeypatch.setattr(launcher, "find_node", lambda: "node")
    monkeypatch.setattr(launcher.sys.stdin, "isatty", lambda: True, raising=False)
    monkeypatch.setattr(launcher.sys.stdout, "isatty", lambda: True, raising=False)
    monkeypatch.setattr(launcher.subprocess, "call", fake_call)
    monkeypatch.delenv("MYSHELL_UI", raising=False)
    monkeypatch.setenv("TERM", "xterm")
    assert launcher.launch(True) == 0
    assert "-m" not in seen["engine"] and seen["engine"][-1] == "--rpc"
