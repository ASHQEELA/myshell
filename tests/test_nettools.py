import io
import socket
import threading

import pytest

from myshell import nettools


def run(*args):
    out, err = io.StringIO(), io.StringIO()
    code = nettools.builtin_net(None, list(args), out, err)
    return code, out.getvalue(), err.getvalue()


@pytest.fixture
def server():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    s.listen(8)
    stop = threading.Event()

    def loop():
        s.settimeout(0.2)
        while not stop.is_set():
            try:
                c, _ = s.accept()
                c.close()
            except OSError:
                pass

    t = threading.Thread(target=loop, daemon=True)
    t.start()
    yield s.getsockname()[1]
    stop.set()
    t.join()
    s.close()


def closed_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def test_parse_ports():
    assert nettools.parse_ports("80,20-22,80") == [20, 21, 22, 80]
    for bad in ("0", "70000", "9-3", "abc", "", "1-2000"):
        with pytest.raises(nettools.NetError):
            nettools.parse_ports(bad)


def test_split_host_port():
    assert nettools.split_host_port("a.com:8080") == ("a.com", 8080)
    assert nettools.split_host_port("a.com", 443) == ("a.com", 443)
    assert nettools.split_host_port("[::1]:99") == ("::1", 99)
    assert nettools.split_host_port("::1", 5) == ("::1", 5)


def test_port_open_and_closed(server):
    code, out, _ = run("port", "127.0.0.1", str(server))
    assert code == 0 and "open" in out
    code, out, _ = run("port", "127.0.0.1", str(closed_port()))
    assert code == 1 and "closed" in out


def test_ping(server):
    code, out, _ = run("ping", "127.0.0.1", "-c", "2", "-p", str(server))
    assert code == 0
    assert "2 sent, 2 connected, 0% lost" in out and "avg" in out


def test_ping_fails_on_closed_port():
    code, out, _ = run("ping", "127.0.0.1", "-c", "1", "-p", str(closed_port()))
    assert code == 1 and "100% lost" in out


def test_scan(server):
    code, out, _ = run("scan", "127.0.0.1", "%d,%d" % (server, closed_port()))
    assert code == 0 and ("%d" % server) in out and "Scanned 2 ports" in out


def test_wait(server):
    code, out, _ = run("wait", "127.0.0.1", str(server), "-t", "2")
    assert code == 0 and "is open" in out
    code, out, _ = run("wait", "127.0.0.1", str(closed_port()), "-t", "0")
    assert code == 1 and "Gave up" in out


def test_dns():
    code, out, _ = run("dns", "127.0.0.1")
    assert code == 0 and "127.0.0.1" in out
    code, out, _ = run("dns", "localhost")
    assert code == 0 and ("127.0.0.1" in out or "::1" in out)
    code, _, err = run("dns", "no-such-host.invalid")
    assert code == 1 and "Could not find" in err


def test_ip():
    code, out, _ = run("ip")
    assert code == 0 and "host" in out


def test_usage_and_errors():
    assert run()[0] == 2
    assert run("help")[0] == 0
    code, _, err = run("bogus")
    assert code == 2 and "unknown action" in err
    assert run("port", "x")[0] == 1
    assert run("cert")[0] == 1


def test_cert_date():
    d = nettools.parse_cert_date("Jan  5 12:00:00 2030 GMT")
    assert d.year == 2030 and d.month == 1 and d.day == 5


def test_registered():
    from myshell.builtins import BUILTINS
    assert "net" in BUILTINS
