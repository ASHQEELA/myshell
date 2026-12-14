# myshell 0.20.0

Session restore. Your tabs come back at the next start.

## What is remembered
- The open tabs and the folder of each.
- The width of each tab.
- The open tab.
- The mouse on or off switch.

## Rules
- The first tab starts in the folder you launched from.
- The other tabs return to their saved folders. A folder that is gone falls back to the first tab's folder.
- At most 12 tabs come back.
- The file is `~/.myshell/session.json`. It is written 0.6 seconds after a change and when you quit.
- Set `MYSHELL_FRESH=1` to start with one tab and ignore the file.
- If you close the last tab, the file keeps the tabs from before.

## Tests
249 UI tests pass. A real terminal run opened three tabs, widened one, quit, started again and got the same three tabs, widths and open tab.
