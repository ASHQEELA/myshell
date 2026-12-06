import io
import smtplib

from myshell import apps, mailer


class Sink(smtplib.SMTP):
    sent = []

    def __init__(self, *a, **k):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def ehlo(self):
        pass

    def login(self, u, p):
        pass

    def send_message(self, msg, to_addrs=None):
        Sink.sent.append((msg, to_addrs))


def run(args):
    out, err = io.StringIO(), io.StringIO()
    return apps.builtin_mail(None, args, out, err), out.getvalue(), err.getvalue()


def test_draw_and_code_point_to_the_screen(sh):
    r = sh("draw; echo $?")
    assert "full-screen" in r.err and r.out.strip() == "1"
    assert "full-screen" in sh("code").err


def test_mail_without_an_account(sh):
    r = sh("mail send bob@example.com -m hi; echo $?")
    assert "not set up" in r.err and r.out.strip() == "1"
    assert "Ready: no" in sh("mail status").out


def test_mail_send_uses_the_options(tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    monkeypatch.setattr(mailer, "_keyring", lambda: None)
    mailer.save_config({"address": "me@gmail.com"}, "pw")
    monkeypatch.setattr(smtplib, "SMTP_SSL", Sink)
    Sink.sent.clear()
    status, out, err = run(["send", "bob@example.com", "cy@example.com", "-s", "Plan", "-c", "dee@example.com", "-m", "Body"])
    assert status == 0 and "Sent to bob@example.com, cy@example.com, dee@example.com" in out
    msg, rcpt = Sink.sent[0]
    assert msg["Subject"] == "Plan" and msg.get_content().strip() == "Body"


def test_mail_usage(sh):
    r = sh("mail nonsense; echo $?")
    assert "usage" in r.err and r.out.strip() == "2"
    assert "mail send" in sh("mail help").out
