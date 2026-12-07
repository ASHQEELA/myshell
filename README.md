<div align="center">

<img src="assets/logo.png" alt="myshell logo" width="96" height="96">

# myshell

**Your shell. Your workspace. Your way to learn.**

A cross-platform Unix-style shell in pure Python, with a full-screen terminal workspace and an interactive guide.

Run commands, write scripts, manage Git, test APIs and learn with Pip — without leaving your terminal.

[![PyPI](https://img.shields.io/pypi/v/myshell-py?color=4c8bf5&label=PyPI)](https://pypi.org/project/myshell-py/)
[![Python](https://img.shields.io/pypi/pyversions/myshell-py?color=4c8bf5)](https://pypi.org/project/myshell-py/)
[![CI](https://img.shields.io/github/actions/workflow/status/ASHQEELA/myshell/ci.yml?branch=main&label=CI)](https://github.com/ASHQEELA/myshell/actions/workflows/ci.yml)
[![Platforms](https://img.shields.io/badge/platforms-Linux%20%7C%20macOS%20%7C%20Windows-4c8bf5)](#versions-and-support)
[![License](https://img.shields.io/badge/license-Myshell-4c8bf5)](LICENSE)
[![Downloads](https://img.shields.io/pepy/dt/myshell-py?color=4c8bf5)](https://pepy.tech/project/myshell-py)

[Quick start](#quick-start) · [See it in action](#see-myshell-in-action) · [Feature gallery](docs/DEMOS.md) · [Reference](docs/REFERENCE.md) · [Changelog](CHANGELOG.md)

<img src="docs/demos/01-workspace.gif" alt="MyShell workspace: tabs, command search, variables, files and processes" width="900">

<sub>Explore files, processes, tabs and command search in one terminal workspace.</sub>

</div>

## Why myshell

- **Learn as you go.** Type `guide` and Pip, the shell mascot, teaches pipes, loops, functions and more with commands you run in place.
- **One screen for the day to day.** Files, commands, processes, schedule, git and variables sit in one window. Mouse and keyboard both work.
- **Same shell everywhere.** `ls`, `cat`, `grep`, `ps`, `top` and friends are built in, so scripts behave the same on Windows.
- **Small and open.** Pure Python on the shell side. The screen is TypeScript with Ink. Add your own commands with a plugin file.

## Quick start

```bash
pip install myshell-py
myshell
```

### Installation options

| Method | Command |
| --- | --- |
| uv (run once) | `uvx myshell-py` |
| uv (install) | `uv tool install myshell-py` |
| pipx | `pipx install myshell-py` |
| pip | `pip install myshell-py` |
| Scoop (Windows) | `scoop install myshell-py` after the bucket is set up, see [packaging](packaging/) |
| Homebrew | `brew install ASHQEELA/tap/myshell-py` after the tap is set up, see [packaging](packaging/) |
| Single file | Download for Windows, macOS or Linux from [Releases](https://github.com/ASHQEELA/myshell/releases). No Python needed. |

The package is `myshell-py`. It installs the commands `myshell` and `myshell-py`.

For the full-screen app install [Node.js](https://nodejs.org) 20 or newer. On Windows run `winget install OpenJS.NodeJS.LTS`. Without Node.js, myshell starts the plain prompt and tells you why.

### Launch MyShell

```
myshell                          start the full-screen app
myshell --classic                the plain prompt, no Node.js needed
myshell -c "echo hi"             run one command string
myshell script.msh a b           run a script. $1 is a, $2 is b
guide                            open Pip's lessons
```

## See MyShell in action

Six focused workflows complement the workspace preview above. Each is a silent, looping screen recording that plays inline.

### Shell commands & scripting

Chain commands with pipes, redirect output, run loops and `.msh` scripts, and recall commands from history.

<p align="center">
  <img src="docs/demos/02-shell-scripting.gif" alt="Shell pipelines, control flow, scripts and completion" width="900">
</p>

### Learn with Pip

Work through Pip’s pipes lesson and run the examples directly in the shell.

<p align="center">
  <img src="docs/demos/03-pip-learning.gif" alt="Pip interactive shell learning" width="900">
</p>

### Integrated Git

Inspect changes, stage files and create a local commit without leaving MyShell.

<p align="center">
  <img src="docs/demos/04-git-workflow.gif" alt="Git diff and staging" width="900">
</p>

### Code editing & execution

Edit a Python file, save it and run it with the built-in editor.

<p align="center">
  <img src="docs/demos/05-code-editor.gif" alt="Python editor and execution output" width="900">
</p>

### API testing & JSON exploration

Send a GET request to a local API, inspect the response, then navigate a sample JSON tree.

<p align="center">
  <img src="docs/demos/06-api-and-json.gif" alt="HTTP client and JSON tree viewer" width="900">
</p>

### Task automation

Run a background job and inspect scheduled tasks. The scheduler runs while MyShell is open.

<p align="center">
  <img src="docs/demos/07-task-automation.gif" alt="Background jobs and task scheduling" width="900">
</p>

[Explore all 28 feature demonstrations →](docs/DEMOS.md)

## More built-in applications

Beyond the featured code, HTTP and JSON tools, MyShell includes these six applications. Type the command to open one in the full-screen workspace.

| Command | What it does |
| --- | --- |
| `draw` | Block art canvas with drawing tools and PNG, SVG, ANSI or text export. |
| `mail` | IMAP inbox and SMTP email client. |
| `notes` | Tasks, notes, filters and search. |
| `play` | Snake and 2048, with saved high scores. |
| `calc` | Expression calculator with history and variables. |
| `timer` | Focus timer, countdown and stopwatch. |

<table>
<tr>
<td width="50%"><img src="assets/screens/draw.png" alt="Drawing studio"><br><b>Draw</b> — create block art.</td>
<td width="50%"><img src="assets/screens/themes.png" alt="MyShell theme previews"><br><b>Themes</b> — six built-in color schemes.</td>
</tr>
</table>

[All program details and screenshots](docs/REFERENCE.md#programs) · [All animated demos](docs/DEMOS.md)

## What you get

| Area | Highlights |
| --- | --- |
| Shell language | Pipes, lists, background jobs, `if` `while` `for` `case`, functions, here-documents, arithmetic, brace and parameter expansion |
| Full-screen app | Four panels, tabs, mouse, search palette, git panel, variables panel, output search and copy, live CPU and memory |
| Built in tools | `ls cat head tr grep wc cp mv rm mkdir touch sleep ps top kill edit nano` work on every system |
| Scheduler | `cron` and `at` tasks that run while myshell is open, with a log |
| Pip | Lessons, quiz, progress, tips on mistakes such as `Did you mean ...?` |
| Plugins | Drop a Python file in `~/.myshell/plugins` to add commands |
| Themes | Six themes for the prompt, the editor and the screen |
| Scripts | `myshell script.msh args`, `-c`, shebang lines and `~/.myshellrc` |

## Keys

| Key | Action |
| --- | --- |
| `Ctrl+K` | Search commands, history, files and actions |
| `Ctrl+R` | Search the history |
| `Ctrl+F` `Ctrl+P` `Ctrl+T` | Files, processes, schedule (also `F2` `F3` `F4`) |
| `Ctrl+B` | Git panel: stage, diff, commit |
| `Ctrl+O` | Aliases, variables and functions |
| `Ctrl+S` `Ctrl+Y` | Search the output, copy the last output |
| `Ctrl+N` `Alt+Left` `Alt+Right` | New tab, switch tab |
| `Ctrl+L` or `clear` | Clear the output |
| `Ctrl+G` or `F1` | All keys |
| `Ctrl+Q` | Quit |

## Versions and support

| Part | Supported |
| --- | --- |
| myshell | **0.10.0** (current). See the [changelog](CHANGELOG.md) and [releases](https://github.com/ASHQEELA/myshell/releases). |
| Python | 3.9, 3.10, 3.11, 3.12, 3.13. CI runs 3.9 and 3.13. |
| Node.js | 20 and 22 for the full-screen app. Optional. |
| Linux | Full job control. Tested on Ubuntu. |
| macOS | Full job control. Tested on the latest macOS. |
| Windows | Full-screen app and built-in tools. No job control: `&` runs in the foreground. |
| Terminals | Windows Terminal, iTerm2, GNOME Terminal, Alacritty, kitty and VS Code. Needs a UTF-8 font and true color for the best look. |

### Check your version

```
myshell --version
pip show myshell-py
```

### Upgrade

```
uv tool upgrade myshell
pipx upgrade myshell
pip install -U myshell
```

## Documentation

| Topic | Reference |
| --- | --- |
| Full-screen workspace | [Panels, controls and keyboard shortcuts](docs/REFERENCE.md#full-screen-app-details) |
| Pip | [Lessons, quizzes and progress](docs/REFERENCE.md#pip-the-guide) |
| Shell language | [Operators, quoting, expansions and builtins](docs/REFERENCE.md#shell-reference) |
| Scripts and jobs | [Scripts](docs/REFERENCE.md#scripts) · [Processes](docs/REFERENCE.md#processes) · [Scheduler](docs/REFERENCE.md#scheduler) |
| Extensibility | [Plugins](docs/REFERENCE.md#plugins) · [Prompt escapes and themes](docs/REFERENCE.md#prompt-escapes) |
| Development | [Architecture](docs/REFERENCE.md#layout) · [Tests](docs/REFERENCE.md#run-the-tests) · [Release](docs/REFERENCE.md#release) |
| Compatibility | [Known limits](docs/REFERENCE.md#limits) |
| Media | [Complete feature gallery](docs/DEMOS.md) |

## About the recordings

Captured from the v0.10.0 source release on Linux with Python 3.13 and Node.js 22. The source-run UI reports `vdev`. The main demos are edited from actual recordings, with short reading pauses; they are silent GIF loops, not simulated interfaces. The HTTP demo uses a local sample API, and the JSON viewer opens a sample file. Job control is platform-dependent. See the [feature gallery](docs/DEMOS.md#recording-notes) for scope and limitations of the original clips.

## Contributing

Issues and pull requests are welcome. Run `python -m pytest` and `python -m pyflakes myshell tests` before you open one. For the screen, run `cd ui && npm ci && npm test`.

## License

Free to use, copy, modify and share under the [Myshell License](LICENSE). You may not sell the software or sublicense it.
