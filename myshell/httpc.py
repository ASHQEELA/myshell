"""A small HTTP client for the http program and the http command.

Requests are saved in ~/.myshell/http.json. Only http and https addresses are allowed.
"""
from __future__ import annotations

import json
import os
import socket
import ssl
import time
import urllib.error
import urllib.request
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlsplit

METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]
MAX_BODY = 2 * 1024 * 1024
LOCAL_PREFIXES = ("localhost", "127.", "0.0.0.0", "[::1]", "192.168.", "10.")


class HttpError(Exception):
    """An error with a message that is fit to show to the person."""


def store_path() -> str:
    return os.path.join(os.path.expanduser("~"), ".myshell", "http.json")


def normalize_url(url: str) -> str:
    url = (url or "").strip()
    if not url:
        raise HttpError("Type an address first, such as example.com or localhost:8000.")
    if "://" not in url:
        url = ("http://" if url.lower().startswith(LOCAL_PREFIXES) else "https://") + url
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https"):
        raise HttpError("Only http and https addresses work. This one starts with %s." % parts.scheme)
    if not parts.hostname:
        raise HttpError("The address has no host name.")
    return url


def parse_headers(text: str) -> List[Tuple[str, str]]:
    out: List[Tuple[str, str]] = []
    for n, line in enumerate((text or "").splitlines(), 1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if ":" not in line:
            raise HttpError("Header line %d has no colon. Write it as Name: value." % n)
        k, v = line.split(":", 1)
        k = k.strip()
        if not k or any(c in k for c in " \t"):
            raise HttpError("Header line %d has a bad name." % n)
        out.append((k, v.strip()))
    return out


def _is_json(text: str) -> Optional[Any]:
    t = text.strip()
    if not t or t[0] not in "{[":
        return None
    try:
        return json.loads(t)
    except ValueError:
        return None


def _charset(content_type: str) -> str:
    for part in content_type.split(";")[1:]:
        k, _, v = part.strip().partition("=")
        if k.lower() == "charset" and v:
            return v.strip("\"' ")
    return "utf-8"


def _decode(raw: bytes, content_type: str) -> Tuple[str, bool]:
    """Returns the text and whether the data looks binary."""
    ct = content_type.lower()
    texty = ct.startswith("text/") or any(w in ct for w in ("json", "xml", "javascript", "html", "yaml", "x-www-form"))
    if not texty and b"\x00" in raw[:2048]:
        return "", True
    try:
        return raw.decode(_charset(content_type), errors="replace"), False
    except LookupError:
        return raw.decode("utf-8", errors="replace"), False


def _friendly(e: Exception, url: str, timeout: float) -> str:
    reason = getattr(e, "reason", e)
    host = urlsplit(url).hostname or url
    if isinstance(reason, socket.timeout) or isinstance(e, socket.timeout) or isinstance(e, TimeoutError):
        return "The server did not answer in %d seconds." % int(timeout)
    if isinstance(reason, socket.gaierror):
        return "Could not find the host %s. Check the spelling and your network." % host
    if isinstance(reason, ConnectionRefusedError):
        return "The connection was refused. Nothing is listening on %s at that port." % host
    if isinstance(reason, ssl.SSLCertVerificationError):
        return "The certificate of %s did not pass the check: %s" % (host, getattr(reason, "verify_message", reason))
    if isinstance(reason, ssl.SSLError):
        return "The secure connection to %s failed: %s" % (host, reason)
    if isinstance(reason, ConnectionResetError):
        return "The server closed the connection."
    return "The request failed: %s" % (reason,)


def request(method: str, url: str, headers: str = "", body: str = "", timeout: float = 20.0) -> Dict[str, Any]:
    method = (method or "GET").upper()
    if method not in METHODS:
        raise HttpError("Unknown method %s. Use one of %s." % (method, ", ".join(METHODS)))
    url = normalize_url(url)
    pairs = parse_headers(headers)
    names = {k.lower() for k, _ in pairs}
    data: Optional[bytes] = body.encode("utf-8") if body else None
    if data is not None and "content-type" not in names:
        pairs.append(("Content-Type", "application/json" if _is_json(body) is not None else "text/plain; charset=utf-8"))
    if "user-agent" not in names:
        pairs.append(("User-Agent", "myshell-http"))
    if "accept" not in names:
        pairs.append(("Accept", "*/*"))
    req = urllib.request.Request(url, data=data, method=method)
    for k, v in pairs:
        req.add_header(k, v)
    started = time.time()
    try:
        try:
            resp = urllib.request.urlopen(req, timeout=timeout)
        except urllib.error.HTTPError as e:  # 4xx and 5xx still carry a full answer
            resp = e
        with resp:
            raw = resp.read(MAX_BODY + 1)
            status = getattr(resp, "status", None) or resp.getcode()
            reason = getattr(resp, "reason", "") or ""
            heads = [[k, v] for k, v in resp.headers.items()]
            final = resp.geturl() if hasattr(resp, "geturl") else url
    except HttpError:
        raise
    except (urllib.error.URLError, OSError, ValueError) as e:
        raise HttpError(_friendly(e, url, timeout))
    ms = int((time.time() - started) * 1000)
    truncated = len(raw) > MAX_BODY
    raw = raw[:MAX_BODY]
    ctype = next((v for k, v in heads if k.lower() == "content-type"), "")
    text, binary = _decode(raw, ctype)
    parsed = None if binary else _is_json(text)
    if binary:
        text = "(binary data, %d bytes, %s)" % (len(raw), ctype or "no content type")
    elif parsed is not None:
        text = json.dumps(parsed, indent=2, ensure_ascii=False)
    return {"status": int(status), "reason": str(reason), "url": final, "redirected": final != url,
            "headers": heads, "body": text, "json": parsed is not None, "binary": binary,
            "size": len(raw), "ms": ms, "truncated": truncated, "type": ctype, "method": method}


# ---- saved requests

def load_saved() -> List[Dict[str, str]]:
    try:
        with open(store_path(), encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return []
    out = []
    for r in data.get("requests", []) if isinstance(data, dict) else []:
        if isinstance(r, dict) and r.get("name"):
            out.append({k: str(r.get(k, "")) for k in ("name", "method", "url", "headers", "body")})
    return out


def _write(items: List[Dict[str, str]]) -> None:
    path = store_path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump({"requests": items}, f, indent=2, ensure_ascii=False)
    os.replace(tmp, path)


def save_request(name: str, req: Dict[str, Any]) -> List[Dict[str, str]]:
    name = (name or "").strip()
    if not name:
        raise HttpError("Give the request a name.")
    item = {"name": name, "method": str(req.get("method", "GET")).upper(), "url": str(req.get("url", "")),
            "headers": str(req.get("headers", "")), "body": str(req.get("body", ""))}
    items = [r for r in load_saved() if r["name"] != name]
    items.append(item)
    items.sort(key=lambda r: r["name"].lower())
    try:
        _write(items)
    except OSError as e:
        raise HttpError("Could not save: %s" % e.strerror)
    return items


def delete_request(name: str) -> List[Dict[str, str]]:
    items = [r for r in load_saved() if r["name"] != name]
    try:
        _write(items)
    except OSError as e:
        raise HttpError("Could not save: %s" % e.strerror)
    return items
