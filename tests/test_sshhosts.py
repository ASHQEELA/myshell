import io

import pytest

from myshell import sshhosts as sh


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(sh, "store_path", lambda: str(tmp_path / "hosts.json"))
    monkeypatch.setattr(sh, "ssh_config_path", lambda: str(tmp_path / "config"))
    calls = []
    monkeypatch.setattr(sh, "_call", lambda argv: calls.append(argv) or 0)
    monkeypatch.setattr(sh.shutil, "which", lambda p: "/usr/bin/" + p)
    return tmp_path, calls


def hosts(*args):
    out, err = io.StringIO(), io.StringIO()
    code = sh.builtin_hosts(None, list(args), out, err)
    return code, out.getvalue(), err.getvalue()


def test_add_list_remove(env):
    assert hosts()[1].startswith("No servers yet")
    assert hosts("add", "web", "admin@example.com:2222", "-i", "~/.ssh/id_web", "-m", "main site")[0] == 0
    code, out, _ = hosts()
    assert "web" in out and "admin@example.com:2222" in out and "main site" in out
    assert hosts("rm", "web")[0] == 0
    assert hosts("rm", "web")[0] == 1


def test_add_rejects_bad_input(env):
    assert hosts("add", "bad name", "h")[0] == 1
    assert hosts("add", "x", "-oProxyCommand=evil")[0] == 1
    assert hosts("add", "x", "host:99999")[0] == 1
    assert hosts("add", "x")[0] == 1
    assert hosts("add", "-x", "host")[0] == 1


def test_connect_builds_ssh_command(env):
    _, calls = env
    hosts("add", "web", "admin@example.com:2222", "-i", "/k/id")
    assert hosts("connect", "web")[0] == 0
    assert calls[-1] == ["ssh", "-p", "2222", "-i", "/k/id", "admin@example.com"]
    hosts("run", "web", "uptime", "-p")
    assert calls[-1][-1] == "uptime -p"
    assert "ssh -p 2222" in hosts("show", "web")[1]


def test_unknown_server_and_missing_ssh(env, monkeypatch):
    assert hosts("connect", "nope")[0] == 1
    hosts("add", "a", "h")
    monkeypatch.setattr(sh.shutil, "which", lambda p: None)
    code, _, err = hosts("connect", "a")
    assert code == 1 and "not installed" in err


def test_cp_uses_the_port_and_key(env):
    _, calls = env
    hosts("add", "web", "me@h.com:2200", "-i", "/k")
    assert hosts("cp", "web:/var/log/a.log", "./a.log")[0] == 0
    assert calls[-1] == ["scp", "-P", "2200", "-i", "/k", "me@h.com:/var/log/a.log", "./a.log"]
    assert hosts("cp", "./a", "web:/tmp/")[0] == 0
    assert calls[-1][-1] == "me@h.com:/tmp/"
    assert hosts("cp", "a", "b")[0] == 1


def test_reads_ssh_config(env):
    tmp, _ = env
    (tmp / "config").write_text("Host *\n  User all\n\nHost db1 db2\n  HostName 10.0.0.5\n  User root\n  Port 2022\n  IdentityFile ~/.ssh/db\n\nHost *.corp\n  User x\n")
    code, out, _ = hosts()
    assert "db1" in out and "db2" in out and "root@10.0.0.5:2022" in out and "*" not in out
    hosts("show", "db1")
    assert hosts("show", "db1")[1].strip() == "ssh -p 2022 -i ~/.ssh/db root@10.0.0.5".replace("~", __import__("os").path.expanduser("~"))


def test_saved_wins_over_config(env):
    tmp, _ = env
    (tmp / "config").write_text("Host web\n  HostName old.example.com\n")
    hosts("add", "web", "new.example.com")
    assert "new.example.com" in hosts("show", "web")[1]


def test_test_action(env, monkeypatch):
    import socket
    srv = socket.socket()
    srv.bind(("127.0.0.1", 0))
    srv.listen(5)
    port = srv.getsockname()[1]
    hosts("add", "up", "127.0.0.1:%d" % port)
    code, out, _ = hosts("test", "up")
    assert code == 0 and "up" in out
    s2 = socket.socket()
    s2.bind(("127.0.0.1", 0))
    closed = s2.getsockname()[1]
    s2.close()
    hosts("add", "down", "127.0.0.1:%d" % closed)
    code, out, _ = hosts("test")
    assert code == 1 and "down" in out
    srv.close()


def test_help_and_unknown(env):
    assert "usage" in hosts("help")[1]
    assert hosts("zap")[0] == 2
