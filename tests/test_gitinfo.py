import shutil
import subprocess

import pytest

from myshell import gitinfo

pytestmark = pytest.mark.skipif(shutil.which("git") is None, reason="git is not installed")


def git(cwd, *args):
    subprocess.run(["git", "-c", "user.email=a@b.c", "-c", "user.name=t"] + list(args), cwd=cwd,
                   check=True, capture_output=True)


def test_parse_status_reads_branch_counts_and_files():
    out = gitinfo.parse_status("## main...origin/main [ahead 2, behind 1]\n M a.txt\nA  b.txt\n?? c.txt\n")
    assert out["branch"] == "main" and out["ahead"] == 2 and out["behind"] == 1
    assert [(f["path"], f["x"], f["y"]) for f in out["files"]] == [("a.txt", " ", "M"), ("b.txt", "A", " "), ("c.txt", "?", "?")]


def test_parse_status_handles_a_rename_and_a_new_repo():
    out = gitinfo.parse_status("## No commits yet on dev\nR  old.txt -> new.txt\n")
    assert out["branch"] == "dev" and out["files"][0]["path"] == "new.txt"


def test_status_outside_a_repo(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("GIT_CEILING_DIRECTORIES", str(tmp_path.parent))
    assert gitinfo.status()["repo"] is False


def test_stage_diff_and_unstage(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("GIT_CEILING_DIRECTORIES", str(tmp_path.parent))
    git(tmp_path, "init", "-q")
    (tmp_path / "a.txt").write_text("one\n")
    git(tmp_path, "add", "a.txt")
    git(tmp_path, "commit", "-qm", "first")
    (tmp_path / "a.txt").write_text("two\n")
    (tmp_path / "new.txt").write_text("hi\n")
    st = gitinfo.status()
    assert st["repo"] and {f["path"] for f in st["files"]} == {"a.txt", "new.txt"}
    assert any("+two" in line for line in gitinfo.diff("a.txt")["lines"])
    assert any("+hi" in line for line in gitinfo.diff("new.txt", untracked=True)["lines"])
    assert gitinfo.stage("a.txt", True)["ok"]
    staged = [f for f in gitinfo.status()["files"] if f["path"] == "a.txt"][0]
    assert staged["x"] == "M" and staged["y"] == " "
    assert gitinfo.stage("*", False)["ok"]
    assert [f for f in gitinfo.status()["files"] if f["path"] == "a.txt"][0]["x"] == " "
