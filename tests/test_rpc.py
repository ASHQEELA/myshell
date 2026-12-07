"""The engine behind the Ink screen: JSON lines over a pipe."""
import json
import os
import subprocess
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Client:
    def __init__(self, cwd):
        env = dict(os.environ, PYTHONPATH=ROOT, MYSHELLRC=os.path.join(str(cwd), "none"),
                   HOME=str(cwd), USERPROFILE=str(cwd))
        self.p = subprocess.Popen([sys.executable, "-m", "myshell", "--rpc", "--norc"],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8",
                                  cwd=str(cwd), env=env)
        self.n = 0

    def ask(self, _method, **params):
        self.n += 1
        self.p.stdin.write(json.dumps({"id": self.n, "method": _method, "params": params}) + "\n")
        self.p.stdin.flush()
        out = ""
        while True:
            msg = json.loads(self.p.stdout.readline())
            if msg.get("event") == "output":
                out += msg["data"]
            elif msg.get("id") == self.n:
                return msg, out

    def close(self):
        try:
            self.p.stdin.close()
        except OSError:
            pass
        self.p.wait(timeout=10)
        self.p.stdout.close()


@pytest.fixture
def client(tmp_path):
    c = Client(tmp_path)
    yield c
    c.close()


def test_hello(client):
    msg, _ = client.ask("hello")
    assert msg["result"]["protocol"] == 1
    assert "cwd" in msg["result"]


def test_run_streams_output_and_status(client):
    msg, out = client.ask("run", line="echo hi; false")
    assert out.strip() == "hi"
    assert msg["result"]["status"] == 1


def test_run_syntax_error_reports_status_2(client):
    msg, out = client.ask("run", line="echo 'oops")
    assert msg["result"]["status"] == 2


def test_cd_and_files(client, tmp_path):
    (tmp_path / "sub").mkdir()
    (tmp_path / "a.txt").write_text("x")
    msg, _ = client.ask("files")
    names = [e["name"] for e in msg["result"]["entries"]]
    assert "sub/" in names and "a.txt" in names
    msg, _ = client.ask("chdir", path="sub")
    assert msg["result"]["cwd"].endswith("sub")


def test_complete(client):
    msg, _ = client.ask("complete", line="ech", cursor=3)
    assert "echo" in msg["result"]["items"]


def test_procs_lists_this_process(client):
    msg, _ = client.ask("procs")
    assert any(p["pid"] == client.p.pid for p in msg["result"]["procs"])


def test_unknown_method_is_an_error(client):
    msg, _ = client.ask("nope")
    assert "error" in msg


def test_exit_ends_the_engine(client):
    msg, _ = client.ask("run", line="exit 4")
    assert msg["result"]["exit"] == 4
    assert client.p.wait(timeout=10) == 4


def test_a_running_command_reads_lines_from_the_screen(client):
    client.n += 1
    rid = client.n
    client.p.stdin.write(json.dumps({"id": rid, "method": "run", "params": {"line": "read x; echo got:$x"}}) + "\n")
    client.p.stdin.flush()
    import time
    time.sleep(0.5)
    client.n += 1
    client.p.stdin.write(json.dumps({"id": client.n, "method": "stdin", "params": {"data": "abc\n"}}) + "\n")
    client.p.stdin.flush()
    out = ""
    while True:
        msg = json.loads(client.p.stdout.readline())
        if msg.get("event") == "output":
            out += msg["data"]
        elif msg.get("id") == rid:
            break
    assert "got:abc" in out


def test_guide_runs_inside_the_engine(client):
    client.n += 1
    rid = client.n
    client.p.stdin.write(json.dumps({"id": rid, "method": "run", "params": {"line": "guide"}}) + "\n")
    client.p.stdin.flush()
    import time
    time.sleep(1)
    client.n += 1
    client.p.stdin.write(json.dumps({"id": client.n, "method": "stdin", "params": {"data": "q\n"}}) + "\n")
    client.p.stdin.flush()
    out = ""
    while True:
        msg = json.loads(client.p.stdout.readline())
        if msg.get("event") == "output":
            out += msg["data"]
        elif msg.get("id") == rid:
            break
    assert "Pip" in out


def test_env_list_shows_aliases_variables_and_functions(client):
    client.ask("run", line="alias ll='ls -l'; MYVAR=1; f() { echo hi; }")
    msg, _ = client.ask("env_list")
    res = msg["result"]
    assert {"name": "ll", "value": "ls -l"} in res["aliases"]
    assert any(v["name"] == "MYVAR" and not v["exported"] for v in res["vars"])
    assert "f" in res["functions"]


def test_mail_methods_answer_with_plain_messages(client):
    msg, _ = client.ask("mail_config", address="me@gmail.com")
    assert msg["result"]["configured"] is False
    assert msg["result"]["preset"]["smtp_host"] == "smtp.gmail.com"
    msg, _ = client.ask("mail_send", to="bob@example.com", subject="s", body="b")
    assert msg["error"].startswith("Mail is not set up")
    msg, _ = client.ask("mail_setup", values={"address": "oops"}, password="x")
    assert "full address" in msg["error"]


def test_http_and_notes_methods(client):
    msg, _ = client.ask("notes_add", kind="task", title="buy milk")
    assert msg["result"]["item"]["id"] == 1
    msg, _ = client.ask("notes_update", id=1, fields={"done": True})
    assert msg["result"]["item"]["done"] is True
    msg, _ = client.ask("notes_list")
    assert [i["title"] for i in msg["result"]["items"]] == ["buy milk"]
    msg, _ = client.ask("notes_update", id=9, fields={})
    assert "no item number 9" in msg["error"]
    msg, _ = client.ask("notes_delete", id=1)
    assert msg["result"]["items"] == []
    msg, _ = client.ask("http_send", method="GET", url="ftp://x.test")
    assert "Only http and https" in msg["error"] and "Traceback" not in msg["error"]
    msg, _ = client.ask("http_save", name="a", request={"url": "x.test"})
    assert msg["result"]["items"][0]["name"] == "a"
    msg, _ = client.ask("http_saved")
    assert len(msg["result"]["items"]) == 1
    msg, _ = client.ask("http_delete", name="a")
    assert msg["result"]["items"] == []


def test_first_run_flag_clears_once_the_welcome_is_seen(client):
    msg, _ = client.ask("hello")
    assert msg["result"]["firstRun"] is True
    msg, _ = client.ask("welcome_seen")
    assert msg["result"] == {"ok": True}
    msg, _ = client.ask("hello")
    assert msg["result"]["firstRun"] is False
