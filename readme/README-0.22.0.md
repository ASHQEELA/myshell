# myshell 0.22.0

Split view: two shells side by side.

## How it works
- Press `Alt+S`, or use Ctrl+K or the tab menu, and pick "Split the view or close the split".
- The open tab and the next tab show side by side. Each pane has its own commands, output and folder.
- With one tab, myshell opens a second tab in the same folder.
- Press `Alt+S` again to close the split.

## Moving around
- `Alt+Left` and `Alt+Right` swap between the two panes.
- A click picks a pane. The mouse wheel scrolls the pane under it.
- Going to a tab outside the pair ends the split. Closing one of the two does too. The tabs stay open.

## Limits
- The files, processes and schedule panels hide while the view is split.
- Programs such as `code` or `git` open over both panes.
- The split is not saved in the session file. The tabs are.

## Tests
252 UI tests pass. A real terminal run split the view, ran a command in each pane and swapped panes with Alt+Left.
