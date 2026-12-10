# myshell 0.16.0

Docker, dotenv and update.

## What is new
- `docker` with no words opens a panel. With words it runs normal Docker.
  - Tabs: Containers and Images. Refreshes every 3 seconds.
  - `s` start, `x` stop, `t` restart, `d` remove (asks first), Enter for logs, `r` refresh.
  - Clear one-line messages when Docker is missing, not running or not allowed.
- `dotenv` reads `.env` files.
  - `dotenv` lists keys and hides values of secret-looking keys. `--show` shows all.
  - `dotenv get KEY`, `dotenv load`, `dotenv unload`.
  - `dotenv check` compares with `.env.example` and lists missing, empty and extra keys.
- `update` checks PyPI for a newer myshell.
  - Finds how you installed it: uv tool, pipx or pip.
  - Prints the upgrade command. `update --run` runs it.

## Tests
227 UI tests and 1,570 Python tests pass.
