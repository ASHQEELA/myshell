# myshell 0.28.1

Fixes the macOS CI failure in the bash suite.

- macOS bash 3.2 rejects `declare -A` but the script still exits 0. The skip rule needed a failing exit code, so two associative array cases counted as differences.
- The suite now skips a case whenever bash prints "bad substitution" or "invalid option".

No change to the shell.
