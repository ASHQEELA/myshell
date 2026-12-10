import io
import json

from myshell import taskrun


def run(state, *args):
    out, err = io.StringIO(), io.StringIO()
    code = taskrun.builtin_tasks(state, list(args), out, err)
    return code, out.getvalue(), err.getvalue()


class FakeState:
    def __init__(self):
        self.ran = []

    def execute(self, line, more=None):
        self.ran.append(line)
        return 0


def test_reads_all_sources(tmp_path, monkeypatch):
    (tmp_path / "Makefile").write_text("CC = gcc\n.PHONY: build\n# Build it\nbuild:\n\tcc x\ntest: build ## run tests\n\tpytest\n%.o: %.c\n\tcc\nVAR := 1\nbuild:\n\techo again\n")
    (tmp_path / "package.json").write_text(json.dumps({"scripts": {"dev": "vite", "lint": "eslint ."}}))
    (tmp_path / "yarn.lock").write_text("")
    (tmp_path / "justfile").write_text("# Deploy it\ndeploy env='x':\n  echo hi\n")
    (tmp_path / "pyproject.toml").write_text('[project]\nname="a"\n[project.scripts]\ntool = "pkg:main"\n[tool.poe.tasks]\nfmt = "black ."\n')
    t = {(x["source"], x["name"]): x for x in taskrun.find_tasks(str(tmp_path))}
    assert ("make", "build") in t and ("make", "test") in t
    assert ("make", "VAR") not in t and not [k for k in t if "%" in k[1] or k[1].startswith(".")]
    assert t[("make", "build")]["info"] == "Build it"
    assert t[("make", "test")]["info"] == "run tests"
    assert t[("npm", "dev")]["command"] == "yarn run dev"
    assert t[("just", "deploy")]["info"] == "Deploy it"
    assert t[("py", "tool")]["command"] == "tool"
    assert t[("poe", "fmt")]["command"] == "poe fmt"
    assert len([k for k in t if k == ("make", "build")]) == 1


def test_command_lists_dry_runs_and_runs(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    st = FakeState()
    code, _, err = run(st)
    assert code == 1 and "no Makefile" in err
    (tmp_path / "package.json").write_text(json.dumps({"scripts": {"dev": "vite"}}))
    code, out, _ = run(st)
    assert code == 0 and "dev" in out and "npm" in out
    code, out, _ = run(st, "-n", "dev")
    assert out.strip() == "npm run dev" and st.ran == []
    assert run(st, "dev", "--port", "1")[0] == 0 and st.ran == ["npm run dev --port 1"]
    code, _, err = run(st, "nope")
    assert code == 1 and "no task named nope" in err


def test_bad_json_and_empty(tmp_path):
    (tmp_path / "package.json").write_text("{oops")
    assert taskrun.find_tasks(str(tmp_path)) == []
