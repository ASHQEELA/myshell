"""The hosts command: a saved list of servers with connect, copy and test.

Hosts live in ~/.myshell/hosts.json. Entries from ~/.ssh/config show up too, so ssh keeps working with them.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from typing import Dict, List, Optional, TextIO, Tuple

USAGE = """usage:
  hosts                                 list saved servers
  hosts add NAME [USER@]HOST[:PORT] [-i KEYFILE] [-m NOTE]
  hosts rm NAME                         remove a server
  hosts connect NAME                    open a shell on the server (ssh)
  hosts run NAME COMMAND...             run one command on the server
  hosts cp SOURCE DEST                  copy a file with scp. Write NAME:path for the server side
  hosts test [NAME]                     check that the ssh port answers
  hosts show NAME                       print the ssh command that connect would run"""

_call = subprocess.call  # tests replace this so nothing really connects


class HostError(Exception):
    """A message that is fit to show to the person."""


def store_path() -> str:
    return os.path.join(os.path.expanduser("~"), ".myshell", "hosts.json")


def ssh_config_path() -> str:
    return os.path.join(os.path.expanduser("~"), ".ssh", "config")


def load_saved() -> List[Dict[str, str]]:
    try:
        with open(store_path(), encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return []
    out = []
    for r in data.get("hosts", []) if isinstance(data, dict) else []:
        if isinstance(r, dict) and r.get("name") and r.get("host"):
            out.append({k: str(r.get(k, "")) for k in ("name", "user", "host", "port", "key", "note")})
    return out


def _write(items: List[Dict[str, str]]) -> None:
    path = store_path()
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8", newline="\n") as f:
            json.dump({"hosts": items}, f, indent=2)
        os.replace(tmp, path)
    except OSError as e:
        raise HostError("Could not save: %s" % e.strerror)


def parse_ssh_config(text: str) -> List[Dict[str, str]]:
    """Plain Host blocks only. Wildcards and negations are skipped."""
    out: List[Dict[str, str]] = []
    cur: Optional[List[Dict[str, str]]] = None
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        m = re.match(r"(?i)(\w+)\s*[=\s]\s*(.*)$", line)
        if not m:
            continue
        key, val = m.group(1).lower(), m.group(2).strip().strip('"')
        if key == "host":
            cur = [{"name": n, "user": "", "host": "", "port": "", "key": "", "note": "from ssh config"}
                   for n in val.split() if not re.search(r"[*?!]", n)]
            out.extend(cur)
        elif key == "match":
            cur = None
        elif cur:
            for h in cur:
                if key == "hostname":
                    h["host"] = val
                elif key == "user":
                    h["user"] = val
                elif key == "port":
                    h["port"] = val
                elif key == "identityfile":
                    h["key"] = val
    for h in out:
        h.setdefault("source", "config")
        if not h["host"]:
            h["host"] = h["name"]
    return out


def load_config_hosts() -> List[Dict[str, str]]:
    try:
        with open(ssh_config_path(), encoding="utf-8", errors="replace") as f:
            return parse_ssh_config(f.read())
    except OSError:
        return []


def all_hosts() -> List[Dict[str, str]]:
    saved = load_saved()
    names = {h["name"] for h in saved}
    for h in saved:
        h["source"] = "saved"
    return saved + [h for h in load_config_hosts() if h["name"] not in names]


def find(name: str) -> Dict[str, str]:
    for h in all_hosts():
        if h["name"] == name:
            return h
    raise HostError("No server called %s. Run hosts to see the list." % name)


def parse_target(text: str) -> Tuple[str, str, str]:
    user, _, rest = text.rpartition("@")
    host, port = rest, ""
    if rest.count(":") == 1:
        host, _, port = rest.partition(":")
    if not host or host.startswith("-") or re.search(r"\s", host):
        raise HostError("That host name does not look right: %r." % text)
    if port and not (port.isdigit() and 0 < int(port) < 65536):
        raise HostError("The port must be a number from 1 to 65535.")
    if user.startswith("-") or re.search(r"\s", user):
        raise HostError("That user name does not look right.")
    return user, host, port


def destination(h: Dict[str, str]) -> str:
    return ("%s@%s" % (h["user"], h["host"])) if h["user"] else h["host"]


def ssh_argv(h: Dict[str, str], command: Optional[List[str]] = None) -> List[str]:
    argv = ["ssh"]
    if h["port"]:
        argv += ["-p", h["port"]]
    if h["key"]:
        argv += ["-i", os.path.expanduser(h["key"])]
    argv.append(destination(h))
    if command:
        argv += command
    return argv


def scp_argv(src: str, dest: str) -> List[str]:
    """Turn NAME:path pieces into user@host:path and add the port and key of that server."""
    argv = ["scp"]
    picked: Optional[Dict[str, str]] = None

    def conv(arg: str) -> str:
        nonlocal picked
        m = re.match(r"^([A-Za-z0-9._-]+):(.*)$", arg)
        if m and not (len(m.group(1)) == 1 and os.name == "nt"):  # C:\file is a drive, not a server
            try:
                h = find(m.group(1))
            except HostError:
                return arg
            picked = picked or h
            return "%s:%s" % (destination(h), m.group(2))
        return arg

    s, d = conv(src), conv(dest)
    if picked is None:
        raise HostError("Neither side names a saved server. Write NAME:path for the remote side.")
    if picked["port"]:
        argv += ["-P", picked["port"]]
    if picked["key"]:
        argv += ["-i", os.path.expanduser(picked["key"])]
    return argv + ["-r", s, d] if os.path.isdir(os.path.expanduser(src)) else argv + [s, d]


def _need(program: str) -> None:
    if shutil.which(program) is None:
        raise HostError("%s is not installed. On Windows, turn on OpenSSH Client in Optional Features." % program)


def cmd_list(args: List[str], out: TextIO) -> int:
    hosts = all_hosts()
    if not hosts:
        print("No servers yet. Add one: hosts add web admin@example.com", file=out)
        return 0
    w = max(len(h["name"]) for h in hosts)
    for h in hosts:
        target = destination(h) + (":%s" % h["port"] if h["port"] else "")
        note = h["note"] if h["source"] == "saved" and h["note"] else ("(ssh config)" if h["source"] == "config" else "")
        print("%-*s  %-32s %s" % (w, h["name"], target, note), file=out)
    return 0


def cmd_add(args: List[str], out: TextIO) -> int:
    key, note, rest = "", "", []
    it = iter(args)
    for a in it:
        if a in ("-i", "-m"):
            try:
                v = next(it)
            except StopIteration:
                raise HostError("%s needs a value." % a)
            if a == "-i":
                key = v
            else:
                note = v
        else:
            rest.append(a)
    if len(rest) != 2:
        raise HostError("usage: hosts add NAME [USER@]HOST[:PORT] [-i KEYFILE] [-m NOTE]")
    name = rest[0]
    if not re.fullmatch(r"[A-Za-z0-9._-]+", name) or name.startswith("-"):
        raise HostError("A name uses letters, digits, dots, dashes and underscores.")
    user, host, port = parse_target(rest[1])
    items = [h for h in load_saved() if h["name"] != name]
    items.append({"name": name, "user": user, "host": host, "port": port, "key": key, "note": note})
    items.sort(key=lambda h: h["name"].lower())
    _write(items)
    print("Saved %s." % name, file=out)
    return 0


def cmd_rm(args: List[str], out: TextIO) -> int:
    if len(args) != 1:
        raise HostError("usage: hosts rm NAME")
    items = load_saved()
    if not any(h["name"] == args[0] for h in items):
        raise HostError("No saved server called %s." % args[0])
    _write([h for h in items if h["name"] != args[0]])
    print("Removed %s." % args[0], file=out)
    return 0


def cmd_connect(args: List[str], out: TextIO) -> int:
    if len(args) != 1:
        raise HostError("usage: hosts connect NAME")
    _need("ssh")
    return int(_call(ssh_argv(find(args[0]))))


def cmd_run(args: List[str], out: TextIO) -> int:
    if len(args) < 2:
        raise HostError("usage: hosts run NAME COMMAND...")
    _need("ssh")
    return int(_call(ssh_argv(find(args[0]), [" ".join(args[1:])])))


def cmd_cp(args: List[str], out: TextIO) -> int:
    if len(args) != 2:
        raise HostError("usage: hosts cp SOURCE DEST")
    _need("scp")
    return int(_call(scp_argv(args[0], args[1])))


def cmd_show(args: List[str], out: TextIO) -> int:
    if len(args) != 1:
        raise HostError("usage: hosts show NAME")
    print(" ".join(ssh_argv(find(args[0]))), file=out)
    return 0


def cmd_test(args: List[str], out: TextIO) -> int:
    from .nettools import connect_time
    hosts = [find(args[0])] if args else all_hosts()
    if not hosts:
        raise HostError("No servers to test.")
    down = 0
    for h in hosts:
        ms = connect_time(h["host"], int(h["port"] or 22), 3.0)
        if ms is None:
            down += 1
            print("%-16s down   %s" % (h["name"], h["host"]), file=out)
        else:
            print("%-16s up     %.0f ms" % (h["name"], ms), file=out)
    return 1 if down else 0


COMMANDS = {"list": cmd_list, "add": cmd_add, "rm": cmd_rm, "connect": cmd_connect, "ssh": cmd_connect,
            "run": cmd_run, "cp": cmd_cp, "show": cmd_show, "test": cmd_test}


def builtin_hosts(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    if args and args[0] in ("-h", "--help", "help"):
        print(USAGE, file=stdout)
        return 0
    fn = COMMANDS.get(args[0] if args else "list")
    if fn is None:
        print("hosts: unknown action %r. Try hosts help." % args[0], file=stderr)
        return 2
    try:
        return fn(args[1:], stdout)
    except HostError as e:
        print("hosts: %s" % e, file=stderr)
        return 1
    except KeyboardInterrupt:
        return 130


BUILTINS = {"hosts": builtin_hosts}
