# myshell 0.18.0

Adjustable tab width, like VS Code.

## Tabs
- Each tab can have its own fixed width, from 6 to 40 columns.
  - `Alt+W` makes the open tab 4 columns wider.
  - `Alt+N` makes it 4 columns narrower.
  - Drag the right edge of a tab (its last two columns) with the mouse and release where it should end.
  - Ctrl+K has Make the tab wider, Make the tab narrower and Fit the tab to its name.
- A name longer than the tab is cut with an ellipsis. A shorter name is padded.
- Tabs with no set width still fit their folder name.
- A closed tab forgets its width.

## Tests
239 UI tests and 1,570 Python tests pass.
