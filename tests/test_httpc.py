import io
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from myshell import apps, httpc


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype="application/json"):
        data = body if isinstance(body, bytes) else body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def do_GET(self):
        if self.path == "/json":
            self._send(200, '{"a":1,"b":[1,2]}')
        elif self.path == "/missing":
            self._send(404, '{"error":"no"}')
        elif self.path == "/bin":
            self._send(200, b"\x00\x01\x02", "application/octet-stream")
        elif self.path == "/go":
            self.send_response(302)
            self.send_header("Location", "/json")
            self.send_header("Content-Length", "0")
            self.end_headers()
        elif self.path == "/slow":
            import time
            time.sleep(1.5)
            self._send(200, "late", "text/plain")
        elif self.path == "/ua":
            self._send(200, json.dumps({"ua": self.headers.get("User-Agent"), "x": self.headers.get("X-Test")}))
        else:
            self._send(200, "hello", "text/plain")

    do_HEAD = do_GET

    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(n).decode()
        self._send(201, json.dumps({"got": body, "type": self.headers.get("Content-Type")}))


@pytest.fixture(scope="module")
def server():
    srv = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield "127.0.0.1:%d" % srv.server_address[1]
    srv.shutdown()


def test_get_formats_json(server):
    r = httpc.request("GET", server + "/json")
    assert r["status"] == 200 and r["json"] is True
    assert r["body"].startswith('{\n  "a": 1')


def test_error_status_still_answers(server):
    r = httpc.request("GET", server + "/missing")
    assert r["status"] == 404 and '"error"' in r["body"]


def test_post_sets_json_type(server):
    r = httpc.request("POST", server + "/x", body='{"k": 1}')
    got = json.loads(r["body"])
    assert r["status"] == 201 and got["type"] == "application/json" and json.loads(got["got"]) == {"k": 1}


def test_plain_body_type_and_custom_header(server):
    r = httpc.request("POST", server + "/x", "Content-Type: text/csv", "a,b")
    assert json.loads(r["body"])["type"] == "text/csv"
    r = httpc.request("GET", server + "/ua", "X-Test: yes\n# a comment")
    got = json.loads(r["body"])
    assert got["x"] == "yes" and got["ua"] == "myshell-http"


def test_redirect_and_binary_and_head(server):
    r = httpc.request("GET", server + "/go")
    assert r["redirected"] and r["body"].startswith("{")
    assert "binary data, 3 bytes" in httpc.request("GET", server + "/bin")["body"]
    assert httpc.request("HEAD", server + "/json")["body"] == ""


def test_timeout_and_refused_messages(server):
    with pytest.raises(httpc.HttpError, match="did not answer"):
        httpc.request("GET", server + "/slow", timeout=0.3)
    with pytest.raises(httpc.HttpError, match="refused"):
        httpc.request("GET", "127.0.0.1:1")


def test_bad_input():
    for url in ("", "ftp://x.com", "file:///etc/passwd"):
        with pytest.raises(httpc.HttpError):
            httpc.request("GET", url)
    with pytest.raises(httpc.HttpError, match="colon"):
        httpc.request("GET", "localhost", "oops")
    with pytest.raises(httpc.HttpError, match="Unknown method"):
        httpc.request("TRACE", "localhost")
    assert httpc.normalize_url("example.com") == "https://example.com"
    assert httpc.normalize_url("localhost:8000") == "http://localhost:8000"


def test_saved_requests(tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    assert httpc.load_saved() == []
    httpc.save_request("zeta", {"method": "post", "url": "a.com", "body": "x"})
    items = httpc.save_request("alpha", {"url": "b.com"})
    assert [i["name"] for i in items] == ["alpha", "zeta"] and items[1]["method"] == "POST"
    httpc.save_request("alpha", {"url": "c.com"})
    assert httpc.load_saved()[0]["url"] == "c.com" and len(httpc.load_saved()) == 2
    assert [i["name"] for i in httpc.delete_request("alpha")] == ["zeta"]
    with pytest.raises(httpc.HttpError):
        httpc.save_request("  ", {})


def run(fn, args):
    out, err = io.StringIO(), io.StringIO()
    return fn(None, args, out, err), out.getvalue(), err.getvalue()


def test_http_command(server):
    code, out, err = run(apps.builtin_http, [server + "/json"])
    assert code == 0 and '"a": 1' in out
    code, out, _ = run(apps.builtin_http, ["-i", server + "/missing"])
    assert code == 22 and out.startswith("HTTP 404")
    code, out, _ = run(apps.builtin_http, ["POST", server + "/x", "-d", "hi", "-H", "X-A: b"])
    assert code == 0 and '"got": "hi"' in out
    code, _, err = run(apps.builtin_http, [])
    assert code == 2 and "usage" in err
    code, _, err = run(apps.builtin_http, ["127.0.0.1:1"])
    assert code == 1 and "refused" in err
