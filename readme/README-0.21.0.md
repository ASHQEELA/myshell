# myshell 0.21.0

More tab actions.

## Tabs
- Rename a tab. Open Ctrl+K or the tab menu and pick "Rename the tab". Type a name and press Enter.
  - An empty name goes back to the folder name.
  - Names are cut to 30 characters.
  - Names are saved in the session file and return at the next start.
- Drag a tab by its name and release on another tab. The tab moves there and stays open.
- Middle click a tab to close it. The last tab does not close this way.

## Tests
251 UI tests pass. A real terminal run renamed a tab and found the name in `~/.myshell/session.json`.
