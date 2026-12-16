# myshell 0.26.1

Bash compatibility, measured.

## New
- `! command` and `! a | b` flip the exit status, including in `if ! cmd; then`.
- `python tests/compat/run.py` runs 101 scripts through bash and myshell and compares output and exit code. 91 match. Add `-v` for each failure and `--md` for the README table.
- `tests/test_compat.py` fails if the match count drops below 91.
- The README has a Bash compatibility section and a comparison with fish, nushell and xonsh.

## Known gaps
Arrays and `declare -A`, `<(...)`, `[[ ]]`, `for ((...))`, `eval`, a pipe into `while`, and a redirect after a `{ }` group. They are the next targets.

The suite needs bash, so it runs on Linux and macOS.
