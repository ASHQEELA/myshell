"""Text helpers for the full-screen app: cell widths, cutting, wrapping and parsing output."""
import re
from typing import List, Tuple

from prompt_toolkit.formatted_text import ANSI
from prompt_toolkit.formatted_text.utils import split_lines
from prompt_toolkit.utils import get_cwidth

Frag = Tuple[str, str]
Line = List[Frag]

ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07")


def cells(text: str) -> int:
    return sum(get_cwidth(c) for c in text)


def fit(frags: Line, width: int, style: str = "") -> Line:
    """Cut or pad fragments to exactly width cells. A cut line ends with an ellipsis."""
    out, used = [], 0
    total = sum(cells(t) for _, t in frags)
    limit = width if total <= width else max(0, width - 1)
    for st, text in frags:
        keep = []
        for ch in text:
            w = get_cwidth(ch)
            if used + w > limit:
                break
            keep.append(ch)
            used += w
        if keep:
            out.append((st, "".join(keep)))
        if used >= limit:
            break
    if total > width and width > 0:
        out.append((frags[-1][0] if frags else style, "…"))
        used += 1
    if used < width:
        out.append((style, " " * (width - used)))
    return out


def wrap(frags: Line, width: int) -> List[Line]:
    """Break one logical line into rows no wider than width cells."""
    rows, row, used = [], [], 0
    for st, text in frags:
        buf = ""
        for ch in text:
            w = get_cwidth(ch)
            if used + w > width and (row or buf):
                if buf:
                    row.append((st, buf))
                rows.append(row)
                row, buf, used = [], "", 0
            if ch == " " and used == 0 and rows:
                continue  # a row that continues a wrapped line does not start with a space
            buf += ch
            used += w
        if buf:
            row.append((st, buf))
    rows.append(row)
    return rows


def parse_output(text: str) -> List[Line]:
    """Command output (which may hold color codes) as lines of styled fragments."""
    try:
        frags = [(s, t) for s, t, *_ in ANSI(text.replace("\r\n", "\n")).__pt_formatted_text__()]
    except Exception:
        frags = [("", ANSI_RE.sub("", text))]
    return [list(line) for line in split_lines(frags)]


def human_size(n: int) -> str:
    for unit in ("B", "K", "M", "G"):
        if n < 1024 or unit == "G":
            return f"{n}{unit}" if unit == "B" else f"{n:.0f}{unit}" if n >= 100 else f"{n:.1f}{unit}"
        n /= 1024
    return str(n)
