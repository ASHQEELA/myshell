"""The engine behind the Ink screen: `myshell --rpc`.

The screen is a Node program. It starts this process and talks to it in JSON lines:

    screen -> engine   {"id": 3, "method": "run", "params": {"line": "ls"}}
    engine -> screen   {"id": 3, "result": {"status": 0}}  or  {"id": 3, "error": "why"}
    engine -> screen   {"event": "output", "id": 3, "data": "text"}   while a command runs

Standard input and output carry the protocol, so the engine keeps private copies of them
and points file descriptors 0, 1 and 2 at harmless places. Commands run with 1 and 2 pointed
at a pipe, so builtins and child programs both stream into "output" events."""
import io
import json
import os
import sys
import threading
import time
from typing import Any, Callable, Dict, List, Optional

from . import guide, history, procs, sched, theme
from .completion import complete_line
from .errors import ShellError, ShellExit
from .prompt import git_branch
from .state import ShellState

PROTOCOL = 1


def package_version() -> str:
    try:
        from importlib.metadata import version
        return version("myshell-py")
    except Exception:
        return "dev"


def debug(text: str) -> None:
    """Append to the file named by MYSHELL_RPC_LOG. The engine has no console, so this is how to see its errors."""
    path = os.environ.get("MYSHELL_RPC_LOG")
    if path:
        try:
            with open(path, "a", encoding="utf-8") as f:
                f.write(text.rstrip("\n") + "\n")
        except OSError:
            pass


class Channel:
    """Line-delimited JSON on private copies of the real stdin and stdout."""

    def __init__(self, rfile, wfile):
        self.rfile, self.wfile = rfile, wfile
        self.lock = threading.Lock()

    def send(self, obj: Dict[str, Any]) -> None:
        text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
        with self.lock:
            try:
                self.wfile.write(text + "\n")
                self.wfile.flush()
            except (OSError, ValueError) as e:
                debug(f"send failed: {e!r}")

    def lines(self):
        for line in self.rfile:
            line = line.strip()
            if line:
                yield line


def take_channel() -> Channel:
    """Keep the protocol on private descriptors and park 0, 1 and 2 on the null device."""
    rfile = io.TextIOWrapper(os.fdopen(os.dup(0), "rb"), encoding="utf-8", errors="replace")
    wfile = io.TextIOWrapper(os.fdopen(os.dup(1), "wb"), encoding="utf-8", errors="replace",
                             line_buffering=True, newline="\n")
    null_r = os.open(os.devnull, os.O_RDONLY)
    null_w = os.open(os.devnull, os.O_WRONLY)
    os.dup2(null_r, 0)
    os.dup2(null_w, 1)
    os.dup2(null_w, 2)
    os.close(null_r)
    os.close(null_w)
    sys.stdin = open(os.devnull)
    sys.stdout = sys.stderr = open(os.devnull, "w")
    return Channel(rfile, wfile)


def run_streamed(state: ShellState, line: str, emit: Callable[[str], None], stdin_fd: Optional[int] = None) -> int:
    """Run one line. Everything it prints goes to emit() as it happens. Returns the status."""
    read_fd, write_fd = os.pipe()
    use_in = stdin_fd is not None
    saved = {fd: os.dup(fd) for fd in ((0, 1, 2) if use_in and os.name != "nt" else (1, 2))}
    old = (sys.stdout, sys.stderr, sys.stdin)
    feed = None

    def pump() -> None:
        decoder = __import__("codecs").getincrementaldecoder("utf-8")(errors="replace")
        while True:
            try:
                chunk = os.read(read_fd, 8192)
            except OSError:
                break
            if not chunk:
                break
            text = decoder.decode(chunk)
            if text:
                emit(text)
        tail = decoder.decode(b"", final=True)
        if tail:
            emit(tail)

    reader = threading.Thread(target=pump, daemon=True)
    reader.start()
    writer = io.TextIOWrapper(os.fdopen(os.dup(write_fd), "wb"), encoding="utf-8",
                              errors="replace", line_buffering=True, newline="\n")
    status = 0
    try:
        os.dup2(write_fd, 1)
        os.dup2(write_fd, 2)
        if use_in:
            if os.name != "nt":
                os.dup2(stdin_fd, 0)  # programs the command starts read the same lines
            feed = io.TextIOWrapper(os.fdopen(os.dup(stdin_fd), "rb"), encoding="utf-8", errors="replace")
            sys.stdin = feed
        sys.stdout = sys.stderr = writer
        try:
            state.execute(line)
            status = state.last_status
        except ShellError as e:
            print(e)
            status = state.last_status = 2
        except KeyboardInterrupt:
            print("^C")
            status = 130
    finally:
        try:
            writer.flush()
        except Exception:
            pass
        sys.stdout, sys.stderr, sys.stdin = old
        if feed is not None:
            try:
                feed.close()
            except Exception:
                pass
        for fd, copy in saved.items():
            os.dup2(copy, fd)
            os.close(copy)
        writer.close()
        os.close(write_fd)
        reader.join(2.0)  # a background job may keep the pipe open. Do not wait for it forever
        try:
            os.close(read_fd)
        except OSError:
            pass
    return status


SLOW_METHODS = ("procs", "sched", "files", "sysinfo", "env_list", "git_status", "git_diff", "git_stage",
                "mail_config", "mail_setup", "mail_inbox", "mail_read", "mail_send",
                "http_send", "http_saved", "http_save", "http_delete",
                "notes_list", "notes_add", "notes_update", "notes_delete",
                "db_tables", "db_rows", "db_query", "db_export", "tasks_list")


def _error_text(e: Exception) -> str:
    from .httpc import HttpError
    from .mailer import MailError
    from .notesdb import NotesError
    from .dbtool import DbError
    return str(e) if isinstance(e, (MailError, HttpError, NotesError, DbError)) else f"{type(e).__name__}: {e}"


class Engine:
    def __init__(self, state: ShellState, channel: Channel):
        self.state = state
        self.chan = channel
        self.busy: Optional[threading.Thread] = None
        self.last_sample: List[procs.Proc] = []
        self.last_time = 0.0
        self.cpu: Dict[int, float] = {}
        self.done = threading.Event()
        self.exit_code = 0
        self.handlers: Dict[str, Callable[[Dict[str, Any]], Any]] = {
            "hello": self.hello, "welcome_seen": self.welcome_seen, "complete": self.complete, "history": self.history,
            "files": self.files, "chdir": self.chdir, "procs": self.procs,
            "signal": self.signal, "sched": self.sched, "cancel": self.cancel,
            "shutdown": self.shutdown, "stdin": self.stdin, "eof": self.eof,
            "git_status": self.git_status, "git_diff": self.git_diff, "git_stage": self.git_stage,
            "commands": self.commands, "sysinfo": self.sysinfo, "env_list": self.env_list,
            "mail_config": self.mail_config, "mail_setup": self.mail_setup, "mail_inbox": self.mail_inbox,
            "mail_read": self.mail_read, "mail_send": self.mail_send,
            "http_send": self.http_send, "http_saved": self.http_saved, "http_save": self.http_save, "http_delete": self.http_delete,
            "notes_list": self.notes_list, "notes_add": self.notes_add, "notes_update": self.notes_update, "notes_delete": self.notes_delete,
            "db_tables": self.db_tables, "db_rows": self.db_rows, "db_query": self.db_query, "db_export": self.db_export,
            "tasks_list": self.tasks_list,
        }
        from .sysstats import Sampler
        self.sampler = Sampler()
        self.stdin_w: Optional[int] = None
        self.stdin_lock = threading.Lock()

    # --- plumbing
    def serve(self) -> int:
        """Read requests on a helper thread. The main thread waits, so `exit` ends the engine at once."""
        def read_loop() -> None:
            try:
                for raw in self.chan.lines():
                    try:
                        msg = json.loads(raw)
                    except ValueError:
                        self.chan.send({"error": "bad json"})
                        continue
                    debug(f"request {raw[:200]}")
                    self.dispatch(msg)
                    if self.done.is_set():
                        break
            finally:
                self.done.set()  # the screen closed the pipe
        threading.Thread(target=read_loop, daemon=True).start()
        self.done.wait()
        return self.exit_code

    def dispatch(self, msg: Dict[str, Any]) -> None:
        rid, method = msg.get("id"), msg.get("method")
        params = msg.get("params") or {}
        if method == "run":
            cols = params.get("columns")
            if isinstance(cols, int) and 20 <= cols <= 500:
                os.environ["COLUMNS"] = str(cols)
            self.start_run(rid, str(params.get("line", "")))
            return
        handler = self.handlers.get(str(method))
        if method in SLOW_METHODS and handler is not None:
            # slow reads must not hold up keystroke requests behind them
            threading.Thread(target=self._answer, args=(rid, handler, params), daemon=True).start()
            return
        if handler is None:
            self.chan.send({"id": rid, "error": f"unknown method {method}"})
            return
        try:
            self.chan.send({"id": rid, "result": handler(params)})
        except Exception as e:  # one bad request must not stop the engine
            self.chan.send({"id": rid, "error": f"{type(e).__name__}: {e}"})

    def _answer(self, rid: Any, handler: Callable[[Dict[str, Any]], Any], params: Dict[str, Any]) -> None:
        try:
            self.chan.send({"id": rid, "result": handler(params)})
        except Exception as e:
            self.chan.send({"id": rid, "error": _error_text(e)})

    # --- running commands
    def start_run(self, rid: Any, line: str) -> None:
        if self.busy is not None and self.busy.is_alive():
            self.chan.send({"id": rid, "error": "a command is still running"})
            return
        r, w = os.pipe()
        with self.stdin_lock:
            self.stdin_w = w
        self.busy = threading.Thread(target=self._run, args=(rid, line, r), daemon=True)
        self.busy.start()

    def _run(self, rid: Any, line: str, stdin_r: Optional[int] = None) -> None:
        started = time.monotonic()
        status, leave = 0, None
        if line.strip():
            try:
                history.add(line)
            except Exception:
                pass
        try:
            status = run_streamed(self.state, line,
                                  lambda text: self.chan.send({"event": "output", "id": rid, "data": text}),
                                  stdin_r)
        except ShellExit as e:
            leave = e.code
            status = e.code
        except Exception as e:
            import traceback
            debug(traceback.format_exc())
            self.chan.send({"event": "output", "id": rid, "data": f"{type(e).__name__}: {e}\n"})
            status = 1
        self.eof({})
        if stdin_r is not None:
            try:
                os.close(stdin_r)
            except OSError:
                pass
        self.state.last_status = status
        try:
            self.state.save_history()
        except Exception:
            pass
        self.chan.send({"id": rid, "result": {
            "status": status, "cwd": self._cwd(), "branch": self._branch(),
            "seconds": round(time.monotonic() - started, 3), "theme": theme.active().name,
            "exit": leave}})
        if leave is not None:
            self.exit_code = leave
            self.done.set()

    @staticmethod
    def _cwd() -> str:
        try:
            return os.getcwd()
        except OSError:
            return os.environ.get("PWD", "")

    @staticmethod
    def _branch() -> str:
        try:
            return git_branch() or ""
        except Exception:
            return ""

    # --- requests
    def hello(self, p: Dict[str, Any]) -> Dict[str, Any]:
        return {"protocol": PROTOCOL, "version": package_version(), "cwd": self._cwd(),
                "branch": self._branch(), "theme": theme.active().name,
                "platform": sys.platform, "home": os.path.expanduser("~"),
                "status": self.state.last_status,
                "history": self.history({})["items"][-200:],
                "firstRun": guide.first_run() and guide.guide_enabled(self.state)}

    def welcome_seen(self, p: Dict[str, Any]) -> Dict[str, Any]:
        guide.mark_welcomed(package_version())
        return {"ok": True}

    def history(self, p: Dict[str, Any]) -> Dict[str, Any]:
        try:
            return {"items": list(history.entries())}
        except Exception:
            return {"items": []}

    def complete(self, p: Dict[str, Any]) -> Dict[str, Any]:
        before = str(p.get("line", ""))[:int(p.get("cursor", 10 ** 6))]
        start, found = complete_line(self.state, before)
        return {"start": start, "items": sorted(found)[:200]}

    def files(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from .tui import list_dir
        path = os.path.expanduser(str(p.get("path") or self._cwd()))
        rows = list_dir(path, bool(p.get("hidden")))
        return {"cwd": os.path.abspath(path),
                "entries": [{"name": n, "kind": k, "size": s} for n, k, s in rows]}

    def chdir(self, p: Dict[str, Any]) -> Dict[str, Any]:
        old = self._cwd()
        os.chdir(os.path.expanduser(str(p.get("path"))))
        os.environ["OLDPWD"], os.environ["PWD"] = old, self._cwd()
        return {"cwd": self._cwd(), "branch": self._branch()}

    def procs(self, p: Dict[str, Any]) -> Dict[str, Any]:
        now_t = time.monotonic()
        now = procs.list_processes()
        if self.last_sample and now_t > self.last_time:
            self.cpu = procs.cpu_percent(self.last_sample, now, now_t - self.last_time)
        self.last_sample, self.last_time = now, now_t
        rows = [{"pid": q.pid, "ppid": q.ppid, "name": q.name, "rss": q.rss_kb,
                 "cpu": round(self.cpu.get(q.pid, 0.0), 1), "state": q.state} for q in now]
        return {"procs": rows, "hasCpu": bool(self.cpu), "jobs": self._jobs()}

    def _jobs(self) -> List[str]:
        from .builtins import builtin_jobs
        buf = io.StringIO()
        try:
            builtin_jobs(self.state, [], buf, buf)
        except Exception:
            return []
        return [ln for ln in buf.getvalue().splitlines() if ln.strip()]

    def signal(self, p: Dict[str, Any]) -> Dict[str, Any]:
        import signal as sig
        name = str(p.get("signal", "term")).lower()
        number = int(sig.SIGTERM) if name == "term" else int(getattr(sig, "SIGKILL", sig.SIGTERM))
        procs._send(int(p["pid"]), number)
        return {"ok": True}

    def sched(self, p: Dict[str, Any]) -> Dict[str, Any]:
        import datetime as dt
        data = sched.load()
        now = dt.datetime.now()
        cron = []
        for t in data["cron"]:
            try:
                nxt = sched.CronSpec(t["expr"]).next_after(now)
                when = nxt.strftime("%a %H:%M") if nxt else "never"
            except sched.CronError:
                when = "bad"
            cron.append({"id": t["id"], "expr": t["expr"], "cmd": t["cmd"], "next": when})
        at = [{"id": j["id"], "cmd": j["cmd"],
               "when": dt.datetime.fromtimestamp(j["when"]).strftime("%a %H:%M")}
              for j in sorted(data["at"], key=lambda j: j["when"])]
        try:
            with open(sched.log_file(), encoding="utf-8", errors="replace") as f:
                log = f.read().splitlines()[-6:]
        except OSError:
            log = []
        return {"cron": cron, "at": at, "log": log, "notices": sched.SCHEDULER.take_notices()}

    def stdin(self, p: Dict[str, Any]) -> Dict[str, Any]:
        """Feed one line to the running command."""
        with self.stdin_lock:
            w = self.stdin_w
        if w is None:
            return {"ok": False}
        try:
            os.write(w, str(p.get("data", "")).encode("utf-8"))
        except OSError:
            return {"ok": False}
        return {"ok": True}

    def eof(self, p: Dict[str, Any]) -> Dict[str, Any]:
        """End of input for the running command."""
        with self.stdin_lock:
            w, self.stdin_w = self.stdin_w, None
        if w is not None:
            try:
                os.close(w)
            except OSError:
                pass
        return {"ok": w is not None}

    def cancel(self, p: Dict[str, Any]) -> Dict[str, Any]:
        self.eof({})  # a command waiting for a line stops when its input ends
        count = 0
        for q in procs.descendants(procs.list_processes(), os.getpid()):
            if q.pid != os.getpid():
                try:
                    procs._send(q.pid, 15)
                    count += 1
                except OSError:
                    pass
        return {"stopped": count}

    def git_status(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import gitinfo
        return gitinfo.status()

    def git_diff(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import gitinfo
        return gitinfo.diff(str(p.get("path", "")), bool(p.get("staged")), bool(p.get("untracked")))

    def git_stage(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import gitinfo
        return gitinfo.stage(str(p.get("path", "*")), bool(p.get("on", True)))

    def sysinfo(self, p: Dict[str, Any]) -> Dict[str, Any]:
        return self.sampler.snapshot()

    # --- mail (see mailer.py). Every call talks to a server, so all of them run on worker threads.
    def mail_config(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import mailer
        out = mailer.public_config()
        guess = mailer.preset_for(str(p.get("address", ""))) if p.get("address") else {}
        out["preset"] = {k: v for k, v in guess.items() if k != "note"}
        out["preset_note"] = guess.get("note", "")
        return out

    def mail_setup(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import mailer
        out = mailer.save_config(p.get("values") or {}, p.get("password") or None)
        if p.get("test"):
            mailer.test_login()
        return out

    def mail_inbox(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import mailer
        return mailer.inbox(int(p.get("limit", 30)), str(p.get("folder", "INBOX")))

    def mail_read(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import mailer
        return mailer.read(str(p.get("uid", "")), str(p.get("folder", "INBOX")))

    def mail_send(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import mailer
        return mailer.send(str(p.get("to", "")), str(p.get("subject", "")), str(p.get("body", "")), str(p.get("cc", "")),
                           [str(a) for a in p.get("attachments") or []], str(p.get("reply_to_id", "")))

    # --- http requests (httpc.py) and notes (notesdb.py)
    def http_send(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import httpc
        return httpc.request(str(p.get("method", "GET")), str(p.get("url", "")), str(p.get("headers", "")),
                             str(p.get("body", "")), float(p.get("timeout", 20)))

    def _dbpath(self, p: Dict[str, Any]) -> str:
        path = os.path.expanduser(str(p.get("path", "")))
        return path if os.path.isabs(path) else os.path.join(os.getcwd(), path)

    def db_tables(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import dbtool
        return {"tables": dbtool.tables(self._dbpath(p))}

    def db_rows(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import dbtool
        return dbtool.table_rows(self._dbpath(p), str(p.get("table", "")), int(p.get("limit", 200)), int(p.get("offset", 0)))

    def db_query(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import dbtool
        return dbtool.query(self._dbpath(p), str(p.get("sql", "")), int(p.get("limit", 200)), int(p.get("offset", 0)))

    def db_export(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import dbtool
        out = os.path.expanduser(str(p.get("out", "")))
        out = out if os.path.isabs(out) else os.path.join(os.getcwd(), out)
        return {"rows": dbtool.export_csv(self._dbpath(p), str(p.get("sql", "")), out), "path": out}

    def tasks_list(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import taskrun
        return {"tasks": taskrun.find_tasks(os.getcwd())}

    def http_saved(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import httpc
        return {"items": httpc.load_saved()}

    def http_save(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import httpc
        return {"items": httpc.save_request(str(p.get("name", "")), p.get("request") or {})}

    def http_delete(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import httpc
        return {"items": httpc.delete_request(str(p.get("name", "")))}

    def notes_list(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import notesdb
        return {"items": notesdb.load()}

    def notes_add(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import notesdb
        return {"item": notesdb.add(str(p.get("kind", "task")), str(p.get("title", "")), str(p.get("body", "")))}

    def notes_update(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import notesdb
        return {"item": notesdb.update(int(p.get("id", 0)), p.get("fields") or {})}

    def notes_delete(self, p: Dict[str, Any]) -> Dict[str, Any]:
        from . import notesdb
        return {"items": notesdb.delete(int(p.get("id", 0)))}

    def env_list(self, p: Dict[str, Any]) -> Dict[str, Any]:
        """Aliases, variables and functions for the Env panel."""
        st = self.state
        shell = {k: v for k, v in st.variables.items()}
        exported = {k: v for k, v in os.environ.items() if k not in shell}
        return {"aliases": [{"name": k, "value": v} for k, v in sorted(st.aliases.items())],
                "vars": [{"name": k, "value": v, "exported": k in exported}
                         for k, v in sorted({**shell, **exported}.items())],
                "functions": sorted(st.functions)}

    def commands(self, p: Dict[str, Any]) -> Dict[str, Any]:
        """Names the palette offers: builtins, aliases and functions."""
        from .builtins import BUILTINS
        names = set(BUILTINS) | set(self.state.aliases) | set(self.state.functions)
        return {"names": sorted(names)}

    def shutdown(self, p: Dict[str, Any]) -> Dict[str, Any]:
        self.done.set()
        return {"ok": True}


def serve(state: ShellState, use_rc: bool = True) -> int:
    """Run the engine until the screen closes the pipe or sends shutdown."""
    if use_rc and os.path.isfile(state.rc_file):
        from .builtins import source_file
        try:
            source_file(state, state.rc_file, io.StringIO())
        except Exception:
            pass
        state.last_status = 0
    state.load_history()
    os.environ["MYSHELL_FORCE_COLOR"] = "1"  # the screen draws colors, so Pip may too
    channel = take_channel()
    sched.start_background()
    try:
        return Engine(state, channel).serve()
    finally:
        sched.SCHEDULER.stop()
        try:
            state.save_history()
        except Exception:
            pass
