# myshell 0.26.0

Serve a folder over HTTP.

## New
- `serve [FOLDER] [-p PORT] [--lan] [--hidden]` shares a folder in the browser. Default port 8000, next free port if taken.
- Local only by default. `--lan` or `l` opens it to your network and shows a warning.
- Folder pages list files, folders first. `index.html` is served when present. Range requests work.
- Dotfiles are hidden unless `--hidden` or `h`. Paths outside the folder are refused with 404.
- Live view: addresses, request count, bytes sent, scrolling request log. Keys: `c` copy address, `x` clear, Esc stop.

## Notes
- The plain prompt has no serve. Use `python -m http.server` there.
- Only GET and HEAD are accepted.
