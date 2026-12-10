# myshell 0.14.0

Databases and tasks.

## What is new
- `db FILE.db` opens a SQLite browser. It is read-only.
  - Left: tables with row counts. Right: rows, 200 per page.
  - `/` runs SQL, `s` shows the schema, `e` saves CSV, `y` copies a cell.
  - Plain prompt: `db FILE`, `db FILE TABLE -n 20`, `db FILE "select ..." --csv out.csv`.
- `tasks` lists what the folder can run and runs it.
  - Reads `Makefile`, `package.json` (npm, yarn or pnpm by lock file), `justfile` and `pyproject.toml` scripts.
  - Enter runs a task. Output shows below the list. `/` filters.
  - Plain prompt: `tasks`, `tasks NAME`, `tasks -n NAME`.
- CI uses newer GitHub Actions, so the Node 20 warnings go away.

## Tests
222 UI tests and 1,560 Python tests pass.
