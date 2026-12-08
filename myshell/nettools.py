"""The net command: small network checks that need no extra programs.

  net ip [--public]           your addresses
  net dns NAME|ADDRESS        look up addresses or a host name
  net ping HOST [-c N] [-p PORT]   time TCP connections (no admin rights needed)
  net port HOST PORT...       check whether ports accept connections
  net scan HOST [PORTS]       check many ports at once
  net cert HOST[:PORT]        show the TLS certificate and its expiry
  net wait HOST PORT [-t SECS]     wait until a port opens
"""
from __future__ import annotations

import concurrent.futures
import socket
import ssl
import time
from datetime import datetime, timezone
from typing import Dict, List, Optional, TextIO, Tuple

USAGE = """usage:
  net ip [--public]                 show your addresses. --public asks an outside service
  net dns NAME|ADDRESS              look up the addresses of a name, or the name of an address
  net ping HOST [-c N] [-p PORT]    time N connections to a port (default 4 times, port 443)
  net port HOST PORT...             check whether ports accept connections
  net scan HOST [PORTS]             check common ports, or a list such as 20-100,443
  net cert HOST[:PORT]              show the TLS certificate and when it ends
  net wait HOST PORT [-t SECONDS]   wait until a port opens (default 60 seconds)"""

COMMON_PORTS = [21, 22, 23, 25, 53, 80, 110, 143, 443, 465, 587, 993, 995, 1433, 3306, 3389, 5432, 6379, 8000, 8080, 8443, 27017]
MAX_SCAN = 1024


class NetError(Exception):
    """A message that is fit to show to the person."""


def service_name(port: int) -> str:
    try:
        return socket.getservbyport(port, "tcp")
    except (OSError, OverflowError):
        return ""


def parse_ports(spec: str) -> List[int]:
    ports: List[int] = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        try:
            if "-" in part:
                a, b = part.split("-", 1)
                lo, hi = int(a), int(b)
            else:
                lo = hi = int(part)
        except ValueError:
            raise NetError("Bad port list near %r. Use numbers like 80 or 20-100,443." % part)
        if lo > hi or lo < 1 or hi > 65535:
            raise NetError("Ports must be from 1 to 65535, in order: %r." % part)
        ports.extend(range(lo, hi + 1))
    if not ports:
        raise NetError("Give at least one port.")
    if len(ports) > MAX_SCAN:
        raise NetError("That is %d ports. The limit is %d at a time." % (len(ports), MAX_SCAN))
    return sorted(set(ports))


def split_host_port(text: str, default: Optional[int] = None) -> Tuple[str, Optional[int]]:
    text = text.strip()
    if text.startswith("["):  # [::1]:443
        host, _, rest = text[1:].partition("]")
        return host, int(rest[1:]) if rest.startswith(":") and rest[1:].isdigit() else default
    if text.count(":") == 1:
        host, _, p = text.partition(":")
        if p.isdigit():
            return host, int(p)
    return text, default


def connect_time(host: str, port: int, timeout: float = 3.0) -> Optional[float]:
    """Milliseconds to open a TCP connection, or None when it fails."""
    started = time.perf_counter()
    try:
        with socket.create_connection((host, port), timeout=timeout):
            pass
    except OSError:
        return None
    return (time.perf_counter() - started) * 1000.0


def resolve(host: str) -> str:
    try:
        return socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)[0][4][0]
    except socket.gaierror:
        raise NetError("Could not find the host %s. Check the spelling and your network." % host)


def local_addresses() -> List[str]:
    found: Dict[str, None] = {}
    for fam, target in ((socket.AF_INET, ("192.0.2.1", 9)), (socket.AF_INET6, ("2001:db8::1", 9))):
        try:
            s = socket.socket(fam, socket.SOCK_DGRAM)  # a UDP "connect" sends nothing, it only picks a route
        except OSError:
            continue  # this machine has no support for that address family
        try:
            s.connect(target)
            found[s.getsockname()[0]] = None
        except OSError:
            pass
        finally:
            s.close()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None):
            addr = str(info[4][0]).split("%")[0]
            if not addr.startswith(("127.", "::1", "fe80")):
                found[addr] = None
    except OSError:
        pass
    return list(found)


def cmd_ip(args: List[str], out: TextIO) -> int:
    print("host    %s" % socket.gethostname(), file=out)
    for a in local_addresses() or ["(none found)"]:
        print("local   %s" % a, file=out)
    if "--public" in args:
        from . import httpc
        try:
            r = httpc.request("GET", "https://api.ipify.org", timeout=8)
            print("public  %s" % r["body"].strip(), file=out)
        except httpc.HttpError as e:
            raise NetError("Could not get the public address: %s" % e)
    return 0


def cmd_dns(args: List[str], out: TextIO) -> int:
    if len(args) != 1:
        raise NetError("usage: net dns NAME|ADDRESS")
    target = args[0]
    try:
        socket.inet_pton(socket.AF_INET6 if ":" in target else socket.AF_INET, target)
        is_addr = True
    except (OSError, ValueError):
        is_addr = False
    if is_addr:
        try:
            name, _, _ = socket.gethostbyaddr(target)
        except (socket.herror, socket.gaierror):
            raise NetError("No name is known for %s." % target)
        print("%s  ->  %s" % (target, name), file=out)
        return 0
    try:
        infos = socket.getaddrinfo(target, None, type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise NetError("Could not find the host %s. Check the spelling and your network." % target)
    seen: Dict[str, None] = {}
    for info in infos:
        seen[str(info[4][0])] = None
    for a in seen:
        print("%-5s %s" % ("IPv6" if ":" in a else "IPv4", a), file=out)
    return 0


def cmd_ping(args: List[str], out: TextIO) -> int:
    count, port, host = 4, 443, None
    it = iter(args)
    for a in it:
        if a in ("-c", "-p"):
            try:
                v = int(next(it))
            except (StopIteration, ValueError):
                raise NetError("%s needs a number." % a)
            if a == "-c":
                count = max(1, min(v, 100))
            else:
                port = v
        elif host is None:
            host = a
        else:
            raise NetError("usage: net ping HOST [-c N] [-p PORT]")
    if host is None:
        raise NetError("usage: net ping HOST [-c N] [-p PORT]")
    host, hp = split_host_port(host, None)
    port = hp or port
    addr = resolve(host)
    print("TCP ping %s (%s) port %d" % (host, addr, port), file=out)
    times: List[float] = []
    for i in range(1, count + 1):
        ms = connect_time(addr, port)
        if ms is None:
            print("%d: no connection" % i, file=out)
        else:
            times.append(ms)
            print("%d: connected in %.1f ms" % (i, ms), file=out)
        out.flush()
        if i < count:
            time.sleep(0.2)
    lost = count - len(times)
    print("%d sent, %d connected, %d%% lost" % (count, len(times), round(100 * lost / count)), file=out)
    if times:
        print("min %.1f  avg %.1f  max %.1f ms" % (min(times), sum(times) / len(times), max(times)), file=out)
    return 0 if times else 1


def scan_ports(host: str, ports: List[int], timeout: float = 1.0) -> List[int]:
    addr = resolve(host)
    with concurrent.futures.ThreadPoolExecutor(max_workers=64) as ex:
        results = list(ex.map(lambda p: connect_time(addr, p, timeout) is not None, ports))
    return [p for p, ok in zip(ports, results) if ok]


def cmd_port(args: List[str], out: TextIO) -> int:
    if len(args) < 2:
        raise NetError("usage: net port HOST PORT...")
    host, ports = args[0], []
    for a in args[1:]:
        ports.extend(parse_ports(a))
    addr = resolve(host)
    any_open = False
    for p in ports:
        ms = connect_time(addr, p)
        svc = service_name(p)
        label = "%d%s" % (p, " (%s)" % svc if svc else "")
        if ms is None:
            print("%-18s closed or filtered" % label, file=out)
        else:
            any_open = True
            print("%-18s open, %.1f ms" % (label, ms), file=out)
    return 0 if any_open else 1


def cmd_scan(args: List[str], out: TextIO) -> int:
    if not args or len(args) > 2:
        raise NetError("usage: net scan HOST [PORTS]")
    ports = parse_ports(args[1]) if len(args) == 2 else COMMON_PORTS
    host = args[0]
    open_ports = scan_ports(host, ports)
    print("Scanned %d ports on %s (%s)." % (len(ports), host, resolve(host)), file=out)
    for p in open_ports:
        svc = service_name(p)
        print("%-6d open  %s" % (p, svc), file=out)
    if not open_ports:
        print("No open ports found.", file=out)
    return 0


def parse_cert_date(text: str) -> datetime:
    return datetime.strptime(text, "%b %d %H:%M:%S %Y %Z").replace(tzinfo=timezone.utc)


def cmd_cert(args: List[str], out: TextIO) -> int:
    if len(args) != 1:
        raise NetError("usage: net cert HOST[:PORT]")
    host, port = split_host_port(args[0], 443)
    ctx = ssl.create_default_context()
    try:
        with socket.create_connection((host, port or 443), timeout=8) as raw:
            with ctx.wrap_socket(raw, server_hostname=host) as s:
                cert = s.getpeercert()
                version = s.version()
    except ssl.SSLCertVerificationError as e:
        raise NetError("The certificate of %s did not pass the check: %s" % (host, getattr(e, "verify_message", e)))
    except socket.gaierror:
        raise NetError("Could not find the host %s. Check the spelling and your network." % host)
    except (OSError, ssl.SSLError) as e:
        raise NetError("Could not read the certificate: %s" % (getattr(e, "strerror", None) or e))

    def flat(rdn) -> str:
        return ", ".join("%s=%s" % kv for part in rdn for kv in part)

    end = parse_cert_date(cert["notAfter"])
    days = (end - datetime.now(timezone.utc)).days
    names = [v for k, v in cert.get("subjectAltName", ()) if k == "DNS"]
    print("subject  %s" % flat(cert.get("subject", ())), file=out)
    print("issuer   %s" % flat(cert.get("issuer", ())), file=out)
    print("from     %s" % cert["notBefore"], file=out)
    print("until    %s  (%d days left)" % (cert["notAfter"], days), file=out)
    print("names    %s" % ", ".join(names[:8]) + (" ..." if len(names) > 8 else ""), file=out)
    print("protocol %s" % version, file=out)
    return 0 if days >= 0 else 1


def cmd_wait(args: List[str], out: TextIO) -> int:
    timeout, rest = 60.0, []
    it = iter(args)
    for a in it:
        if a == "-t":
            try:
                timeout = float(next(it))
            except (StopIteration, ValueError):
                raise NetError("-t needs a number of seconds.")
        else:
            rest.append(a)
    if len(rest) != 2 or not rest[1].isdigit():
        raise NetError("usage: net wait HOST PORT [-t SECONDS]")
    host, port = rest[0], int(rest[1])
    deadline = time.time() + timeout
    while True:
        ms = connect_time(host, port, 2.0)
        if ms is not None:
            print("%s port %d is open." % (host, port), file=out)
            return 0
        if time.time() >= deadline:
            print("Gave up after %d seconds. %s port %d is still closed." % (int(timeout), host, port), file=out)
            return 1
        time.sleep(1.0)


COMMANDS = {"ip": cmd_ip, "dns": cmd_dns, "ping": cmd_ping, "port": cmd_port, "scan": cmd_scan, "cert": cmd_cert, "wait": cmd_wait}


def builtin_net(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    if not args or args[0] in ("-h", "--help", "help"):
        print(USAGE, file=stdout if args else stderr)
        return 0 if args else 2
    fn = COMMANDS.get(args[0])
    if fn is None:
        print("net: unknown action %r. Try one of: %s" % (args[0], ", ".join(COMMANDS)), file=stderr)
        return 2
    try:
        return fn(args[1:], stdout)
    except NetError as e:
        print("net: %s" % e, file=stderr)
        return 1
    except KeyboardInterrupt:
        return 130


BUILTINS = {"net": builtin_net}
