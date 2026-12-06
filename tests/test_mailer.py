import json
import os
import smtplib
import imaplib
from email.message import EmailMessage

import pytest

from myshell import mailer


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    monkeypatch.delenv("MYSHELL_MAIL_PASSWORD", raising=False)
    monkeypatch.setattr(mailer, "_keyring", lambda: None)
    return tmp_path


@pytest.fixture
def account(home):
    mailer.save_config({"address": "me@gmail.com", "name": "Me"}, "app-pass")
    return home


class FakeSMTP:
    sent = []
    logins = []

    def __init__(self, host, port, context=None, timeout=None):
        self.host, self.port = host, port

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def ehlo(self):
        pass

    def starttls(self, context=None):
        self.tls = True

    def login(self, user, password):
        if password == "bad":
            raise smtplib.SMTPAuthenticationError(535, b"auth failed")
        FakeSMTP.logins.append((user, password))

    def send_message(self, msg, to_addrs=None):
        FakeSMTP.sent.append((msg, to_addrs))


def raw_message(subject="Hello", sender="Ann <ann@example.com>", body="Hi there"):
    m = EmailMessage()
    m["From"], m["To"], m["Subject"], m["Date"] = sender, "me@gmail.com", subject, "Mon, 01 Dec 2025 10:00:00 +0000"
    m["Message-ID"] = "<abc@example.com>"
    m.set_content(body)
    m.add_attachment(b"data", maintype="application", subtype="pdf", filename="plan.pdf")
    return m.as_bytes()


class FakeIMAP:
    def __init__(self, host, port, ssl_context=None, timeout=None):
        self.host = host

    def login(self, user, password):
        if password == "bad":
            raise imaplib.IMAP4.error("[AUTHENTICATIONFAILED] Invalid credentials")

    def select(self, folder, readonly=False):
        return "OK", [b"2"]

    def uid(self, cmd, *args):
        if cmd == "SEARCH":
            return "OK", [b"4 7"]

        if "HEADER.FIELDS" in args[1]:
            rows = []
            for u, flags in (("4", "\\Seen"), ("7", "")):
                head = raw_message(subject="Msg " + u).split(b"\n\n")[0] + b"\n\n"
                rows.append((f"1 (UID {u} FLAGS ({flags}) BODY[HEADER.FIELDS (FROM SUBJECT DATE)] {{10}}".encode(), head))
                rows.append(b")")
            return "OK", rows
        return "OK", [(b"1 (UID 7 BODY[] {10}", raw_message()), b")"]

    def logout(self):
        pass


def test_preset_and_save(home):
    out = mailer.save_config({"address": "me@gmail.com"}, "pw")
    assert out["smtp_host"] == "smtp.gmail.com" and out["imap_host"] == "imap.gmail.com"
    assert out["configured"] is True and "password" not in out
    data = json.load(open(mailer.config_path()))
    assert data["password"] == "pw"


def test_save_rejects_bad_address_and_unknown_server(home):
    with pytest.raises(mailer.MailError):
        mailer.save_config({"address": "nope"}, "pw")
    with pytest.raises(mailer.MailError):
        mailer.save_config({"address": "me@mystery.example"}, "pw")


def test_environment_password_wins(account, monkeypatch):
    monkeypatch.setenv("MYSHELL_MAIL_PASSWORD", "from-env")
    assert mailer.get_password(mailer.load_config()) == "from-env"


@pytest.mark.skipif(os.name == "nt", reason="file modes")
def test_config_file_is_private(account):
    assert os.stat(mailer.config_path()).st_mode & 0o077 == 0


def test_send_builds_message_and_logs_in(account, monkeypatch, tmp_path):
    FakeSMTP.sent.clear()
    FakeSMTP.logins.clear()
    monkeypatch.setattr(smtplib, "SMTP_SSL", FakeSMTP)
    note = tmp_path / "note.txt"
    note.write_text("attached")
    out = mailer.send("bob@example.com; cy@example.com", "Plan", "Body text", cc="dee@example.com", attachments=[str(note)])
    assert out["to"] == ["bob@example.com", "cy@example.com", "dee@example.com"]
    msg, rcpt = FakeSMTP.sent[0]
    assert msg["Subject"] == "Plan" and msg["Cc"] == "dee@example.com" and rcpt == out["to"]
    assert [p.get_filename() for p in msg.iter_attachments()] == ["note.txt"]
    assert FakeSMTP.logins == [("me@gmail.com", "app-pass")]


def test_send_uses_starttls_when_configured(home, monkeypatch):
    mailer.save_config({"address": "me@outlook.com"}, "pw")
    seen = {}

    class Plain(FakeSMTP):
        def starttls(self, context=None):
            seen["tls"] = True

    monkeypatch.setattr(smtplib, "SMTP", Plain)
    mailer.send("bob@example.com", "s", "b")
    assert seen == {"tls": True}


def test_send_checks_input(account):
    with pytest.raises(mailer.MailError, match="at least one"):
        mailer.send("", "s", "b")
    with pytest.raises(mailer.MailError, match="not a valid"):
        mailer.send("bob", "s", "b")
    with pytest.raises(mailer.MailError, match="not found"):
        mailer.send("bob@example.com", "s", "b", attachments=["/no/such/file"])


def test_send_without_setup(home):
    with pytest.raises(mailer.MailError, match="not set up"):
        mailer.send("bob@example.com", "s", "b")


def test_bad_password_gives_a_helpful_message(account, monkeypatch):
    monkeypatch.setattr(smtplib, "SMTP_SSL", FakeSMTP)
    monkeypatch.setenv("MYSHELL_MAIL_PASSWORD", "bad")
    with pytest.raises(mailer.MailError, match="app password"):
        mailer.send("bob@example.com", "s", "b")


def test_inbox_lists_newest_first_with_unread(account, monkeypatch):
    monkeypatch.setattr(imaplib, "IMAP4_SSL", FakeIMAP)
    out = mailer.inbox()
    assert [m["uid"] for m in out["items"]] == ["7", "4"]
    assert out["items"][0]["unread"] is True and out["items"][1]["unread"] is False
    assert out["items"][0]["from"] == "Ann" and out["items"][0]["subject"] == "Msg 7"


def test_read_returns_body_and_attachments(account, monkeypatch):
    monkeypatch.setattr(imaplib, "IMAP4_SSL", FakeIMAP)
    out = mailer.read("7")
    assert out["subject"] == "Hello" and out["body"].strip() == "Hi there"
    assert out["attachments"] == ["plan.pdf"] and out["message_id"] == "<abc@example.com>"
    with pytest.raises(mailer.MailError):
        mailer.read("7; DELETE")


def test_html_only_mail_becomes_text():
    m = EmailMessage()
    m.set_content("x")
    m.clear_content()
    m.set_content("<style>p{}</style><p>Hello<br>world</p>", subtype="html")
    assert mailer._plain(m).strip() == "Hello\nworld"


def test_inbox_unreachable_server(account, monkeypatch):
    def boom(*a, **k):
        raise OSError("no route")
    monkeypatch.setattr(imaplib, "IMAP4_SSL", boom)
    with pytest.raises(mailer.MailError, match="Could not reach"):
        mailer.inbox()
