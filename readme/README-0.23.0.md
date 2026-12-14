# myshell 0.23.0

A side by side diff viewer.

## Commands
- `diffview A B` compares two text files. `dv` is the short form.
- `diffview` shows what git sees changed: the working tree against HEAD, one file at a time.
- `diffview --staged` shows staged changes.
- `diffview REV` compares the working tree with a revision, for example `diffview main`.

## The screen
- Removed lines on the left, added lines on the right, with line numbers on both sides.
- Long unchanged runs fold into one line. Three lines of context stay beside each change.
- The top bar shows the file, its position among the changed files, and the counts of added and removed lines.
- New files, deleted files, renames and binary files show a note.

## Keys
- `↑` `↓` `PgUp` `PgDn` `g` `G` scroll. The mouse wheel scrolls too.
- `n` and `p` jump to the next and the previous change.
- `[` and `]` (or Tab) switch file.
- `f` shows the whole file or folds it again. Two file mode only.
- `←` `→` move sideways for long lines.
- `Esc` or `q` leaves.

## Notes
- Files with null bytes are refused as binary.
- Untracked files do not show in the git view. Use `diffview FILE1 FILE2` or `git add -N FILE` first.
- In the plain prompt, `diffview` points you to `diff A B` and `git diff`.

## Tests
272 UI tests and 1,570 Python tests pass. pyflakes is clean. A real terminal run of `diffview` in a git folder drew the side by side view.
