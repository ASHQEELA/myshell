# Changelog

All notable changes to myshell. Older releases are listed on the [releases page](https://github.com/ASHQEELA/myshell/releases).

## 0.29.0

Launch kit
- `assets/demo.gif`: a recording of the real app, shown in the README and on PyPI. `python tools/make_demo.py` records it again from a pseudo terminal, so it always shows what the app draws.
- winget: manifest templates in `packaging/winget`, a script that fills them for a release, and a `Packages` job that saves them as an artifact. `packaging/README.md` lists the steps to submit them to `microsoft/winget-pkgs`.
- The `serve` screen shows a shorter network line so it fits 80 columns.

## 0.28.1

- The bash suite skips a script when bash prints "bad substitution" or "invalid option", even when the script still exits 0. macOS bash 3.2 rejects `declare -A` but carries on, so two array cases were counted as differences. No change to the shell.

## 0.28.0

Arrays and process substitution
- Indexed arrays: `a=(x y z)`, `a[2]=v`, `a+=(w)`, `${a[1]}`, `${a[-1]}`, `${a[@]}`, `"${a[@]}"` as separate words, `${a[*]}`, `${#a[@]}`, `${!a[@]}`, `${a[@]:1:2}`, `${a[@]/x/y}`, `unset a[1]`.
- Associative arrays: `declare -A m`, `m[key]=v`, `declare -A m=([x]=1)`, `${m[key]}`, `${!m[@]}`.
- `declare` and `typeset` (`-a -A -x -p`), and `local -a` and `local -A`.
- `x+=text` appends to a string.
- `<(command)` in place of a file name. The output goes to a temp file that is removed at exit.
- The bash suite grows to 122 scripts and all match. `tests/test_compat.py` now allows no known gaps.

## 0.27.2

- A test compared the output of `wc -l` exactly. macOS pads it with spaces, so the macOS jobs failed. The test now trims it. No change to the shell.

## 0.27.1

- The bash suite skips a script when bash itself cannot run it. macOS ships bash 3.2, which has no `${x^^}` or `declare -A`. That made the macOS CI jobs fail.
- `tests/test_compat.py` now fails only when a script outside the four known gaps stops matching bash.

## 0.27.0

More bash syntax
- `[[ ]]` with `==` and `!=` patterns, `=~` regex, `<` `>`, number tests, file tests, `!`, `&&`, `||` and parentheses. Nothing splits or globs inside.
- `eval WORDS` runs the joined words as a command line.
- C-style `for ((i=0; i<3; i++)); do ...; done`. Arithmetic now has `++` and `--`.
- A pipe or a redirect after a block works: `cmd | while read x; do ...; done`, `for ... done | sort`, `{ a; b; } > file 2>&1`, `while read l; do ...; done < file`. A block in a pipe runs in a subshell, as in bash.
- The bash suite now matches 97 of 101 scripts. Left: arrays, `declare -A`, `<(...)`.

## 0.26.1

Bash compatibility
- A leading `!` negates the exit status of a command or pipeline: `if ! grep -q x f; then ...`.
- New suite `tests/compat/run.py` runs 101 scripts through bash and myshell and compares output and exit code. 91 match. The README lists the known gaps.
- `tests/test_compat.py` keeps the match count from dropping.

## 0.26.0

Serve a folder
- `serve [FOLDER] [-p PORT] [--lan] [--hidden]` shares a folder over HTTP. The default port is 8000. If it is taken, the next free port is used.
- Only this computer reaches it unless you add `--lan` or press `l`. A warning line shows while the network is open.
- Folders show a file list. A folder with `index.html` shows that page. Files support ranges, so video and large downloads work.
- Dotfiles are hidden unless you add `--hidden` or press `h`. Paths that leave the folder are refused.
- The screen shows the addresses, a request count, bytes sent and a scrolling log of every request. Keys: `c` copy address, `x` clear, Esc stops the server.

## 0.25.0

Simulator: packet list, export and import
- `t` lists every frame of the last ping or traceroute: who sent it to whom and what it was. The list scrolls.
- `f` exports the map to a file you can share. An existing file is never overwritten.
- `i` imports a map from such a file. The map you had is kept as the last one.
- Traceroute was already in the simulator: `tracert HOST` on a PC and `traceroute HOST` on a router.

## 0.24.0

Markdown preview in `code`
- In a markdown file, `Ctrl+P` shows the rendered text beside the editor. It follows the cursor and updates as you type.
- Draws headings, bold, emphasis, inline code, links, images as words, bullet, numbered and task lists, quotes, rules, fenced code blocks and tables.
- On other files, `Ctrl+P` says the preview works for markdown files.

## 0.23.0

Diff viewer
- `diffview A B` (or `dv A B`) compares two text files side by side, with line numbers, removed lines on the left and added lines on the right.
- `diffview` alone shows what git sees changed: the working tree against HEAD, one file at a time. `diffview --staged` shows staged changes. `diffview REV` compares with a revision.
- Keys: arrows scroll, `n` and `p` jump between changes, `[` and `]` switch file, `f` shows the whole file or folds long unchanged runs, left and right move sideways, the wheel scrolls.
- In the plain prompt, `diffview` points to `diff A B` and `git diff`.

## 0.22.1

Split view limits removed
- The files, processes and schedule panels stay beside the two panes when the terminal is wide enough, as in a normal tab.
- A program such as `code`, `git` or `calc` opens inside its own pane. The other pane keeps its shell. The program gets its own mouse clicks and the pane's width.
- The split is saved in the session file and comes back at the next start.

## 0.22.0

Split view
- `Alt+S`, Ctrl+K or the tab menu: "Split the view or close the split". Two tabs show side by side, each with its own commands and output.
- With one tab, the split opens a second tab in the same folder.
- `Alt+Left` and `Alt+Right` swap between the two panes. A click picks a pane and the wheel scrolls it.
- Going to a tab outside the pair, or closing one of the two, ends the split. The tabs stay open.
- The side panels (files, processes, schedule) hide while the view is split.

## 0.21.0

Tab actions
- Rename a tab: Ctrl+K or the tab menu, "Rename the tab". An empty name goes back to the folder name. Names come back at the next start.
- Drag a tab by its name onto another tab to move it there.
- Middle click a tab to close it.

## 0.20.0

Session restore
- myshell remembers your open tabs, their folders, their widths, the open tab and the mouse switch. It reads them back at the next start.
- The first tab always starts in the folder you launched from. The other tabs return to their saved folders. A folder that is gone falls back to the first tab's folder.
- The file is `~/.myshell/session.json`. Set `MYSHELL_FRESH=1` to start without it.

## 0.19.0

Tab menu
- Each tab ends with a menu button, three dots. It shows on the open tab and on the tab under the mouse.
- Click the dots for the tab menu: wider, narrower, fit to name, reset every width, move left, move right, new tab, close, close the others.
- The right edge for dragging a tab to a new width is now the last column of the tab. The dots sit just left of it.
- Mouse movement over the tab bar is tracked so the dots show on hover.

## 0.18.3

Refactor, no change in behavior
- `myshell/tui.py` is 172 lines shorter. Text helpers moved to `tui_text.py`, command capture to `tui_run.py` and the folder listing to `tui_files.py`.
- Every name still imports from `myshell.tui`.

## 0.18.2

Refactor, no change in behavior
- `controller.ts` is 66 lines shorter. Program creation and the app word parser moved to `ui/src/apps/registry.ts`. The palette action list moved to `ui/src/palette.ts`.
- The simulator screen moved from `apps/netsim.ts` to `sim/app.ts`, next to its engine.
- The app word parser reads one table instead of three long word lists.

## 0.18.1

Fix
- Panel borders: the top edge was one column short, so the top right corner sat left of the side line. It now lines up on every panel and program.

## 0.18.0

Adjustable tabs
- Set the width of each tab. `Alt+W` wider, `Alt+N` narrower, or drag the right edge of a tab with the mouse.
- Ctrl+K has Make the tab wider, Make the tab narrower and Fit the tab to its name.
- Long names are cut with an ellipsis. Short names are padded.

## 0.17.1

Simulator icons
- Sim: every device has its own icon. PC is a monitor, switch is a port box, server is a rack, router is a box with arrows.
- Sim: new Server device (`v`). It answers DHCP with `dhcp pool`, `dhcp off` and `show dhcp`.
- Sim: router icons show DHCP and ACL flags.
- Sim: seventh lab, a DHCP server on the LAN.

## 0.17.0

Simulator and processes
- Sim: DHCP. A router serves pools with excluded addresses. A PC asks with `ip dhcp` or `ipconfig /renew`. `show ip dhcp binding`.
- Sim: access lists, numbered and named, standard and extended, with `ip access-group in` and `out`. Denied pings show `U`. `show access-lists` counts matches.
- Sim: two new labs for DHCP and access lists. Older saved maps still open.
- Process panel: CPU and memory graph, and a filter with `/`.

## 0.16.0

Docker, dotenv and update
- New `docker` panel: containers and images, start, stop, restart, remove, logs. Refreshes every 3 seconds.
- New `dotenv`: list, get, load, unload and check `.env` files. Secrets stay hidden until `--show`.
- New `update`: checks PyPI and prints, or runs with `--run`, the upgrade command for uv tool, pipx or pip.

## 0.15.0

Snippets, archives and replace
- New `snip`: save a command by name, with `{slot}` values, and run it.
- New `zip`, `unzip` and `tar` for systems that lack them. They refuse unsafe names when unpacking.
- New `replace`: change text across many files. It previews first and writes only with `--apply`. Options: `-r`, `-i`, `-w`, `-g GLOB`.

## 0.14.0

Databases and tasks
- New `db` program: browse a SQLite file read-only. Tables with counts, rows in pages, SQL with `/`, schema with `s`, CSV export with `e`.
- `db FILE`, `db FILE TABLE`, `db FILE "SQL"` and `--csv` also work in the plain prompt.
- New `tasks` program: lists and runs tasks from `Makefile`, `package.json`, `justfile` and `pyproject.toml`. Output shows under the list.
- `tasks NAME` runs a task in the plain prompt. `tasks -n NAME` prints the command only.
- GitHub Actions updated to versions that run on Node 24.

## 0.13.0

Network simulator
- New `sim` program: a lite packet tracer with PCs, switches and routers on a map.
- Cisco-style command line for routers and switches: interfaces, IP addresses, static routes, VLANs, `show` commands, `ping`, `traceroute`, `?` help and Tab completion.
- Step through the packets of a ping or traceroute.
- Four example labs with goals. Save and open your own maps.

## 0.12.0

Git, servers and live output
- New `git` program (type `git` or `gitui` with no words). Three tabs: Status, Log and Branches. Stage files or single hunks, commit, pull, push, discard, switch and create branches.
- New `hosts` command: a saved list of servers with `add`, `connect`, `run`, `cp`, `test`, `show` and `rm`. It also reads Host entries from `~/.ssh/config`.
- New `tail` command with `-n`, `-f` and `-F`, the same on every system. In the screen, `tail -f FILE` opens a live viewer with colors for errors and warnings, a filter, pause and scroll.
- New `watch` command. In the screen, `watch [-n SECONDS] COMMAND` reruns the command, lights up changed lines and lets you change the speed with + and -.

## 0.11.0

Jump and disk usage
- New `z` command jumps to folders you used before. `z web` goes to the best match. Folders you use often and lately rank higher. `z -l` lists, `z -x` forgets, `z -c` cleans.
- `cd` now remembers each folder for `z`. The list lives in `~/.myshell/jump.json`.
- New `disk` program shows what takes space, biggest first, with bars. Enter opens a folder, Backspace goes up, `d` deletes after a question.
- `disk` in the plain prompt prints the biggest items. `disk PATH -n 30` shows more.

Network tools
- New `net` command with seven actions: `ip`, `dns`, `ping`, `port`, `scan`, `cert` and `wait`.
- `net ping` times TCP connections, so it needs no admin rights and works on Windows.
- `net scan` checks common ports or a list such as `20-100,443`, up to 1024 ports at a time.
- `net cert` shows the TLS certificate and the days left.

## 0.10.0

Welcome
- Pip welcomes you the first time you start myshell. The screen opens a five page tour. The plain prompt prints the welcome once.
- New `welcome` command shows the tour again.
- The header shows the time of day.

## 0.9.0

Programs
- `json`: tree viewer for JSON files with search and path copy.
- `play`: snake and 2048 with saved best scores.
- `calc`: calculator with history, names and the last answer. The `calc` command works in the plain prompt too.
- `timer`: focus timer, breaks, stopwatch and countdowns such as `timer 10m`.

## 0.8.0

Programs
- `http`: request program with methods, headers, body, formatted JSON replies and saved requests. The `http` command works in the plain prompt too.
- `notes`: tasks and notes with filters and search. The `notes` command works in the plain prompt too.

Fixes
- The Homebrew job fills in the formula dependencies from PyPI and trusts the tap, so it works on a fresh release.

## 0.7.0

Programs
- `draw`: block art canvas with mouse, seven tools, sixteen colors, undo and redo. Saves `.txt`, `.ans`, `.svg` and `.png`.
- `code`: editor with color for Python, JavaScript and shell. Runs the file and shows the output.
- `mail`: read the inbox with IMAP and send with SMTP. Works from the screen and from the plain prompt.

## 0.6.0

License
- The project now uses the Myshell License. It allows use, copying, changes and sharing. It does not allow selling or sublicensing.

Full-screen app
- `clear` and `cls` commands.
- New README with screenshots, install table and version table. Project links and classifiers for PyPI.

Fixes
- Mouse reports no longer print into the command line on Windows.
- The help screen scrolls, stops at both ends and no longer locks the other panels.
- The Schedule panel keeps a gap between the next run time and the cron text.
- `kill %N` on macOS no longer reports a failure when the job already ended.
- Windows output keeps `\n` line endings.
- The screen tests install the project first, so they pass in CI.

## 0.5.0

Full-screen app
- New default screen built with TypeScript and Ink. The Python shell runs as its engine.
- Four panels: Commands, Files, Processes and Schedule. Git panel (`Ctrl+B`) and variables panel (`Ctrl+O`).
- Search palette (`Ctrl+K`) for commands, history, files and actions.
- Mouse: click to focus, wheel to scroll, double click a file to open it.
- Tabs (`Ctrl+N`, `Alt+Left`, `Alt+Right`), output search (`Ctrl+S`), copy last output (`Ctrl+Y`).
- Live CPU and memory in the header. Themes with a preview.
- Pip the guide runs inside the app, with an original mascot.

Shell
- Plugins in `~/.myshell/plugins`. `plugin new NAME` makes one.
- Fast process list on Windows.

Packaging
- Single-file builds for Windows, macOS and Linux, attached to each release.
- Scoop, winget and Homebrew files in `packaging/`.
- CI runs the screen tests on Ubuntu and Windows with Node 20 and 22.
