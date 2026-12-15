# myshell 0.24.0

A markdown preview in the `code` editor.

## Use
- Open a markdown file: `code notes.md`.
- Press `Ctrl+P`. The editor moves to the left half and the rendered text shows on the right.
- Press `Ctrl+P` again to hide it. The footer shows which one it will do.
- On a file that is not markdown, `Ctrl+P` shows a short message.

## What is drawn
- Headings, with a rule under the first two levels.
- Bold, emphasis, strike, inline code.
- Links as `text (url)` and images as `[image: name]`.
- Bullet, numbered and task lists, with nesting.
- Quotes, horizontal rules, fenced code blocks with the language label.
- Tables with aligned columns. A wide table shrinks its widest columns.

## Behavior
- The preview scrolls with the cursor line.
- It redraws as you type and when the window changes.
- The terminal needs at least 40 columns for the two panes.

## Tests
290 UI tests pass. A real terminal run opened a markdown file and showed both panes.
