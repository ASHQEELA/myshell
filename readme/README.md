<div align="center">

<img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/logo.png" alt="myshell logo" width="96" height="96">

# myshell

**A Unix-style shell in pure Python, with a full-screen terminal app and a built-in guide.**

Pipes, jobs, scripts, cron, git panel and a friendly mascot. It runs the same on Linux, macOS and Windows.

[![PyPI](https://img.shields.io/pypi/v/myshell-py?color=4c8bf5&label=PyPI)](https://pypi.org/project/myshell-py/)
[![Python](https://img.shields.io/pypi/pyversions/myshell-py?color=4c8bf5)](https://pypi.org/project/myshell-py/)
[![CI](https://img.shields.io/github/actions/workflow/status/ASHQEELA/myshell/ci.yml?branch=main&label=CI)](https://github.com/ASHQEELA/myshell/actions/workflows/ci.yml)
[![Platforms](https://img.shields.io/badge/platforms-Linux%20%7C%20macOS%20%7C%20Windows-4c8bf5)](#versions-and-support)
[![License](https://img.shields.io/badge/license-Myshell-4c8bf5)](LICENSE)
[![Downloads](https://img.shields.io/pepy/dt/myshell-py?color=4c8bf5)](https://pepy.tech/project/myshell-py)

[Install](#install) · [Screens](#screens) · [Features](#what-you-get) · [Keys](#keys) · [Pip](#pip-the-guide) · [Plugins](#plugins) · [Versions](#versions-and-support) · [Changelog](https://github.com/ASHQEELA/myshell/blob/main/CHANGELOG.md)

<br>

<img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/hero.png" alt="myshell full-screen app with files, commands, processes and schedule" width="900">

<br>

<img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/demo.gif" alt="Recording of myshell: an array, process substitution, a side by side diff, a web server and the network simulator" width="720">

</div>

## Why myshell

- **Learn as you go.** Type `guide` and Pip, the shell mascot, teaches pipes, loops, functions and more with commands you run in place.
- **One screen for the day to day.** Files, commands, processes, schedule, git and variables sit in one window. Mouse and keyboard both work.
- **Same shell everywhere.** `ls`, `cat`, `grep`, `ps`, `top` and friends are built in, so scripts behave the same on Windows.
- **Small and open.** Pure Python on the shell side. The screen is TypeScript with Ink. Add your own commands with a plugin file.

## Install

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

### Quick start

```
myshell                          start the full-screen app
myshell --classic                the plain prompt, no Node.js needed
myshell -c "echo hi"             run one command string
myshell script.msh a b           run a script. $1 is a, $2 is b
guide                            open Pip's lessons
```

## Screens

### Git, search and the guide

<table>
<tr>
<td width="50%"><img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/git.png" alt="Git panel with a diff"><br><b>Git panel</b> (<code>Ctrl+B</code>). Stage files, read the diff and commit without leaving the screen.</td>
<td width="50%"><img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/palette.png" alt="Search palette"><br><b>Search</b> (<code>Ctrl+K</code>). Find commands, history, files and actions by a few letters.</td>
</tr>
</table>

<img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/guide.png" alt="Pip guide menu with 13 lessons" width="900">

**Pip, the guide.** Thirteen lessons, a cheat sheet and a quiz. Run `guide` in the app or in the plain prompt.

### First start

The first time you open myshell on a computer, Pip welcomes you with a short tour. It has five pages: your shell, this screen, the small programs and the lessons. Press `Enter` for the next page or `Esc` to skip. Type `welcome` any time to see it again. In the plain prompt, Pip prints the same welcome once.

<img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/welcome.png" alt="Pip welcomes you to myshell" width="900">

The header shows the time of day, so you can keep an eye on it while you work.

### Themes

Six themes: `default`, `ocean`, `forest`, `sunset`, `light` and `mono`. Switch with `theme NAME`. Every text color passes a 4.5:1 contrast check.

<img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/themes.png" alt="Ocean, sunset and light themes" width="700">

## Programs

Nine small programs open inside the screen. Type the name.

<img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/draw.png" alt="Draw program with a block art canvas" width="900">

**draw**. A block art canvas. Draw with the mouse or the arrow keys.
- Tools: pen, eraser, fill, line, rectangle, box, color picker.
- Sixteen colors. Undo and redo.
- Save as `.txt`, `.ans`, `.svg` or `.png`. A saved `.png` opens again for editing.
- Run `draw art.png` to open a file.

<img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/code.png" alt="Code editor with output pane" width="900">

**code**. An editor with color for Python, JavaScript and shell.
- `Ctrl+S` saves. `Ctrl+R` or `F5` runs the file and shows the output below.
- `Ctrl+F` finds. `Ctrl+G` goes to a line. `Ctrl+Z` and `Ctrl+Y` undo and redo.
- `Ctrl+T` shows or hides the output. `Esc` leaves. Press it twice with unsaved changes.
- Run `code app.py` to open a file.

<img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/mail.png" alt="Mail inbox and reading pane" width="900">

**mail**. Read your inbox with IMAP. Send with SMTP.
- Press `s` for the account form. Gmail, Outlook, Yahoo and iCloud fill in the servers for you.
- Use an app password, not your normal password. Gmail and Outlook require one.
- The password goes to your system keyring. Without a keyring it goes to `~/.myshell/mail.json` with owner-only rights. You can also set `MYSHELL_MAIL_PASSWORD`.
- Keys: `Enter` read, `c` write, `r` reply, `u` refresh, `Esc` leave.
- In the plain prompt: `mail inbox`, `mail read 3`, `mail send you@example.com -s "Hi" -m "Text"`.

<img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/http.png" alt="HTTP request program with a JSON reply" width="900">

**http**. Send a request and read the reply. It works like a small Postman.
- Pick the method, type the address, add headers and a body. `Ctrl+R` or `F5` sends.
- JSON replies are formatted and colored. `Ctrl+H` shows the reply headers. `Ctrl+Y` copies the body.
- `Ctrl+S` saves the request with a name. `Ctrl+O` opens the saved ones. They live in `~/.myshell/http.json`.
- Addresses such as `localhost:8000` use http. All others use https. Redirects are followed.
- In the plain prompt: `http example.com`, `http POST localhost:8000/api -d '{"a": 1}' -H "X-Key: abc"`, and `-i` to print the headers.

<img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/notes.png" alt="Notes program with tasks and a note" width="900">

**notes**. Tasks and notes in one list.
- `a` adds a task. `n` writes a note with a title and text. `Space` ticks a task. `e` edits. `d` twice deletes.
- `Tab` switches between All, Open, Done and Notes. `/` searches titles and text. `c` clears ticked tasks.
- Everything lives in `~/.myshell/notes.json`.
- In the plain prompt: `notes add buy milk`, `notes done 1`, `notes note Ideas -m text`, `notes rm 2`.

<img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/json.png" alt="JSON tree viewer" width="900">

**json**. Browse a JSON file as a tree. Run `json response.json`.
- `→` opens a node and `←` closes it. `e` opens everything. `c` closes everything.
- `/` searches keys and values. `n` and `N` jump between matches.
- `y` copies the path, such as `$.profile.links.site`. `Y` copies the value.

<img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/play.png" alt="2048 game" width="900">

**play**. Two games: snake and 2048. Run `play`, `play snake` or `play 2048`.
- Arrow keys or `WASD` move. `r` starts again. `p` pauses snake. `Esc` goes back to the menu.
- Best scores are kept in `~/.myshell/scores.json`.

<img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/calc.png" alt="Calculator with history" width="900">

**calc**. A calculator with history.
- Use `+ - * / // % ^`, brackets and `sqrt sin cos tan log ln abs round floor ceil exp`. Constants are `pi`, `e` and `tau`.
- The last answer is `ans`. Set a name with `x = 12`.
- In the plain prompt: `calc 2 * (3 + 4)`.

<img src="https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/timer.png" alt="Countdown timer with big digits" width="900">

**timer**. Focus timer with breaks and a stopwatch.
- `Space` starts and pauses. `Tab` changes between Focus (25 minutes), Short break, Long break and Stopwatch. `+` and `-` change the minutes.
- Run `timer 10m`, `timer 90s` or `timer 1h30m` for a countdown. The terminal bell rings when time is up.

These names replace other commands with the same name inside the screen, such as `play` from SoX. Use the full path to run those.

## Tabs

Each tab ends with three dots. They show on the open tab and on the tab under the mouse.

- Click the dots to open the tab menu. It has wider, narrower, fit to name, reset every width, move left, move right, new tab, close this tab and close the other tabs.
- `Alt+W` makes the open tab 4 columns wider. `Alt+N` makes it 4 narrower. Width runs from 6 to 40.
- Drag the last column of a tab, then release where the tab should end.
- A name too long for its tab is cut with `…`. A short name is padded.
- Rename a tab from Ctrl+K or the tab menu. The name comes back at the next start.
- Drag a tab by its name onto another tab to move it. Middle click a tab to close it.

![Tab width](https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/tabs.png)

## Simulator files and packets

- `t` on the map lists every frame of the last ping or traceroute, with the sender, the receiver and the packet type. `↑↓` scroll the list.
- `f` exports the map to a file, `i` imports one. Paths are relative to your folder. An existing file is never overwritten.
- `tracert HOST` on a PC and `traceroute HOST` on a router show the route.

## Markdown preview

In a markdown file open with `code FILE.md`, press `Ctrl+P` to see the rendered text beside the editor. Press it again to hide it.

- The preview follows the cursor and updates as you type.
- It draws headings, bold, emphasis, inline code, links, lists, task lists, quotes, rules, code blocks and tables.
- A click on the preview does nothing. Click and type in the editor on the left.

## Diff viewer

`diffview A B` (short form `dv`) compares two text files side by side. `diffview` alone shows what git sees changed.

- `diffview` is the working tree against HEAD. `diffview --staged` shows staged changes. `diffview main` compares with a revision.
- Removed lines sit on the left, added lines on the right, each with its line number.
- `↑↓` scroll. `n` and `p` jump between changes. `[` and `]` switch file. `f` shows the whole file or folds long unchanged runs. `←→` move sideways.
- Binary files, new files and renames get a note instead of lines.

## Bash compatibility

myshell reads bash-style scripts. A suite of 122 scripts runs through both bash and myshell, and the output and exit code must match. All 122 match.

| Area | Matching | Cases |
|---|---|---|
| quoting | 7 | 7 |
| variables | 9 | 9 |
| expansion | 17 | 17 |
| redirect | 11 | 11 |
| pipes | 5 | 5 |
| control | 17 | 17 |
| functions | 6 | 6 |
| arrays | 24 | 24 |
| builtins | 11 | 11 |
| tools | 15 | 15 |
| **All** | **122** | **122** |

The suite covers common script features. It is not all of bash. `select`, coprocesses, `trap` on ERR, and many `shopt` options are not covered.

Run it yourself with `python tests/compat/run.py` (add `-v` to see each failure, `--md` for the table). Add a case to `tests/compat/cases.py` to track a script you need. The suite needs bash, so it runs on Linux and macOS.

### How it compares

| | myshell | fish | nushell | xonsh |
|---|---|---|---|---|
| Runs bash-style scripts | mostly | no | no | no |
| Native on Windows, no WSL | yes | no | yes | yes |
| Full-screen UI with tabs, split view and built-in tools | yes | no | no | no |
| Install | `pip install myshell-py` | system package | system package | `pip install xonsh` |

fish and nushell use their own syntax. xonsh is a superset of Python. Check each project for its current state before you rely on this table.

## Serve a folder

`serve [FOLDER] [-p PORT] [--lan] [--hidden]` shares a folder over HTTP.

- Default port 8000. If it is taken, the next free port is used.
- Only this computer reaches it. `--lan` or the `l` key opens it to your network, with a warning line.
- Folders show a file list. `index.html` is served when present. Dotfiles are hidden until you press `h`.
- The screen lists every request with status, size and time. `c` copies the address, `x` clears the log, Esc stops the server.

## Split view

Show two shells side by side. `Alt+S` splits or closes the split. Ctrl+K and the tab menu have the same action.

- With one tab, a second tab opens in the same folder.
- `Alt+Left` and `Alt+Right` swap between the panes. A click picks a pane and the wheel scrolls it.
- Going to a tab outside the pair ends the split. The tabs stay open.
- The files, processes and schedule panels stay beside the panes when the terminal is wide enough.
- A program such as `code` or `calc` opens in its own pane. The other pane keeps its shell.
- The split comes back at the next start.

## Session restore

myshell remembers your tabs between runs: their folders, their widths, the open tab and the mouse switch.

- The first tab starts in the folder you launched from. The other tabs return to the folders they had.
- A folder that is gone falls back to the first tab's folder.
- The file is `~/.myshell/session.json`. Delete it, or set `MYSHELL_FRESH=1`, to start clean.

## Network simulator

Type `sim` to open a small packet tracer. Build a network, configure it with Cisco-style commands and watch packets move.

![Network simulator](https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/sim.png)

- Map: `a` adds a PC, switch, router or server (`v` adds a server). Each kind has its own icon: a monitor for a PC, a port box for a switch, a rack for a server and a box with arrows for a router. Routers show DHCP and ACL flags. `l` links two devices, `u` removes a link, `m` moves, `x` deletes, `r` renames.
- Enter opens a device. Routers and switches take `enable`, `configure terminal`, `interface gi0/0`, `ip address`, `no shutdown`, `ip route`, `vlan`, `switchport access vlan`, `show ip route` and more. `?` lists commands and Tab completes.
- PCs take `ip 10.0.0.2/24 10.0.0.1`, `ipconfig`, `ping`, `tracert` and `arp -a`.
- `p` pings from one device to another. `e` steps through every packet, with the link lit on the map.
- `o` opens four example labs: basic, router, static routes and VLANs. `w` saves a map. Your work is kept in `~/.myshell/sim`.
- DHCP: on a router use `ip dhcp excluded-address`, `ip dhcp pool NAME`, `network` and `default-router`. On a PC run `ip dhcp`. `show ip dhcp binding` lists the leases.
- Access lists: numbered (`access-list 100 deny icmp host 192.168.1.10 host 10.0.0.10`) or named (`ip access-list extended NAME`), applied with `ip access-group NAME in|out`. A denied ping shows `U`. `show access-lists` counts matches. The lists use `ip` and `icmp` only.
- Server: `dhcp pool 192.168.10.0/24 192.168.10.1 20` turns a server into a DHCP server. `show dhcp` lists leases, `dhcp off` stops it.
- Seven labs: basic, router, static routes, VLANs, DHCP, access lists and a DHCP server on the LAN.

![Device icons](https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/sim-icons.png)
- The simulator learns MAC addresses, answers ARP, drops the first ping packet on an ARP miss like IOS does, routes by longest prefix, counts TTL and sends ICMP errors.

## Process panel

Press Ctrl+P for the process panel. It now has a CPU and memory graph at the top and a filter.

![Process panel](https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/procs.png)

- `/` filters by name or pid. Enter keeps the filter. Esc clears it.
- `s` changes the sort, `x` stops and `X` force kills, each after a question.

## Docker panel

Type `docker` with no words to open a panel for containers and images. Docker with words, such as `docker ps`, runs the normal command.

![Docker panel](https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/docker.png)

- Tab switches between Containers and Images. The list refreshes every 3 seconds.
- `s` starts, `x` stops, `t` restarts, `d` removes after a question. Enter shows the logs and `End` follows the newest line.
- If Docker is missing or not running, the panel says so in one line.

## dotenv and update

```
dotenv                   list the keys of .env. Secret values are hidden
dotenv --show            show every value
dotenv get KEY           print one value
dotenv load              export every key into this shell. dotenv unload removes them
dotenv check             compare with .env.example and list missing, empty and extra keys

update                   check PyPI and print the command that upgrades this install
update --run             run it
```

- Keys with KEY, TOKEN, SECRET, PASSWORD, PASS, PRIVATE, CREDENTIAL or AUTH in the name count as secrets.
- `update` finds out if you installed with uv tool, pipx or pip and prints the matching command.

## Snippets, archives and replace

Three plain commands that work the same on every system.

```
snip add up "git pull && git push {remote}"   save a command with a slot
snip up origin                                run it. Also: snip up remote=origin
snip                                          list. Also: snip show NAME, snip rm NAME

zip out.zip src notes.txt        unzip -l out.zip       unzip -d dest out.zip
tar -czf out.tar.gz src          tar -tf out.tar.gz     tar -xzf out.tar.gz -C dest

replace old new                  preview every change in the folder
replace old new -g '*.py' --apply     write the changes. Also -r regex, -i ignore case, -w whole word
```

- Snippets live in `~/.myshell/snippets.json`.
- `zip`, `unzip` and `tar` only apply when your system has no tool of that name. A real tool always wins.
- Unpacking refuses names that would leave the target folder.
- `replace` skips `.git`, `node_modules`, hidden folders and binary files.

## Database browser

Type `db FILE.db` to browse a SQLite file. It opens read-only, so nothing changes.

![Database browser](https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/db.png)

- Tables are on the left with row counts. Tab moves to the rows. Arrows move between cells.
- `/` runs SQL. `s` shows the columns and keys of the table. PgUp and PgDn page through 200 rows at a time.
- `e` saves the current rows as CSV. `y` copies the cell.
- In the plain prompt: `db FILE` lists tables, `db FILE TABLE -n 20` shows rows, `db FILE "select ..."` runs a query and `--csv OUT.csv` saves it.

## Tasks

Type `tasks` to list what the folder can run. It reads `Makefile`, `package.json`, `justfile` and `pyproject.toml`.

![Tasks](https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/tasks.png)

- Enter runs a task and shows its output below the list. `/` filters. `y` copies the command.
- In the plain prompt: `tasks` lists, `tasks NAME` runs, `tasks -n NAME` shows the command only.

## Git program

Type `git` with no words (or `gitui`) to open it. Git commands with words still run the normal `git`.

![Git program](https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/git.png)

- Status tab: Space stages or unstages a file, `a` stages all, `u` unstages all, `c` commits, `x` throws away changes after a question, `p` pulls and `P` pushes.
- Press Right on a file to move into its changes. Up and Down pick a hunk, Space stages or unstages that hunk alone.
- Log tab: pick a commit to read it. `y` copies the hash.
- Branches tab: Enter switches, `n` creates, `d` deletes after a question.
- Tab or 1, 2, 3 changes tab. Esc leaves.

## Servers

```
hosts add web admin@example.com:2222 -i ~/.ssh/id_web -m "main site"
hosts                     list saved servers (and Host entries from ~/.ssh/config)
hosts connect web         open a shell
hosts run web uptime      run one command
hosts cp web:/var/log/app.log ./app.log
hosts cp ./site.tar web:/tmp/
hosts test                check that each ssh port answers
hosts show web            print the ssh command
```

Servers are saved in `~/.myshell/hosts.json`. Windows needs the OpenSSH Client feature for `connect`, `run` and `cp`.

## Watch and tail

```
tail -n 50 app.log        last lines
tail -f app.log           follow new lines (-F follows through log rotation)
watch -n 5 "git status -s"   run a command again every 5 seconds
```

In the full-screen app, both open a live viewer.

![Tail viewer](https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/tail.png)

- Space pauses. Up and Down scroll. End jumps to the latest line. `/` filters lines. `w` wraps long lines.
- `tail -f` colors ERROR, WARN, INFO and DEBUG lines. `c` clears the view.
- `watch` lights up lines that changed since the last run. `+` and `-` change the speed, `r` runs now.

![Watch viewer](https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/watch.png)

## Jump and disk usage

```
z web          jump to the best folder whose path holds "web"
z api src      words must appear in order
z              list the top folders
z -x           forget the current folder
disk           browse what takes space (opens the full-screen program)
disk ~/code    start in another folder
```

`cd` and `z` remember every folder you enter. Ranking favors folders you use often and lately. In the disk program, Enter opens a folder, Backspace goes up, `s` sorts by size or name, `d` deletes after you confirm, and `y` copies the path. In the plain prompt, `disk` prints the biggest items.

![Disk usage](https://raw.githubusercontent.com/ASHQEELA/myshell/main/assets/screens/disk.png)

## Network tools

The `net` command checks your network without extra programs. It works in the plain prompt and in the screen.

```
net ip --public           your addresses, and the public one
net dns example.com       addresses of a name, or the name of an address
net ping example.com      time four TCP connections (port 443, or -p PORT)
net port myhost 22 80     check whether ports accept connections
net scan myhost           check common ports, or net scan myhost 20-100,443
net cert example.com      TLS certificate and days left
net wait localhost 5432   wait until a port opens (-t SECONDS)
```

`net ping` opens TCP connections instead of sending ICMP, so it needs no admin rights. Scan only hosts you own or have permission to test.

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
| `Alt+W` `Alt+N` | Make the open tab wider or narrower |
| `Ctrl+L` or `clear` | Clear the output |
| `Ctrl+G` or `F1` | All keys |
| `Ctrl+Q` | Quit |

## Versions and support

| Part | Supported |
| --- | --- |
| myshell | **0.17.0** (current). See the [changelog](https://github.com/ASHQEELA/myshell/blob/main/CHANGELOG.md) and [releases](https://github.com/ASHQEELA/myshell/releases). |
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

## Plugins

A Python file in `~/.myshell/plugins` adds commands. Run `plugin new hello` to make one.

## Pip, the guide

Pip is a small original character who lives in the shell.

    ,---.   .--------------------------------------.
   ( ^ ^ )  | Hi, I am Pip, your shell guide.       |
    \ v /   '--------------------------------------'
    (_@_)>

- Greets you at startup with a tip. Only on a real terminal.
- `guide` opens a menu of 13 lessons, with `[x]` next to the ones you finished. Each step shows a command. Press Enter to run it, `s` to skip, `q` to stop.
- `guide TOPIC` jumps to one lesson. Names and numbers both work, for example `guide pipes` or `guide 2`.
- `guide cheat` prints a cheat sheet. `guide tip` prints one tip. `guide list` lists the topics.
- `guide quiz [TOPIC] [N]` asks N multiple-choice questions (default 5). `guide progress` shows finished lessons and best scores. `guide progress reset` clears them. Progress lives in `~/.myshell_progress.json`.
- Explains mistakes. A mistyped command gets "Did you mean ...?". An unclosed quote, `$(` or block gets a plain explanation.
- `guide off` hides Pip for the session. Put `GUIDE=off` in `~/.myshellrc` to hide Pip always.
- Scripts, `-c` and piped input never show Pip's greeting or hints.

## Scripts

Save commands in a file and run it with arguments. A first line such as `#!/usr/bin/env myshell` is a comment, so it is safe.

    myshell backup.msh /data /backup      # $0 is backup.msh, $1 is /data, $2 is /backup
    myshell -c 'echo $1' name value       # one command, with arguments

## Processes

- `ps` lists your shell's processes. `ps -e` lists all of them.
- `top` shows a live list sorted by CPU. Options: `-n COUNT`, `-d SECONDS`, `-s cpu|mem|pid`, `-l ROWS`. Press Ctrl+C to stop.
- `kill PID`, `kill -9 PID`, `kill -s TERM %1`, `kill -l`.
- These work on Linux, macOS and Windows. On Windows `ps` and `top` read `tasklist`, so they show memory but no parent or CPU columns.

## Scheduler

Tasks run in the background while an interactive myshell is open. Nothing runs while no myshell is open. Output goes to `~/.myshell_cron.log`. Tasks are saved in `~/.myshell_sched.json`. Set `MYSHELL_NOCRON=1` to turn the background checks off.

    cron add '*/5 * * * *' echo hi     # every 5 minutes
    cron add '0 9 * * 1-5' backup.msh  # weekdays at 09:00
    cron add @daily 'rm -rf ~/tmp/*'   # macros: @hourly @daily @weekly @monthly @yearly
    cron                               # list tasks with the next run time
    cron check '30 4 1,15 * *'         # test a schedule
    cron log                           # show what the tasks printed
    cron rm 1                          # remove task 1

    at 17:30 echo hi                   # once, today (or tomorrow if it has passed)
    at +10m echo hi                    # in 10 minutes. Units: m, h, d, w
    at now + 2 hours echo hi
    at 2026-12-01 09:30 backup.msh
    at -l                              # list waiting tasks
    at -r 1                            # remove task 1

Quote the schedule so the shell does not expand the stars. If both day and weekday are set, the task runs when either matches, as in classic cron.

## Prompt escapes

| Escape | Meaning |
| --- | --- |
| `\w` | current directory, `~` for home |
| `\W` | last part of the directory |
| `\u` `\h` | user name, host name |
| `\$` | `$`, or `#` for root |
| `\j` | running jobs |
| `\?` | exit status of the last command |
| `\n` `\e` `\\` | newline, escape, backslash |
| `\t` `\T` `\A` `\@` `\d` | time (24-hour, 12-hour, HH:MM, am/pm), date |
| `\g` | git branch of the current folder, empty outside a repository |
| `\[` `\]` | wrap colors so line editing counts width correctly |

The default prompt adds the branch in brackets inside a git repository.

### Themes

A theme sets the colors of the default prompt, the syntax colors in the editor and Pip. Every theme except `default` and `mono` also colors the text you type and the text commands print.

    theme            list the themes with a preview
    theme ocean      switch and remember (saved in ~/.myshell_theme)
    theme reset      back to the default

Themes: `default`, `ocean`, `forest`, `sunset`, `light` (for a white background) and `mono` (no colors). `MYSHELL_THEME=ocean` picks one at start and wins over the saved choice. A `PS1` you set yourself keeps its own colors, and `NO_COLOR` turns colors off.

Example `~/.myshellrc`:

    PS1='\u@\h \W \$ '
    PS2='more> '
    alias ll='ls -l'

## Full-screen app details

    myshell            starts it when Node.js 20 or newer is installed

`myshell` opens this screen by default. It is written in TypeScript with Ink and talks to the Python shell over a pipe. Without Node.js, or with `--classic` or `MYSHELL_UI=classic`, you get the plain prompt. `myshell --tui` opens the older Python version of the screen.

To change the screen, edit `ui/src`, then run `cd ui && npm ci && npm test && npm run build`. The build writes `myshell/ui/myshell-ui.mjs`, which is committed so `pip install` needs no Node build.

Four framed panels: Commands, Files, Processes and Schedule. The colors follow your `theme`.
A narrow window shows fewer panels. Under 96 columns only Commands shows. F2, F3 and F4 open a hidden panel full screen.

| Key | Action |
| --- | --- |
| `F1` | help |
| `F2` `F3` `F4` | files, processes, schedule |
| `Tab` `Esc` `F5` | next panel, back to commands |
| `z` | zoom the panel |
| `Ctrl+Q` | quit |

Commands: Enter runs, Up and Down walk the history, Tab completes, Right accepts the grey hint, Ctrl+C stops a running command. Output stays in the panel. `edit`, `less`, `guide` and `top` pause the screen and use the real terminal. Start a line with `!` to do the same for any program.
Files: Enter opens a folder or edits a file, `h` goes up, `i` puts the name on the command line, `.` shows hidden files.
Processes: `x` stops the process, `X` force kills it, `s` changes the sort.
Schedule: `a` adds a task, `d` removes it, `r` runs a cron task now.

## Shell reference

Commands and operators
- Pipes: `a | b`
- Lists: `a; b`, `a && b`, `a || b`
- Background jobs: `a &`
- Comments with `#`

Quoting and expansion
- Single quotes, double quotes and backslash escapes
- Variables: `$X`, `${X}`, `$?`, `$$`, and `$0 $1 ... $# $@ $*`
- Parameter expansion: `${X:-default}` `${X:=v}` `${X:?msg}` `${X:+alt}` `${#X}` `${X%.txt}` `${X%%p}` `${X#p}` `${X##p}` `${X/old/new}` `${X//old/new}` `${X:off:len}` `${X^^}` `${X,,}`
- Brace expansion: `file.{txt,md}`, `{1..5}`, `{a..e}`, `{01..10}`, `{1..10..2}`
- Command substitution: `$(cmd)` and backticks
- Arithmetic: `$((1 + 2 * x))`, including `+=`, `?:`, hex and octal
- Word splitting, globbing (`*`, `?`, `[ab]`) and tilde (`~`)
- Assignments: `NAME=value`, and `NAME=value cmd` for one command

Redirection
- `< > >> 2> 2>> &> &>>`
- `2>&1` and `1>&2`, applied left to right
- Here-strings: `<<<`
- Here-documents: `<<EOF` and `<<-EOF`. A quoted delimiter such as `<<'EOF'` turns expansion off.

Control flow
- `if`, `elif`, `else`, `fi`
- `while`, `until`, `for NAME in WORDS`, with `do` and `done`. A bare `for x; do` loops over `"$@"`.
- `case WORD in a|b) ...;; *.txt) ...;; *) ...;; esac`
- Functions: `name() { ...; }` or `function name { ...; }`, with `$1`, `$@`, `$#`, `return` and `local`
- Groups: `{ a; b; }`
- `break N` and `continue N`
- Blocks work on one line or across many lines

Builtins
- `echo` (with `-n -e -E`), `pwd cd exit alias unalias type which export unset source .`
- `read` (`-r -p -d -n`), `printf` (`-v`), `set` (`-e -u -x`, `-o`, `--`), `shift local return`
- `env` (`-i -u NAME=value`), `exec`, `trap` (EXIT, INT, TERM, HUP, USR1, USR2)
- `true false :`
- `jobs fg bg wait`
- `test` and `[ ]`: file, string and number checks, and `!`
- `history`: `N`, `-c`, `-d N`, `-w [file]`, `-r [file]`
- `guide`: lessons, cheat sheet and tips
- `kill [-s SIGNAL | -SIGNAL] PID|%JOB`, `kill -l`: stop a process or a job. On Windows every signal ends the process.
- `edit FILE`: a small full-screen editor. `^S` saves, `^X` exits, `^W` finds, `^N` finds the next match, `^G` goes to a line, `^Z` undoes. `nano` runs the same editor when your system has no `nano`.
- `cron` and `at`: scheduled tasks, see Scheduler below

Commands that work on every system
- `ls cat head tr sleep mkdir rm cp mv touch wc grep ps top nano` are built in. A real program of the same name on your PATH wins, so on Linux and macOS you still get GNU or BSD tools. Where there is none (plain Windows), the built-in one runs. Set `MYSHELL_PORTABLE=1` to always use the built-in ones.
- They also work in pipes and `$(...)` without fork. This is what makes Pip's lessons run on Windows.

Interactive use
- Job control: Ctrl+C, Ctrl+Z, `fg`, `bg`
- Tab completion for commands, paths and function names
- With `prompt_toolkit`: Ctrl+R reverse search, grey suggestion from history (Right arrow or End takes it), colors (green known command, red unknown, yellow strings, cyan variables). `MYSHELL_EDITOR=basic` turns it off.
- After a command that takes longer than 2 seconds the shell prints `took 3.2s`. Set `SLOW_COMMAND_SECS` to change the limit, or to `off`.
- Traps: `trap 'cmd' EXIT` runs when the shell ends
- History saved in `~/.custom_shell_history`, limited to 1000 entries
- Startup file `~/.myshellrc`. `myshell --norc` skips it, `myshell --rcfile FILE` or `MYSHELLRC=FILE` reads another one.
- Prompt set with `PS1`. Continuation lines use `PS2`.

## Layout

| File | Job |
| --- | --- |
| `cli.py` | entry point, interactive loop |
| `lexer.py` | text to tokens |
| `parser.py` | tokens to a tree |
| `expand.py` | variables, substitution, math, globbing |
| `arith.py` | the `$((...))` evaluator |
| `heredoc.py` | here-document bodies |
| `executor.py` | runs the tree with fork and pipes |
| `jobs.py` | process groups and job control |
| `builtins.py` | core builtin commands, lookup of builtins |
| `more_builtins.py` | read, printf, set, env, which, trap, exec and friends |
| `coreutils.py` | ls, cat, head, tr, sleep, mkdir, rm, cp, mv, touch, wc, grep |
| `editor.py` `highlight.py` | optional prompt_toolkit line editor and syntax colors |
| `progress.py` `quiz.py` | Pip's progress file and quiz questions |
| `completion.py` | tab completion |
| `prompt.py` | prompt escapes |
| `theme.py` | color themes |
| `procs.py` | ps, top, kill |
| `textedit.py` | the `edit` and `nano` editor |
| `sched.py` | cron and at |
| `tui.py` `tui_theme.py` | the full-screen app and its colors |
| `guide.py` | Pip: lessons, hints, greeting |
| `state.py` | variables, aliases, history, status |
| `compat.py` | platform checks |

## Run the tests

    pip install -e ".[dev]"
    python -m pytest
    python -m pyflakes myshell tests

With uv: `uv run --extra dev pytest`.

## Release

    uv build                         writes dist/*.whl and dist/*.tar.gz
    uv publish                       needs a PyPI token or trusted publishing

Pushing a tag such as `v0.2.0` runs `.github/workflows/release.yml`, which builds and publishes with trusted publishing. Add the repository as a trusted publisher on pypi.org first (project `myshell`, workflow `release.yml`, environment `pypi`). Bump `version` in `pyproject.toml` before each release. If the name `myshell` is taken when you publish, change `name` in `pyproject.toml`. The command stays `myshell`.

## Limits

- Only file descriptors 0, 1 and 2 are redirected.
- Here-documents do not work inside multi-line `if`, loop and function blocks.
- Pipes, redirects and `&` after `fi`, `done`, `esac` or `}` are errors. So `cmd | while read x; do ...; done` does not work yet.
- Function bodies must be `{ ...; }` groups. There are no arrays, `eval`, `select` or `[[ ]]`.
- `test` has no `-a`, `-o` or parentheses.
- On Windows there is no job control: `&` runs in the foreground and `fg`, `bg` and `wait` are unavailable. Pipelines that include built-in commands run one stage after the other, with each stage's output held in memory.
- Signal traps run at the next command boundary, not in the middle of a command.

## Contributing

Issues and pull requests are welcome. Run `python -m pytest` and `python -m pyflakes myshell tests` before you open one. For the screen, run `cd ui && npm ci && npm test`.

## License

Free to use, copy, modify and share under the [Myshell License](LICENSE). You may not sell the software or sublicense it.
