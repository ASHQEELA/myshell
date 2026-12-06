"""Commands for the three small programs: draw, code and mail.

The programs run full screen inside the myshell screen, which handles these names itself.
In the plain prompt, `draw` and `code` point to the screen, and `mail` works as a command."""
import getpass
import os
import sys
from typing import List, TextIO

from . import mailer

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


BUILTINS = {"mail": builtin_mail, "draw": builtin_draw, "code": builtin_code}
