def test_a_plugin_adds_a_command(sh, dirs):
    home, work = dirs
    folder = home / ".myshell" / "plugins"
    folder.mkdir(parents=True)
    (folder / "hello.py").write_text(
        "def register(api):\n"
        "    @api.command('hello')\n"
        "    def hello(state, args, stdout, stderr):\n"
        "        print('hello', *args, file=stdout)\n"
        "        return 3\n"
        "    api.alias('hi', 'hello there')\n")
    out = sh("hello world; echo $?")
    assert out.out.splitlines() == ["hello world", "3"]


def test_a_broken_plugin_does_not_stop_the_shell(sh, dirs):
    home, work = dirs
    folder = home / ".myshell" / "plugins"
    folder.mkdir(parents=True)
    (folder / "bad.py").write_text("raise RuntimeError('boom')\n")
    (folder / "nofunc.py").write_text("x = 1\n")
    out = sh("echo still here")
    assert out.out.strip() == "still here"
    assert "plugin bad.py failed" in out.err and "plugin nofunc.py failed" in out.err


def test_plugin_new_writes_a_working_template(sh, dirs):
    home, work = dirs
    out = sh("plugin new greet; plugin reload; greet there")
    assert "greet: there" in out.out
    assert (home / ".myshell" / "plugins" / "greet.py").exists()


def test_plugin_new_rejects_bad_names(sh):
    assert sh("plugin new 'a b'").code == 2


def test_noplugins_env_skips_them(sh, dirs):
    home, work = dirs
    folder = home / ".myshell" / "plugins"
    folder.mkdir(parents=True)
    (folder / "hello.py").write_text("def register(api):\n    api.command('hello')(lambda s, a, o, e: 0)\n")
    out = sh("type hello", env={"MYSHELL_NOPLUGINS": "1"})
    assert out.code != 0 or "not found" in (out.out + out.err)


def test_plugin_list_and_dir(sh, dirs):
    out = sh("plugin dir; plugin list")
    assert ".myshell" in out.out and "No plugins" in out.out
