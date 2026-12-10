# myshell 0.15.0

Snippets, archives and replace.

## What is new
- `snip` saves a command under a name.
  - `snip add up "git pull && git push {remote}"`
  - `snip up origin` or `snip up remote=origin` runs it. Extra words go on the end, quoted.
  - `snip`, `snip show NAME`, `snip rm NAME`.
  - Saved in `~/.myshell/snippets.json`.
- `zip`, `unzip` and `tar` are built in for systems that do not have them.
  - `zip out.zip FILE...`, `unzip -l out.zip`, `unzip -d DIR out.zip`.
  - `tar -czf`, `-xzf`, `-tf` with `-C DIR`. Compression is guessed from the name.
  - Unpacking refuses paths that would leave the target folder.
  - If your system already has the tool, the system tool runs.
- `replace OLD NEW [PATH...]` changes text in many files.
  - Shows each change. Writes nothing until you add `--apply`.
  - `-r` regex with `\1` groups, `-i` ignore case, `-w` whole word, `-g '*.py'` file filter.
  - Skips `.git`, `node_modules`, hidden folders and binary files.

## Tests
222 UI tests and 1,566 Python tests pass.
