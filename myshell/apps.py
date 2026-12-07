"""Commands for the small programs: draw, code, mail, http and notes.

The programs run full screen inside the myshell screen, which handles these names itself.
In the plain prompt, `draw` and `code` point to the screen, and `mail` works as a command."""
import getpass
import os
import sys
from typing import List, TextIO

from . import httpc, mailer, notesdb

SCREEN_HINT = "{name} opens a full-screen program. Start myshell without --classic to use it. {extra}"


def _screen_only(name: str, extra: str):
    def run(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
        print(SCREEN_HINT.format(name=name, extra=extra).strip(), file=stderr)
        return 1
    return run


builtin_draw = _screen_only("draw", "In the plain prompt, use edit to change text files.")
builtin_code = _screen_only("code", "In the plain prompt, use edit FILE to change a file.")


USAGE = """usage:
  mail                              list the newest messages
  mail read NUMBER                  read one message from the list
  mail send TO [-s SUBJECT] [-c CC] [-a FILE]... [-m TEXT]
                                    send a message. Without -m the text comes from the input
  mail setup [ADDRESS]              save your account. Asks for the password
  mail status                       show the saved account"""


def builtin_mail(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    action = args[0] if args else "inbox"
    rest = args[1:]
    try:
        if action in ("inbox", "list"):
            items = mailer.inbox()["items"]
            if not items:
                print("No messages.", file=stdout)
            for m in items:
                print(f"{m['uid']:>6} {'*' if m['unread'] else ' '} {m['date']:<13} {m['from'][:22]:<22} {m['subject']}", file=stdout)
            return 0
        if action == "read":
            if not rest:
                print("mail read: give a message number from the list", file=stderr)
                return 2
            m = mailer.read(rest[0])
            print(f"From: {m['from']}\nTo: {m['to']}\nDate: {m['date']}\nSubject: {m['subject']}", file=stdout)
            if m["attachments"]:
                print("Attachments: " + ", ".join(m["attachments"]), file=stdout)
            print("\n" + m["body"], file=stdout)
            return 0
        if action == "send":
            to, subject, cc, text, files = "", "", "", None, []
            i = 0
            while i < len(rest):
                a = rest[i]
                if a in ("-s", "-c", "-a", "-m") and i + 1 < len(rest):
                    v = rest[i + 1]
                    if a == "-s":
                        subject = v
                    elif a == "-c":
                        cc = v
                    elif a == "-a":
                        files.append(v)
                    else:
                        text = v
                    i += 2
                    continue
                to = (to + "," + a) if to else a
                i += 1
            if text is None:
                text = sys.stdin.read() if not sys.stdin.isatty() else _read_until_dot()
            out = mailer.send(to, subject, text, cc, files)
            print("Sent to " + ", ".join(out["to"]), file=stdout)
            return 0
        if action == "setup":
            address = rest[0] if rest else input("Email address: ").strip()
            base = mailer.preset_for(address)
            if base.get("note"):
                print(base["note"], file=stdout)
            password = os.environ.get("MYSHELL_MAIL_PASSWORD") or getpass.getpass("Password: ")
            mailer.save_config({"address": address}, password)
            mailer.test_login()
            print("Saved. The sign in works.", file=stdout)
            return 0
        if action == "status":
            c = mailer.public_config()
            print(f"Account: {c['address'] or 'none'}\nSMTP: {c['smtp_host']}:{c['smtp_port']}\nIMAP: {c['imap_host']}:{c['imap_port']}\nReady: {'yes' if c['configured'] else 'no'}", file=stdout)
            return 0
        print(USAGE, file=stderr if action not in ("help", "-h", "--help") else stdout)
        return 0 if action in ("help", "-h", "--help") else 2
    except mailer.MailError as e:
        print(f"mail: {e}", file=stderr)
        return 1


def _read_until_dot() -> str:
    lines = []
    print("Message. End with a line holding only a dot.", file=sys.stderr)
    while True:
        try:
            line = input()
        except EOFError:
            break
        if line == ".":
            break
        lines.append(line)
    return "\n".join(lines)


HTTP_USAGE = """usage: http [METHOD] URL [-H "Name: value"]... [-d BODY] [-i] [-t SECONDS]
  http example.com                     GET with the default https address
  http POST localhost:8000/api -d '{"a": 1}'
  -H adds a header. -d sends a body (a JSON body sets Content-Type for you).
  -i also prints the status line and the headers. -t sets the timeout in seconds.
Type http alone in the screen to open the request program."""


def builtin_http(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    if not args or args[0] in ("-h", "--help", "help"):
        print(HTTP_USAGE, file=stdout if args else stderr)
        return 0 if args else 2
    method, url, headers, body, show, timeout = "", "", [], "", False, 20.0
    i = 0
    try:
        while i < len(args):
            a = args[i]
            if a in ("-H", "-d", "-t") and i + 1 < len(args):
                v = args[i + 1]
                if a == "-H":
                    headers.append(v)
                elif a == "-d":
                    body = v
                else:
                    timeout = float(v)
                i += 2
                continue
            if a == "-i":
                show = True
            elif a.upper() in httpc.METHODS and not method and not url:
                method = a.upper()
            elif not url:
                url = a
            else:
                print("http: unexpected argument " + a, file=stderr)
                return 2
            i += 1
        r = httpc.request(method or ("POST" if body else "GET"), url, "\n".join(headers), body, timeout)
    except ValueError:
        print("http: -t needs a number of seconds", file=stderr)
        return 2
    except httpc.HttpError as e:
        print(f"http: {e}", file=stderr)
        return 1
    if show:
        print(f"HTTP {r['status']} {r['reason']}".rstrip(), file=stdout)
        for k, v in r["headers"]:
            print(f"{k}: {v}", file=stdout)
        print("", file=stdout)
    print(r["body"], file=stdout)
    return 0 if r["status"] < 400 else 22


NOTES_USAGE = """usage:
  notes                    list tasks and notes
  notes add TEXT           add a task
  notes note TITLE [-m TEXT]   add a note
  notes done N | undo N    tick or untick a task
  notes show N             print one item
  notes rm N               delete an item
  notes clear              delete all ticked tasks
Type notes alone in the screen to open the program."""


def builtin_notes(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    action = args[0] if args else "list"
    rest = args[1:]
    try:
        if action in ("list", "ls"):
            items = notesdb.load()
            if not items:
                print("Nothing yet. Try: notes add buy milk", file=stdout)
            for it in items:
                mark = "[x]" if it["done"] else "[ ]" if it["kind"] == "task" else " - "
                print(f"{it['id']:>3} {mark} {it['title']}", file=stdout)
            return 0
        if action in ("add", "task"):
            it = notesdb.add("task", " ".join(rest))
            print(f"Added {it['id']}", file=stdout)
            return 0
        if action == "note":
            body = ""
            if "-m" in rest:
                k = rest.index("-m")
                body = " ".join(rest[k + 1:])
                rest = rest[:k]
            it = notesdb.add("note", " ".join(rest), body)
            print(f"Added {it['id']}", file=stdout)
            return 0
        if action in ("done", "undo", "rm", "show"):
            if not rest or not rest[0].isdigit():
                print(f"notes {action}: give an item number", file=stderr)
                return 2
            n = int(rest[0])
            if action == "rm":
                notesdb.delete(n)
                print(f"Deleted {n}", file=stdout)
            elif action == "show":
                it = next((i for i in notesdb.load() if i["id"] == n), None)
                if it is None:
                    print(f"notes: There is no item number {n}.", file=stderr)
                    return 1
                print(it["title"] + ("\n\n" + it["body"] if it["body"] else ""), file=stdout)
            else:
                notesdb.update(n, {"done": action == "done"})
                print(("Ticked " if action == "done" else "Unticked ") + str(n), file=stdout)
            return 0
        if action == "clear":
            print(f"Deleted {notesdb.clear_done()} ticked tasks", file=stdout)
            return 0
        print(NOTES_USAGE, file=stdout if action in ("help", "-h", "--help") else stderr)
        return 0 if action in ("help", "-h", "--help") else 2
    except notesdb.NotesError as e:
        print(f"notes: {e}", file=stderr)
        return 1


BUILTINS = {"mail": builtin_mail, "draw": builtin_draw, "code": builtin_code, "http": builtin_http, "notes": builtin_notes}
