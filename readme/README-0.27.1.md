# myshell 0.27.1

Fixes the macOS CI failure.

- macOS ships bash 3.2. It cannot run `${x^^}` or `declare -A`, so the bash suite counted two cases as differences.
- The suite now skips a case when bash itself cannot run it. It prints how many it skipped.
- `tests/test_compat.py` fails only when a script outside the four known gaps stops matching bash. The old check used a fixed count.

No change to the shell.
