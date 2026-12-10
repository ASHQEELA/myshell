"""The db command: look inside a SQLite file. Tables, columns, rows, queries and CSV export.

The full-screen db program calls the same helpers through the engine.
"""
from __future__ import annotations

import csv
import os
import sqlite3
from typing import Any, Dict, List, Optional, TextIO

USAGE = """usage:
  db FILE                       list tables with row counts
  db FILE TABLE [-n COUNT]      show rows of a table
  db FILE "SQL"                 run a query and print the rows
  db FILE "SQL" --csv OUT.csv   save the rows as CSV
In the screen, db FILE opens a browser."""

MAX_ROWS = 1000


class DbError(Exception):
    """A message that is fit to show to the person."""


def connect(path: str, write: bool = False) -> sqlite3.Connection:
    if not os.path.isfile(path):
        raise DbError("%s: no such file" % path)
    try:
        uri = "file:%s?mode=%s" % (os.path.abspath(path).replace("\\", "/").replace("?", "%3f").replace("#", "%23"), "rw" if write else "ro")
        con = sqlite3.connect(uri, uri=True, timeout=2)
        con.execute("select count(*) from sqlite_master").fetchone()
        return con
    except sqlite3.Error as e:
        raise DbError("%s: %s" % (path, e))


def quote(name: str) -> str:
    return '"%s"' % name.replace('"', '""')


def tables(path: str) -> List[Dict[str, Any]]:
    con = connect(path)
    try:
        out: List[Dict[str, Any]] = []
        rows = con.execute("select name, type from sqlite_master where type in ('table','view') and name not like 'sqlite_%' order by type, name").fetchall()
        for name, kind in rows:
            try:
                n = con.execute("select count(*) from %s" % quote(name)).fetchone()[0]
            except sqlite3.Error:
                n = -1
            cols = [{"name": c[1], "type": c[2], "pk": bool(c[5])} for c in con.execute("pragma table_info(%s)" % quote(name))]
            out.append({"name": name, "kind": kind, "rows": n, "columns": cols})
        return out
    except sqlite3.Error as e:
        raise DbError(str(e))
    finally:
        con.close()


def _cell(v: Any) -> Any:
    if v is None:
        return None
    if isinstance(v, bytes):
        return "<%d bytes>" % len(v)
    return v


def query(path: str, sql: str, limit: int = MAX_ROWS, offset: int = 0) -> Dict[str, Any]:
    """Runs one statement read-only. Returns columns, rows and whether more rows exist."""
    sql = sql.strip().rstrip(";")
    if not sql:
        raise DbError("Type a query first.")
    con = connect(path)
    try:
        cur = con.execute(sql)
        cols = [d[0] for d in cur.description or []]
        if offset:
            cur.fetchmany(offset)
        rows = cur.fetchmany(limit + 1)
        more = len(rows) > limit
        return {"columns": cols, "rows": [[_cell(v) for v in r] for r in rows[:limit]], "more": more}
    except sqlite3.Error as e:
        raise DbError(str(e))
    finally:
        con.close()


def table_rows(path: str, table: str, limit: int = 200, offset: int = 0) -> Dict[str, Any]:
    names = [t["name"] for t in tables(path)]
    if table not in names:
        raise DbError("No table named %s." % table)
    return query(path, "select * from %s" % quote(table), limit, offset)


def export_csv(path: str, sql: str, out: str) -> int:
    res = query(path, sql, limit=10 ** 9)
    with open(out, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(res["columns"])
        w.writerows(res["rows"])
    return len(res["rows"])


def show(v: Any) -> str:
    return "NULL" if v is None else str(v).replace("\n", " ")


def format_table(columns: List[str], rows: List[List[Any]]) -> List[str]:
    cells = [[show(v) for v in r] for r in rows]
    widths = [min(40, max([len(c)] + [len(r[i]) for r in cells])) for i, c in enumerate(columns)]
    def line(vals: List[str]) -> str:
        return "  ".join((v[: widths[i] - 1] + "~" if len(v) > widths[i] else v).ljust(widths[i]) for i, v in enumerate(vals)).rstrip()
    return [line(columns), "  ".join("-" * w for w in widths)] + [line(r) for r in cells]


def builtin_db(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    rest = list(args)
    if not rest or rest[0] in ("-h", "--help"):
        print(USAGE, file=stdout if rest else stderr)
        return 0 if rest else 1
    count = 20
    csv_out: Optional[str] = None
    pos: List[str] = []
    i = 0
    while i < len(rest):
        a = rest[i]
        if a == "-n" and i + 1 < len(rest):
            try:
                count = max(1, int(rest[i + 1]))
            except ValueError:
                print("db: -n needs a number.", file=stderr)
                return 2
            i += 2
        elif a == "--csv" and i + 1 < len(rest):
            csv_out = rest[i + 1]
            i += 2
        else:
            pos.append(a)
            i += 1
    if not pos:
        print(USAGE, file=stderr)
        return 2
    path = os.path.expanduser(pos[0])
    try:
        if len(pos) == 1:
            for t in tables(path):
                print("%-24s %-5s %8s rows  %s" % (t["name"], t["kind"], t["rows"], ", ".join(c["name"] for c in t["columns"][:6])), file=stdout)
            return 0
        what = " ".join(pos[1:])
        names = [t["name"] for t in tables(path)]
        sql = "select * from %s" % quote(what) if what in names else what
        if csv_out:
            out = os.path.expanduser(csv_out)
            n = export_csv(path, sql, out)
            print("Saved %d rows to %s" % (n, out), file=stdout)
            return 0
        res = query(path, sql, limit=count)
        if not res["columns"]:
            print("The statement ran. It returned no rows.", file=stdout)
            return 0
        for ln in format_table(res["columns"], res["rows"]):
            print(ln, file=stdout)
        print("%d row%s%s" % (len(res["rows"]), "" if len(res["rows"]) == 1 else "s", "  (more rows exist. Use -n)" if res["more"] else ""), file=stdout)
        return 0
    except DbError as e:
        print("db: %s" % e, file=stderr)
        return 1
    except OSError as e:
        print("db: %s" % (e.strerror or e), file=stderr)
        return 1


BUILTINS = {"db": builtin_db}
