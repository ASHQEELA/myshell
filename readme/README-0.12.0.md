# myshell 0.12.0

Git, servers and live output.

## What is new
- `git` program. Type `git` or `gitui` with no words. Tabs: Status, Log, Branches. Stage files or single hunks, commit, pull, push, discard, switch and create branches. Git with words runs normal git.
- `hosts` command: a saved list of servers with `add`, `connect`, `run`, `cp`, `test`, `show` and `rm`. It also reads Host entries from `~/.ssh/config`.
- `tail` command with `-n`, `-f` and `-F`, the same on every system. In the screen, `tail -f FILE` opens a live viewer with colors, a filter, pause and scroll.
- `watch` command. In the screen, `watch [-n SECONDS] COMMAND` reruns the command, lights up changed lines and changes speed with + and -.

## Fixes
- Windows: disk cursor, git test waits, tail on files with CRLF, hard-link test.
