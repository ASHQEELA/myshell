# myshell 0.11.0

Jump, disk usage and network tools.

## What is new
- `z` jumps to folders you used before. `z web` goes to the best match. `z -l` lists, `z -x` forgets, `z -c` cleans. `cd` feeds the list in `~/.myshell/jump.json`.
- `disk` program shows what takes space, biggest first, with bars. Enter opens a folder, Backspace goes up, `d` deletes after a question. In the plain prompt, `disk PATH -n 30` prints the biggest items.
- `net` command: `ip`, `dns`, `ping`, `port`, `scan`, `cert` and `wait`. `net ping` times TCP connections, so it needs no admin rights and works on Windows. `net scan` checks common ports or a list such as `20-100,443`, up to 1024 ports. `net cert` shows the TLS certificate and the days left.
