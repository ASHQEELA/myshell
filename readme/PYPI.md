# myshell

A Unix-style shell in pure Python, with a full-screen terminal app and a built-in guide. It runs the same on Linux, macOS and Windows.

![myshell](https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/hero.png)

![demo](https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/demo.gif)

## Install

```
uvx myshell-py              run once
uv tool install myshell-py  install
pipx install myshell-py
pip install myshell-py
```

The package is `myshell-py`. It installs the commands `myshell` and `myshell-py`. Python 3.9 or newer. For the full-screen app install Node.js 20 or newer. Without Node.js, myshell starts the plain prompt.

```
myshell                 full-screen app
myshell --classic       plain prompt
myshell -c "echo hi"    run one command
myshell script.msh a b  run a script
guide                   Pip's lessons
```

## What you get

- Pipes, redirection, jobs, functions, scripts, cron and `at`.
- Built-in `ls`, `cat`, `grep`, `ps`, `top` and more, so scripts behave the same on Windows.
- A full-screen app with files, commands, processes, schedule and variables in one window.
- Programs: draw, code, mail, http, notes, json, play, calc, timer, disk, git, tail, watch, hosts, db (SQLite browser), docker, tasks and sim (a lite packet tracer).
- `dotenv` for .env files and `update` to check for a new version.
- Snippets (`snip`), archives (`zip`, `unzip`, `tar`) and `replace` across many files.
- Network tools (`net`), folder jump (`z`) and saved servers (`hosts`).
- Pip, the guide, with lessons you run in place.
- Plugins: add your own commands with one file.

![Network simulator](https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/sim.png)
![Git program](https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/git.png)

## Links

- [Full README and keys](https://github.com/ASHQEELA/myshell#readme)
- [Documentation](https://github.com/ASHQEELA/myshell)
- [Changelog](https://github.com/ASHQEELA/myshell/blob/main/CHANGELOG.md)
- [Releases](https://github.com/ASHQEELA/myshell/releases)
- [Report a problem](https://github.com/ASHQEELA/myshell/issues)
