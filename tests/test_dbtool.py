import io
import sqlite3

import pytest

from myshell import dbtool


@pytest.fixture
def dbfile(tmp_path):
    p = tmp_path / "app.db"
    con = sqlite3.connect(p)
    con.execute("create table users (id integer primary key, name text, bio text)")
    con.executemany("insert into users (name, bio) values (?, ?)", [("ann", None), ("bob", "x" * 100), ("cy", "line\nbreak")])
    con.execute("create table blobs (b blob)")
    con.execute("insert into blobs values (?)", (b"\x00\x01\x02",))
    con.execute("create view v as select name from users")
    con.commit()
    con.close()
    return p


def run(*args):
    out, err = io.StringIO(), io.StringIO()
    code = dbtool.builtin_db(None, [str(a) for a in args], out, err)
    return code, out.getvalue(), err.getvalue()


def test_tables_lists_counts_and_columns(dbfile):
    t = {x["name"]: x for x in dbtool.tables(str(dbfile))}
    assert t["users"]["rows"] == 3 and t["v"]["kind"] == "view"
    assert [c["name"] for c in t["users"]["columns"]] == ["id", "name", "bio"]
    assert t["users"]["columns"][0]["pk"] is True


def test_query_limit_offset_and_blobs(dbfile):
    r = dbtool.query(str(dbfile), "select id from users order by id", limit=2)
    assert r["rows"] == [[1], [2]] and r["more"] is True
    r = dbtool.query(str(dbfile), "select id from users order by id", limit=2, offset=2)
    assert r["rows"] == [[3]] and r["more"] is False
    assert dbtool.query(str(dbfile), "select b from blobs")["rows"] == [["<3 bytes>"]]


def test_queries_are_read_only(dbfile):
    with pytest.raises(dbtool.DbError):
        dbtool.query(str(dbfile), "delete from users")
    assert dbtool.tables(str(dbfile))[-1]["rows"] >= 0
    assert {t["name"]: t["rows"] for t in dbtool.tables(str(dbfile))}["users"] == 3


def test_errors_are_plain(tmp_path, dbfile):
    with pytest.raises(dbtool.DbError, match="no such file"):
        dbtool.tables(str(tmp_path / "nope.db"))
    bad = tmp_path / "bad.db"
    bad.write_text("not a database at all")
    with pytest.raises(dbtool.DbError):
        dbtool.tables(str(bad))
    with pytest.raises(dbtool.DbError, match="No table"):
        dbtool.table_rows(str(dbfile), "zzz")
    with pytest.raises(dbtool.DbError):
        dbtool.query(str(dbfile), "select * from missing")
    with pytest.raises(dbtool.DbError, match="Type a query"):
        dbtool.query(str(dbfile), "  ;")


def test_command_lists_shows_queries_and_exports(dbfile, tmp_path):
    code, out, _ = run(dbfile)
    assert code == 0 and "users" in out and "3 rows" in out
    code, out, _ = run(dbfile, "users", "-n", 2)
    assert "ann" in out and "NULL" in out and "more rows exist" in out
    code, out, _ = run(dbfile, "select name from users where id = 2")
    assert "bob" in out and "1 row" in out
    csv_path = tmp_path / "o.csv"
    code, out, _ = run(dbfile, "select id, name from users", "--csv", csv_path)
    assert code == 0 and "Saved 3 rows" in out
    assert csv_path.read_text().splitlines()[0] == "id,name"
    code, _, err = run(dbfile, "select * from nope")
    assert code == 1 and err.startswith("db:")
    assert run()[0] == 1
    assert run(dbfile, "-n", "x")[0] == 2


def test_long_values_are_cut(dbfile):
    code, out, _ = run(dbfile, "select bio from users where id = 2")
    assert "~" in out
