"""Plugins: Python files in ~/.myshell/plugins that add commands.

A plugin file defines register(api). The api has:
    api.command("name")      a decorator. The function gets (state, args, stdout, stderr) and returns a status
    api.alias("name", "text")  adds an alias
    api.state                the shell state

Example, saved as ~/.myshell/plugins/hello.py:

    def register(api):
        @api.command("hello")
        def hello(state, args, stdout, stderr):
            print("hello", *args, file=stdout)
            return 0

Plugins run with your rights. Only keep files there that you trust.
Set MYSHELL_NOPLUGINS=1 to skip them."""
import importlib.util
import os
import sys
from typing import Callable, Dict, List, TextIO

from .paths import home_file

TEMPLATE = '''"""A myshell plugin. It adds the command "{name}". Run: {name} world"""


def register(api):
    @api.command("{name}")
    def run(state, args, stdout, stderr):
        print("{name}:", *(args or ["it works"]), file=stdout)
        return 0
'''


def plugin_dir() -> str:
    return os.environ.get("MYSHELL_PLUGINS") or os.path.join(home_file(".myshell"), "plugins")


class API:
    def __init__(self, state, builtins: Dict[str, Callable], source: str):
        self.state = state
        self.source = source
        self._builtins = builtins
        self.added = []  # type: List[str]

    def command(self, name: str):
        def wrap(func: Callable) -> Callable:
            self._builtins[name] = func
            self.added.append(name)
            return func
        return wrap

    def alias(self, name: str, text: str) -> None:
        self.state.aliases[name] = text


LOADED = {}  # type: Dict[str, List[str]]  # file name -> commands it added


def load_plugins(state, stderr: TextIO = sys.stderr) -> List[str]:
    """Load every plugin. A broken one prints a line and the rest still load."""
    from .builtins import BUILTINS
    if os.environ.get("MYSHELL_NOPLUGINS"):
        return []
    folder = plugin_dir()
    try:
        names = sorted(n for n in os.listdir(folder) if n.endswith(".py") and not n.startswith("_"))
    except OSError:
        return []
    loaded = []
    for name in names:
        path = os.path.join(folder, name)
        api = API(state, BUILTINS, name)
        try:
            spec = importlib.util.spec_from_file_location("myshell_plugin_" + name[:-3], path)
            if spec is None or spec.loader is None:
                raise ImportError("cannot read the file")
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            register = getattr(module, "register", None)
            if register is None:
                raise AttributeError("no register(api) function")
            register(api)
        except Exception as e:  # a plugin must never stop the shell
            print(f"myshell: plugin {name} failed: {type(e).__name__}: {e}", file=stderr)
            continue
        LOADED[name] = api.added
        loaded.append(name)
    return loaded


def builtin_plugin(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    """plugin list | dir | new NAME | reload"""
    action = args[0] if args else "list"
    if action == "dir":
        print(plugin_dir(), file=stdout)
        return 0
    if action == "list":
        if not LOADED:
            print(f"No plugins. Folder: {plugin_dir()}\nMake one with: plugin new NAME", file=stdout)
        for name, cmds in LOADED.items():
            print(f"{name}: {', '.join(cmds) or 'no commands'}", file=stdout)
        return 0
    if action == "new":
        if len(args) < 2 or not args[1].replace("_", "").isalnum():
            print("usage: plugin new NAME  (letters, digits and _)", file=stderr)
            return 2
        folder = plugin_dir()
        path = os.path.join(folder, args[1] + ".py")
        if os.path.exists(path):
            print(f"plugin: {path} already exists", file=stderr)
            return 1
        try:
            os.makedirs(folder, exist_ok=True)
            with open(path, "w", encoding="utf-8") as f:
                f.write(TEMPLATE.format(name=args[1]))
        except OSError as e:
            print(f"plugin: {e.strerror}", file=stderr)
            return 1
        print(f"Created {path}\nEdit it, then run: plugin reload", file=stdout)
        return 0
    if action == "reload":
        LOADED.clear()
        found = load_plugins(state, stderr)
        print(f"Loaded {len(found)} plugin(s).", file=stdout)
        return 0
    print("usage: plugin list | dir | new NAME | reload", file=stderr)
    return 2


BUILTINS = {"plugin": builtin_plugin}
