# myshell 0.27.2

Fixes the last macOS CI failure.

- `test_group_both_streams` compared the output of `wc -l` exactly. macOS prints it padded with spaces. The test now trims it.

No change to the shell.
