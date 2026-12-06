"""A small mail client: send through SMTP and read the inbox through IMAP.

The settings live in ~/.myshell/mail.json. The password is kept in the system keyring when the
`keyring` package is installed. Otherwise it goes in the same file, which only the owner can read.
The environment variable MYSHELL_MAIL_PASSWORD overrides both.
"""
from __future__ import annotations

import email
import email.header
import email.policy
import email.utils
import imaplib
import json
import mimetypes
import os
import re
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, getaddresses, parsedate_to_datetime
from typing import Any, Dict, List, Optional

PRESETS: Dict[str, Dict[str, Any]] = {
    "gmail.com": {"smtp_host": "smtp.gmail.com", "smtp_port": 465, "smtp_security": "ssl",
                  "imap_host": "imap.gmail.com", "imap_port": 993,
                  "note": "Gmail needs an app password. Make one at myaccount.google.com/apppasswords."},
    "googlemail.com": {"smtp_host": "smtp.gmail.com", "smtp_port": 465, "smtp_security": "ssl",
                       "imap_host": "imap.gmail.com", "imap_port": 993},
    "outlook.com": {"smtp_host": "smtp-mail.outlook.com", "smtp_port": 587, "smtp_security": "starttls",
                    "imap_host": "outlook.office365.com", "imap_port": 993},
    "hotmail.com": {"smtp_host": "smtp-mail.outlook.com", "smtp_port": 587, "smtp_security": "starttls",
                    "imap_host": "outlook.office365.com", "imap_port": 993},
    "live.com": {"smtp_host": "smtp-mail.outlook.com", "smtp_port": 587, "smtp_security": "starttls",
                 "imap_host": "outlook.office365.com", "imap_port": 993},
    "yahoo.com": {"smtp_host": "smtp.mail.yahoo.com", "smtp_port": 465, "smtp_security": "ssl",
                  "imap_host": "imap.mail.yahoo.com", "imap_port": 993,
                  "note": "Yahoo needs an app password from your account security page."},
    "icloud.com": {"smtp_host": "smtp.mail.me.com", "smtp_port": 587, "smtp_security": "starttls",
                   "imap_host": "imap.mail.me.com", "imap_port": 993,
                   "note": "iCloud needs an app specific password from appleid.apple.com."},
    "zoho.com": {"smtp_host": "smtp.zoho.com", "smtp_port": 465, "smtp_security": "ssl",
                 "imap_host": "imap.zoho.com", "imap_port": 993},
}

FIELDS = ("address", "name", "username", "smtp_host", "smtp_port", "smtp_security", "imap_host", "imap_port")
SERVICE = "myshell-mail"


class MailError(Exception):
    """An error with a message that is fit to show to the person."""


def config_path() -> str:
    return os.path.join(os.path.expanduser("~"), ".myshell", "mail.json")


def preset_for(address: str) -> Dict[str, Any]:
    domain = address.rsplit("@", 1)[-1].lower() if "@" in address else ""
    return dict(PRESETS.get(domain, {}))


def _keyring() -> Any:
    try:
        import keyring  # type: ignore
        return keyring
    except Exception:
        return None


def load_config() -> Dict[str, Any]:
    try:
        with open(config_path(), encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def get_password(cfg: Dict[str, Any]) -> str:
    env = os.environ.get("MYSHELL_MAIL_PASSWORD")
    if env:
        return env
    kr = _keyring()
    if kr is not None and cfg.get("address"):
        try:
            got = kr.get_password(SERVICE, cfg["address"])
            if got:
                return str(got)
        except Exception:
            pass
    return str(cfg.get("password", ""))


def public_config() -> Dict[str, Any]:
    """The settings without the password, for the screen."""
    cfg = load_config()
    out: Dict[str, Any] = {k: cfg.get(k, "") for k in FIELDS}
    out["configured"] = bool(cfg.get("address") and get_password(cfg))
    out["note"] = preset_for(str(cfg.get("address", ""))).get("note", "")
    return out


def save_config(values: Dict[str, Any], password: Optional[str]) -> Dict[str, Any]:
    address = str(values.get("address", "")).strip()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", address):
        raise MailError("Type a full address such as you@example.com.")
    cfg: Dict[str, Any] = {k: values.get(k) for k in FIELDS}
    base = preset_for(address)
    for key in ("smtp_host", "smtp_port", "smtp_security", "imap_host", "imap_port"):
        if not cfg.get(key):
            cfg[key] = base.get(key, "")
    cfg["address"] = address
    cfg["username"] = str(cfg.get("username") or address)
    cfg["name"] = str(cfg.get("name") or "")
    if not cfg["smtp_host"] or not cfg["imap_host"]:
        raise MailError("Add the SMTP and IMAP servers. They are not known for this address.")
    cfg["smtp_port"] = int(cfg["smtp_port"] or 465)
    cfg["imap_port"] = int(cfg["imap_port"] or 993)
    if cfg["smtp_security"] not in ("ssl", "starttls", "none"):
        cfg["smtp_security"] = "ssl" if cfg["smtp_port"] == 465 else "starttls"
    if password:
        kr = _keyring()
        stored = False
        if kr is not None:
            try:
                kr.set_password(SERVICE, address, password)
                stored = True
            except Exception:
                stored = False
        if not stored:
            cfg["password"] = password
    else:
        old = load_config()
        if old.get("password") and old.get("address") == address:
            cfg["password"] = old["password"]
    path = config_path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2)
    os.replace(tmp, path)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return public_config()


def _need_config() -> Dict[str, Any]:
    cfg = load_config()
    if not cfg.get("address"):
        raise MailError("Mail is not set up yet. Press s to add your account.")
    if not get_password(cfg):
        raise MailError("No password is saved for " + str(cfg["address"]) + ".")
    return cfg


def _friendly(e: Exception, cfg: Dict[str, Any]) -> MailError:
    text = str(e)
    low = text.lower()
    hint = preset_for(str(cfg.get("address", ""))).get("note", "")
    if isinstance(e, (smtplib.SMTPAuthenticationError, imaplib.IMAP4.error)) and ("auth" in low or "login" in low or "credentials" in low or "password" in low):
        return MailError("The server refused the sign in. " + (hint or "Check the address and the password."))
    if isinstance(e, (OSError, smtplib.SMTPServerDisconnected)):
        return MailError("Could not reach the mail server: " + text)
    if isinstance(e, MailError):
        return e
    return MailError(text or e.__class__.__name__)


def _addresses(text: str) -> List[str]:
    return [a for _, a in getaddresses([text.replace(";", ",")]) if a]


def build_message(cfg: Dict[str, Any], to: str, subject: str, body: str, cc: str = "", attachments: Optional[List[str]] = None,
                  reply_to_id: str = "") -> EmailMessage:
    rcpt = _addresses(to)
    if not rcpt:
        raise MailError("Add at least one address in To.")
    for a in rcpt + _addresses(cc):
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", a):
            raise MailError(f"{a} is not a valid address.")
    msg = EmailMessage()
    msg["From"] = formataddr((str(cfg.get("name") or ""), str(cfg["address"])))
    msg["To"] = ", ".join(rcpt)
    if cc.strip():
        msg["Cc"] = ", ".join(_addresses(cc))
    msg["Subject"] = subject or "(no subject)"
    msg["Date"] = email.utils.formatdate(localtime=True)
    msg["Message-ID"] = email.utils.make_msgid(domain=str(cfg["address"]).rsplit("@", 1)[-1])
    if reply_to_id:
        msg["In-Reply-To"] = reply_to_id
        msg["References"] = reply_to_id
    msg.set_content(body or "")
    for path in attachments or []:
        path = os.path.expanduser(path.strip())
        if not path:
            continue
        if not os.path.isfile(path):
            raise MailError(f"Attachment not found: {path}")
        if os.path.getsize(path) > 20 * 1024 * 1024:
            raise MailError(f"{os.path.basename(path)} is over 20 MB.")
        ctype, _ = mimetypes.guess_type(path)
        main, sub = (ctype or "application/octet-stream").split("/", 1)
        with open(path, "rb") as f:
            msg.add_attachment(f.read(), maintype=main, subtype=sub, filename=os.path.basename(path))
    return msg


def send(to: str, subject: str, body: str, cc: str = "", attachments: Optional[List[str]] = None, reply_to_id: str = "") -> Dict[str, Any]:
    cfg = _need_config()
    msg = build_message(cfg, to, subject, body, cc, attachments, reply_to_id)
    rcpt = _addresses(to) + _addresses(cc)
    try:
        host, port, sec = cfg["smtp_host"], int(cfg["smtp_port"]), cfg.get("smtp_security", "ssl")
        ctx = ssl.create_default_context()
        if sec == "ssl":
            server: smtplib.SMTP = smtplib.SMTP_SSL(host, port, context=ctx, timeout=30)
        else:
            server = smtplib.SMTP(host, port, timeout=30)
        with server:
            server.ehlo()
            if sec == "starttls":
                server.starttls(context=ctx)
                server.ehlo()
            server.login(str(cfg.get("username") or cfg["address"]), get_password(cfg))
            server.send_message(msg, to_addrs=rcpt)
    except Exception as e:
        raise _friendly(e, cfg) from None
    return {"ok": True, "to": rcpt}


def _imap(cfg: Dict[str, Any]) -> imaplib.IMAP4:
    box = imaplib.IMAP4_SSL(str(cfg["imap_host"]), int(cfg["imap_port"]), ssl_context=ssl.create_default_context(), timeout=30)
    box.login(str(cfg.get("username") or cfg["address"]), get_password(cfg))
    return box


def _decode(value: Any) -> str:
    try:
        return str(email.header.make_header(email.header.decode_header(str(value or "")))).replace("\r", "").replace("\n", " ").strip()
    except Exception:
        return str(value or "")


def _short_date(value: str) -> str:
    try:
        d = parsedate_to_datetime(value)
        return d.strftime("%b %d %H:%M")
    except Exception:
        return value[:16]


def inbox(limit: int = 30, folder: str = "INBOX") -> Dict[str, Any]:
    cfg = _need_config()
    try:
        box = _imap(cfg)
        try:
            typ, _ = box.select(folder, readonly=True)
            if typ != "OK":
                raise MailError(f"Could not open {folder}.")
            typ, data = box.uid("SEARCH", None, "ALL")
            uids = (data[0] or b"").split()[-max(1, min(limit, 100)):]
            items: List[Dict[str, Any]] = []
            if uids:
                spec = b",".join(uids).decode()
                typ, rows = box.uid("FETCH", spec, "(FLAGS BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])")
                for part in rows or []:
                    if not isinstance(part, tuple):
                        continue
                    meta = part[0].decode(errors="replace")
                    m = re.search(r"UID (\d+)", meta)
                    if not m:
                        continue
                    msg = email.message_from_bytes(part[1], policy=email.policy.compat32)
                    sender = _decode(msg.get("From", ""))
                    name, addr = (getaddresses([sender]) or [("", "")])[0]
                    items.append({"uid": m.group(1), "from": name or addr or sender, "address": addr,
                                  "subject": _decode(msg.get("Subject", "")) or "(no subject)",
                                  "date": _short_date(str(msg.get("Date", ""))), "unread": "\\Seen" not in meta})
            items.sort(key=lambda r: int(r["uid"]), reverse=True)
            return {"items": items, "folder": folder}
        finally:
            try:
                box.logout()
            except Exception:
                pass
    except Exception as e:
        raise _friendly(e, cfg) from None


_TAG = re.compile(r"<[^>]+>")
_STYLE = re.compile(r"(?is)<(script|style).*?</\1>")


def _plain(msg: email.message.Message) -> str:
    text = ""
    html = ""
    for part in msg.walk():
        if part.get_content_maintype() == "multipart" or part.get_filename():
            continue
        ctype = part.get_content_type()
        if ctype not in ("text/plain", "text/html"):
            continue
        try:
            payload = part.get_payload(decode=True) or b""
            raw = payload.decode(part.get_content_charset() or "utf-8", errors="replace")
        except Exception:
            continue
        if ctype == "text/plain" and not text:
            text = raw
        elif ctype == "text/html" and not html:
            html = raw
    if text:
        return text
    if html:
        import html as htmlmod
        out = _TAG.sub("", re.sub(r"(?i)<br\s*/?>|</p>|</div>|</tr>", "\n", _STYLE.sub("", html)))
        return re.sub(r"\n{3,}", "\n\n", htmlmod.unescape(out)).strip()
    return ""


def read(uid: str, folder: str = "INBOX") -> Dict[str, Any]:
    cfg = _need_config()
    if not re.fullmatch(r"\d+", str(uid)):
        raise MailError("Bad message number.")
    try:
        box = _imap(cfg)
        try:
            box.select(folder, readonly=True)
            typ, rows = box.uid("FETCH", str(uid), "(BODY.PEEK[])")
            raw = next((p[1] for p in rows or [] if isinstance(p, tuple)), None)
            if raw is None:
                raise MailError("That message is gone.")
            msg = email.message_from_bytes(raw, policy=email.policy.compat32)
            files = [_decode(p.get_filename()) for p in msg.walk() if p.get_filename()]
            return {"uid": str(uid), "from": _decode(msg.get("From", "")), "to": _decode(msg.get("To", "")),
                    "cc": _decode(msg.get("Cc", "")), "subject": _decode(msg.get("Subject", "")) or "(no subject)",
                    "date": _decode(msg.get("Date", "")), "message_id": str(msg.get("Message-ID", "")),
                    "reply_to": _decode(msg.get("Reply-To", "") or msg.get("From", "")),
                    "body": _plain(msg).replace("\r\n", "\n").replace("\r", "\n"), "attachments": files}
        finally:
            try:
                box.logout()
            except Exception:
                pass
    except Exception as e:
        raise _friendly(e, cfg) from None


def test_login() -> Dict[str, Any]:
    """Try both servers with the saved settings."""
    cfg = _need_config()
    try:
        box = _imap(cfg)
        box.logout()
        host, port, sec = cfg["smtp_host"], int(cfg["smtp_port"]), cfg.get("smtp_security", "ssl")
        ctx = ssl.create_default_context()
        server = smtplib.SMTP_SSL(host, port, context=ctx, timeout=30) if sec == "ssl" else smtplib.SMTP(host, port, timeout=30)
        with server:
            server.ehlo()
            if sec == "starttls":
                server.starttls(context=ctx)
                server.ehlo()
            server.login(str(cfg.get("username") or cfg["address"]), get_password(cfg))
    except Exception as e:
        raise _friendly(e, cfg) from None
    return {"ok": True}
