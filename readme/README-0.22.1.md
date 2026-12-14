# myshell 0.22.1

The three limits of the split view are gone.

## Changed
- Side panels: files, processes and schedule stay beside the two panes when the terminal is wide enough, as in a normal tab. The panels follow the open pane.
- Programs: `code`, `git`, `calc` and the rest open inside their own pane. The other pane keeps its shell. The program gets the pane's width and its own mouse clicks.
- Saved split: the split is written to `~/.myshell/session.json` and comes back at the next start.

## Tests
253 UI tests pass. Real terminal runs showed a program in one pane next to a shell, the panels beside the panes at 150 columns, and the split back after quit and start.
