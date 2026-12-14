import { spawn } from 'node:child_process';
import { render, type Instance } from 'ink';
import { App } from './App.js';
import { Controller } from './controller.js';
import { Engine } from './engine.js';
import { Store } from './store.js';
import { computeLayout } from './layout.js';
import { liveFolders, loadSession, SessionSaver } from './session.js';
import { Tabs, type Session } from './tabs.js';

const ENTER = '\x1b[?1049h\x1b[?25l';
const LEAVE = '\x1b[?25h\x1b[?1049l';

function engineCommand(): string[] {
  try {
    const cmd = JSON.parse(process.env.MYSHELL_ENGINE ?? '');
    if (Array.isArray(cmd) && cmd.length > 0) return cmd.map(String);
  } catch { /* fall through */ }
  return [process.platform === 'win32' ? 'python' : 'python3', '-m', 'myshell', '--rpc'];
}

/** Put text on the clipboard with the system tool, or the terminal's own copy code when there is none. */
function copyText(text: string): void {
  const tool = process.platform === 'win32' ? ['clip'] : process.platform === 'darwin' ? ['pbcopy'] : ['wl-copy'];
  const osc = (): void => void process.stdout.write(`\x1b]52;c;${Buffer.from(text).toString('base64')}\x07`);
  try {
    const child = spawn(tool[0] as string, tool.slice(1), { stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', osc);
    child.stdin.on('error', () => undefined);
    child.stdin.end(process.platform === 'win32' ? Buffer.from('\ufeff' + text, 'utf16le') : text);
  } catch {
    osc();
  }
}

async function main(): Promise<void> {
  if (!process.stdout.isTTY || !process.stdin.isTTY) {
    process.stderr.write('myshell: the screen needs a terminal. Use myshell --classic instead.\n');
    process.exit(1);
  }
  const command = engineCommand();
  const tabs = new Tabs();
  let instance: Instance | null = null;
  let finished = false;

  const setMouse = (on: boolean): void => {
    process.stdout.write(on ? '\x1b[?1000h\x1b[?1003h\x1b[?1006h' : '\x1b[?1006l\x1b[?1003l\x1b[?1000l');
  };
  const draw = (): void => {
    process.stdout.write(ENTER);
    if (tabs.current().store.get().mouse) setMouse(true);
    instance = render(<App tabs={tabs} />, { exitOnCtrlC: false, patchConsole: false });
  };
  const finish = (code: number): void => {
    if (finished) return;
    finished = true;
    instance?.unmount();
    for (const s of [...tabs.sessions]) s.close();
    setMouse(false);
    process.stdout.write(LEAVE);
    setTimeout(() => process.exit(code), 150);
  };

  const runInTerminal = (line: string, cwd: string): Promise<number> =>
    new Promise((resolve) => {
      instance?.unmount();
      instance = null;
      setMouse(false);
      process.stdout.write(LEAVE);
      const args = command.slice(1).filter((a) => a !== '--rpc');
      const child = spawn(command[0] as string, [...args, '--classic', '--norc', '-c', line], { stdio: 'inherit', cwd: cwd || undefined });
      const back = (code: number): void => {
        draw();
        resolve(code);
      };
      child.on('error', () => back(127));
      child.on('close', (code) => back(code ?? 1));
    });

  /** Start one more shell. It begins in the folder of the tab you are in. */
  // a tab in a split is only as wide as its pane
  const paneColumns = (s: Session | null): number => {
    const full = process.stdout.columns || 80;
    if (!tabs.pair || !s || !tabs.pair.includes(s)) return full;
    const lay = computeLayout(full, process.stdout.rows || 24, null);
    const total = lay.tooSmall ? full : lay.panels.cmd?.width ?? full;
    return tabs.pair[0] === s ? Math.floor(total / 2) : total - Math.floor(total / 2);
  };

  const openTab = async (cwd?: string): Promise<Session> => {
    const engine = new Engine(command, process.env, cwd || undefined);
    const store = new Store();
    let session: Session | null = null;
    const closeTab = (code: number): void => {
      if (!session) return;
      engine.close();
      if (tabs.remove(session) === 0) finish(code);
    };
    const controller = new Controller(store, {
      engine, runInTerminal, columns: () => paneColumns(session), rows: () => process.stdout.rows || 24,
      quit: closeTab, quitAll: () => finish(store.get().status), setMouse, copy: copyText,
      newTab: () => void openTab(store.get().cwd).catch(() => store.set({ message: { text: 'Could not open a tab.', tone: 'bad' } })),
      stepTab: (by) => tabs.step(by),
      tabName: (name) => { if (name === undefined) return tabs.labelOf(tabs.active); tabs.rename(tabs.active, name); return name; },
      tabOp: (op) => {
        if (op === 'split') {
          if (tabs.pair) { tabs.unsplit(); return; }
          const other = tabs.sessions[tabs.active + 1] ?? tabs.sessions[tabs.active - 1];
          if (other) tabs.split(other);
          else void openTab(store.get().cwd).then((s) => { tabs.go(tabs.sessions.indexOf(session as Session)); tabs.split(s); }).catch(() => undefined);
          return;
        }
        if (op === 'left') tabs.move(-1);
        else if (op === 'right') tabs.move(1);
        else if (op === 'reset') tabs.resetWidths();
        else for (const s of [...tabs.sessions]) if (s !== tabs.current()) s.close();
      },
      tabWidth: (by) => {
        if (by === 'fit') tabs.setWidth(tabs.active, 0);
        else tabs.resize(by, tabs.sessions[tabs.active] ? ` ${tabs.active + 1} ${tabs.labelOf(tabs.active)} `.length : 12);
      },
    });
    session = { store, controller, close: () => engine.close() };
    engine.onExit((code, stderr) => {
      if (finished || !session || !tabs.sessions.includes(session)) return;
      if (tabs.sessions.length === 1) {
        finished = true;
        instance?.unmount();
        setMouse(false);
        process.stdout.write(LEAVE);
        process.stderr.write(`myshell: the shell engine stopped (${code ?? 'signal'}).\n${stderr}\n`);
        process.exit(code ?? 1);
      }
      tabs.remove(session);
    });
    await controller.init();
    tabs.add(session);
    return session;
  };

  const saver = new SessionSaver(() => {
    if (tabs.sessions.length === 0) return null; // keep the last saved tabs when the final tab closes
    return {
      tabs: tabs.sessions.map((s, i) => ({ cwd: s.store.get().cwd, width: tabs.widthOf(i), ...(tabs.names.has(s) ? { name: tabs.names.get(s) as string } : {}) })),
      active: tabs.active,
      mouse: tabs.current().store.get().mouse,
      ...(tabs.pair ? { split: [tabs.sessions.indexOf(tabs.pair[0]), tabs.sessions.indexOf(tabs.pair[1])] as [number, number] } : {}),
    };
  });
  const restore = process.env.MYSHELL_FRESH ? null : loadSession();
  try {
    await openTab();
    if (restore) {
      const saved = liveFolders(restore);
      tabs.current().store.set({ mouse: saved.mouse });
      for (const t of saved.tabs.slice(1)) {
        try { const s = await openTab(t.cwd || tabs.sessions[0]?.store.get().cwd); s.store.set({ mouse: saved.mouse }); } catch { break; }
      }
      saved.tabs.forEach((t, i) => { if (tabs.sessions[i] && t.width) tabs.setWidth(i, t.width); if (tabs.sessions[i] && t.name) tabs.rename(i, t.name); });
      const sp = saved.split;
      if (sp && tabs.sessions[sp[0]] && tabs.sessions[sp[1]]) {
        tabs.go(sp[0]);
        tabs.split(tabs.sessions[sp[1]] as Session);
      }
      tabs.go(Math.min(saved.active, tabs.sessions.length - 1));
    }
    tabs.subscribe(() => saver.poke());
    saver.flush();
    process.on('exit', () => saver.flush());
  } catch (err) {
    process.stderr.write(`myshell: could not start the engine: ${(err as Error).message}\n`);
    process.exit(1);
  }
  draw();
}

void main();
