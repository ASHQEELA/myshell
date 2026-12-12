# myshell 0.18.2

A refactor of the UI code. Nothing changes for you.

## Moved
- `ui/src/apps/registry.ts`: builds each program (`createApp`) and parses the words that open one (`parseAppLine`). One table lists the words and one set lists the programs that open only when typed alone.
- `ui/src/palette.ts`: the action list for Ctrl+K.
- `ui/src/sim/app.ts`: the simulator screen, now beside `engine.ts`, `cli.ts` and `examples.ts`. It was `apps/netsim.ts`.
- `controller.ts` keeps its public methods and still exports `parseAppLine`.

## Not changed
- The Python engine and the repo layout.
- Every command, key and screen.

## Tests
240 UI tests pass. The Python tests ran on 0.18.0 and no Python file changed.
