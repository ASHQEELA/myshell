# myshell 0.18.3

A refactor of the Python side of the full-screen app. Nothing changes for you.

## Moved out of myshell/tui.py
- `tui_text.py`: `cells`, `fit`, `wrap`, `parse_output`, `human_size`, `Frag`, `Line`.
- `tui_run.py`: `run_captured`, which runs a line with its output captured.
- `tui_files.py`: `kind_of`, `KIND_STYLE`, `list_dir` for the files panel.
- `tui.py` imports them again, so `from myshell.tui import fit` and the rest still work.

## Not moved
- The `Ui` class, the panels and the key bindings stay in `tui.py`. They share state with each other.
- `Sampler` also stays, because it calls functions that use `Ui`.

## Tests
1,570 Python tests and 240 UI tests pass. pyflakes is clean.
