# Changelog

All notable changes to myshell. Older releases are listed on the [releases page](https://github.com/ASHQEELA/myshell/releases).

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
