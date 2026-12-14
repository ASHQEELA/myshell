import { describe, expect, it } from 'vitest';
import { Controller, commonPrefix } from '../src/controller.js';
import type { EngineLike } from '../src/engine.js';
import { functionKey, handleKey, isMouseReport } from '../src/keys.js';
import { computeLayout, panelAt } from '../src/layout.js';
import { Store } from '../src/store.js';
import { pipHint } from '../src/hints.js';
import { Tabs, tabLabel, type Session } from '../src/tabs.js';
import { header, tabSpans, tabText } from '../src/components/panes.js';
import { parseAnsi } from '../src/ansi.js';
import { PALETTES, TEXT_ROLES, contrast, paletteFor } from '../src/theme.js';
import { fuzzyScore, rank } from '../src/fuzzy.js';
import { fitRow, quote, sanitize, truncate, wrapText, cells } from '../src/text.js';

describe('palettes', () => {
  for (const [name, p] of Object.entries(PALETTES)) {
    for (const role of TEXT_ROLES) {
      it(`${name}.${role} has contrast 4.5 on the panel`, () => {
        expect(contrast(p[role], p.panelBg)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
  it('NO_COLOR gives mono', () => expect(paletteFor('ocean', { NO_COLOR: '1' }).name).toBe('mono'));
});

describe('text', () => {
  it('removes cursor codes and keeps colors', () => {
    expect(sanitize('a\x1b[2Jb\x1b[31mc\x1b[0m')).toBe('ab\x1b[31mc\x1b[0m');
  });
  it('wraps to width', () => {
    for (const ln of wrapText('x'.repeat(25), 10)) expect(cells(ln)).toBeLessThanOrEqual(10);
  });
  it('truncates with an ellipsis', () => expect(truncate('abcdefgh', 5)).toBe('abcd…'));
  it('fits a row to the exact width', () => {
    const w = (r: ReturnType<typeof fitRow>) => r.reduce((n, s) => n + cells(s.t), 0);
    expect(w(fitRow([{ t: 'abc' }], 10))).toBe(10);
    expect(w(fitRow([{ t: 'abcdefghijkl' }], 6))).toBe(6);
  });
  it('quotes names with spaces', () => {
    expect(quote('a b')).toBe('"a b"');
    expect(quote('ok.txt')).toBe('ok.txt');
  });
});

describe('ansi', () => {
  const p = PALETTES.ocean!;
  it('maps program colors to the palette and drops stray resets', () => {
    const row = parseAnsi('\x1b[36mab\x1b[0m cd', p);
    expect(row.map((s) => s.t).join('')).toBe('ab cd');
    expect(row[0]?.c).toBe(p.info);
    expect(row[1]?.bg).toBe(p.panelBg);
  });
  it('draws dark marks on a colored background', () => {
    const row = parseAnsi('\x1b[43m\x1b[30m^\x1b[0m', p);
    expect(row[0]?.bg).toBe(p.warn);
    expect(row[0]?.c).toBe(p.panelBg);
  });
  it('swaps colors for reverse video', () => {
    const row = parseAnsi('\x1b[7mx\x1b[0m', p);
    expect(row[0]?.bg).toBe(p.text);
  });
});

describe('layout', () => {
  it('shows four panels when wide', () => {
    expect(Object.keys(computeLayout(140, 40, null).panels).sort()).toEqual(['cmd', 'cron', 'files', 'procs']);
  });
  it('shows only commands when narrow', () => {
    expect(Object.keys(computeLayout(60, 20, null).panels)).toEqual(['cmd']);
  });
  it('is too small below the minimum', () => expect(computeLayout(30, 8, null).tooSmall).toBe(true));
  it('panel widths add up', () => {
    const g = computeLayout(140, 40, null).panels;
    expect((g.files?.width ?? 0) + (g.cmd?.width ?? 0) + (g.procs?.width ?? 0)).toBe(140);
  });
});

function fakeEngine(): EngineLike & { lines: string[] } {
  const lines: string[] = [];
  return {
    lines,
    async call(method: string): Promise<never> {
      const table: Record<string, unknown> = {
        hello: { protocol: 1, version: '1', cwd: '/h', branch: '', theme: 'default', platform: 'linux', home: '/h', status: 0, history: ['ls -l'] },
        files: { cwd: '/h', entries: [{ name: '..', kind: 'up', size: 0 }, { name: 'd/', kind: 'dir', size: 0 }, { name: 'a b.txt', kind: 'text', size: 3 }] },
        procs: { procs: [{ pid: 1, ppid: 0, name: 'a', rss: 5, cpu: 1, state: 'S' }, { pid: 2, ppid: 0, name: 'b', rss: 9, cpu: 0, state: 'S' }], hasCpu: true, jobs: [] },
        sched: { cron: [], at: [], log: [], notices: [] },
        complete: { start: 0, items: ['echo', 'edit'] },
        git_status: { repo: true, branch: 'main', ahead: 1, behind: 0, files: [{ path: 'a.txt', x: ' ', y: 'M' }, { path: 'n.txt', x: '?', y: '?' }] },
        git_diff: { lines: ['@@ -1 +1 @@', '-a', '+b'], truncated: false },
        git_stage: { ok: true, error: '' },
        commands: { names: ['echo', 'edit', 'guide'] },
        env_list: { aliases: [{ name: 'll', value: 'ls -l' }], vars: [{ name: 'HOME', value: '/h', exported: true }], functions: ['f'] },
        sysinfo: { cpu: 10, memPercent: 40, memUsedKb: 1, memTotalKb: 2 },
      };
      return table[method] as never;
    },
    async run(line, onOutput) {
      lines.push(line);
      onOutput('out\n');
      return { status: line === 'false' ? 1 : 0, cwd: '/h', branch: '', seconds: 0, theme: 'default', exit: line === 'exit' ? 0 : null };
    },
    close() {},
    onExit() {},
  };
}

async function setup() {
  const engine = fakeEngine();
  const store = new Store();
  const quits: number[] = [];
  const terminal: string[] = [];
  const c = new Controller(store, {
    engine, columns: () => 140, quit: (n) => quits.push(n),
    runInTerminal: async (l) => { terminal.push(l); return 0; },
  });
  await c.init();
  return { c, store, engine, quits, terminal };
}

describe('controller', () => {
  it('loads state on init', async () => {
    const { store } = await setup();
    expect(store.get().files.entries).toHaveLength(3);
    expect(store.get().history).toEqual(['ls -l']);
  });
  it('runs a command and records output and status', async () => {
    const { c, store } = await setup();
    await c.submit('false');
    const log = store.get().log;
    expect(log.some((e) => e.kind === 'out' && e.text === 'out\n')).toBe(true);
    expect(log.find((e) => e.kind === 'cmd')?.status).toBe(1);
  });
  it('clears the output on clear and cls', async () => {
    const { c, store, engine } = await setup();
    await c.submit('false');
    await c.submit('clear');
    expect(store.get().log).toHaveLength(1);
    await c.submit('cls');
    expect(engine.lines).toEqual(['false']);
  });
  it('sends editors to the real terminal', async () => {
    const { c, terminal, engine } = await setup();
    await c.submit('nano x.txt');
    await c.submit('!ls');
    expect(terminal).toEqual(['nano x.txt', 'ls']);
    expect(engine.lines).toEqual([]);
  });
  it('top -n runs in the engine', async () => {
    const { c, engine } = await setup();
    await c.submit('top -n 1');
    expect(engine.lines).toEqual(['top -n 1']);
  });
  it('quits on exit', async () => {
    const { c, quits } = await setup();
    await c.submit('exit');
    expect(quits).toEqual([0]);
  });
  it('walks history and suggests', async () => {
    const { c, store } = await setup();
    c.historyMove(-1);
    expect(store.get().input).toBe('ls -l');
    c.setInput('ls');
    expect(c.suggestion()).toBe(' -l');
    expect(c.acceptSuggestion()).toBe(true);
    expect(store.get().input).toBe('ls -l');
  });
  it('edits the line', async () => {
    const { c, store } = await setup();
    c.insert('hello world');
    c.deleteWord();
    expect(store.get().input).toBe('hello ');
    c.backspace();
    expect(store.get().input).toBe('hello');
    c.killToStart();
    expect(store.get().input).toBe('');
  });
  it('completes to the common prefix', async () => {
    const { c, store } = await setup();
    c.setInput('e');
    await c.complete();
    expect(store.get().input).toBe('e');
    expect(commonPrefix(['echo', 'edit'])).toBe('e');
  });
  it('zooms a hidden panel when focused on a narrow screen', async () => {
    const engine = fakeEngine();
    const store = new Store();
    const c = new Controller(store, { engine, columns: () => 80, quit: () => {}, runInTerminal: async () => 0 });
    c.focus('files');
    expect(store.get().zoom).toBe('files');
    c.focus('cmd');
    expect(store.get().zoom).toBeNull();
  });
  it('asks before killing', async () => {
    const { c, store } = await setup();
    c.askKill(false);
    expect(store.get().confirm?.action).toBe('term');
    await c.answer(false);
    expect(store.get().confirm).toBeNull();
  });
  it('sorts processes by cpu then keeps the selection on the same pid', async () => {
    const { c, store } = await setup();
    expect(c.sortedProcs()[0]?.pid).toBe(1);
    c.cycleSort();
    expect(c.sortedProcs()[0]?.pid).toBe(2);
    expect(store.get().procs.pid).toBe(1);
    expect(store.get().procs.index).toBe(1);
  });
  it('filters the process list by name or pid from the keyboard', async () => {
    const { c, store } = await setup();
    await c.refreshProcs();
    c.focus('procs');
    handleKey(c, store.get(), { input: '/' } as never);
    expect(store.get().procs.typing).toBe(true);
    handleKey(c, store.get(), { input: 'b' } as never);
    expect(c.sortedProcs().map((p) => p.name)).toEqual(['b']);
    expect(store.get().procs.pid).toBe(2);
    handleKey(c, store.get(), { input: '', return: true } as never);
    expect(store.get().procs.typing).toBe(false);
    expect(store.get().procs.filter).toBe('b');
    expect(store.get().focus).toBe('procs');
    handleKey(c, store.get(), { input: '', escape: true } as never);
    expect(store.get().procs.filter).toBe('');
    expect(c.sortedProcs().length).toBe(2);
    expect(store.get().focus).toBe('procs');
    handleKey(c, store.get(), { input: '/' } as never);
    handleKey(c, store.get(), { input: '2' } as never);
    expect(c.sortedProcs().map((p) => p.pid)).toEqual([2]);
    handleKey(c, store.get(), { input: '', backspace: true } as never);
    expect(c.sortedProcs().length).toBe(2);
    handleKey(c, store.get(), { input: '', escape: true } as never);
    expect(store.get().procs.typing).toBe(false);
  });
});

describe('input while running', () => {
  it('sends typed lines to the running command', async () => {
    const calls: Array<[string, unknown]> = [];
    const engine = fakeEngine();
    const base = engine.call.bind(engine);
    engine.call = (async (m: string, p: unknown) => { calls.push([m, p]); return base(m as never, p as never); }) as never;
    let release: () => void = () => {};
    engine.run = () => new Promise((res) => { release = () => res({ status: 0, cwd: '/h', branch: '', seconds: 0, theme: 'default', exit: null }); });
    const store = new Store();
    const c = new Controller(store, { engine, columns: () => 140, quit: () => {}, runInTerminal: async () => 0 });
    await c.init();
    const done = c.submit('guide');
    await c.submit('1');
    expect(calls.some(([m, p]) => m === 'stdin' && (p as { data: string }).data === '1\n')).toBe(true);
    release();
    await done;
  });
});

describe('help screen', () => {
  it('opens on the commands panel, stops scrolling at the end and lets you leave', async () => {
    const { c, store } = await setup();
    c.focus('procs');
    c.toggleHelp();
    expect(store.get().focus).toBe('cmd');
    for (let i = 0; i < 200; i++) c.scrollHelp(1);
    const end = store.get().helpScroll;
    expect(end).toBeLessThan(200);
    c.scrollHelp(-1);
    expect(store.get().helpScroll).toBe(end - 1);
    await c.mouse(60, 5, 65);
    expect(store.get().help).toBe(true);
    c.focus('procs');
    expect(store.get().help).toBe(false);
  });
  it('closes on a click in another panel', async () => {
    const { c, store } = await setup();
    c.toggleHelp();
    await c.mouse(5, 4, 0);
    expect(store.get().help).toBe(false);
    expect(store.get().focus).toBe('files');
  });
});

describe('mouse reports', () => {
  it('spots mouse text that reached the input', () => {
    expect(isMouseReport('[<0;83;30M')).toBe(true);
    expect(isMouseReport('\x1b[<64;10;5M')).toBe(true);
    expect(isMouseReport('[<0;83;30M[<0;83;30m')).toBe(true);
    expect(isMouseReport('[<0;8')).toBe(true);
    expect(isMouseReport('hello')).toBe(false);
    expect(isMouseReport('[')).toBe(false);
  });
});

describe('keys', () => {
  it('maps function keys', () => {
    expect(functionKey('\x1bOP')).toBe(1);
    expect(functionKey('\x1b[15~')).toBe(5);
    expect(functionKey('x')).toBeNull();
  });
  it('a pasted block with a newline runs the first line', async () => {
    const { c, store, engine } = await setup();
    handleKey(c, store.get(), { input: 'echo hi\r' });
    await new Promise((r) => setTimeout(r, 20));
    expect(engine.lines).toEqual(['echo hi']);
  });
  it('ignores unknown escape sequences', async () => {
    const { c, store } = await setup();
    handleKey(c, store.get(), { input: '\x1b[99~' });
    expect(store.get().input).toBe('');
  });
  it('ctrl+p focuses processes and ctrl+g opens help', async () => {
    const { c, store } = await setup();
    handleKey(c, store.get(), { input: 'p', ctrl: true });
    expect(store.get().focus).toBe('procs');
    handleKey(c, store.get(), { input: 'g', ctrl: true });
    expect(store.get().help).toBe(true);
  });
  it('alt+3 focuses processes', async () => {
    const { c, store } = await setup();
    handleKey(c, store.get(), { input: '3', meta: true });
    expect(store.get().focus).toBe('procs');
  });
});

describe('fuzzy search', () => {
  it('matches letters in order', () => {
    expect(fuzzyScore('gt', 'git')).not.toBeNull();
    expect(fuzzyScore('tg', 'git')).toBeNull();
  });
  it('ranks word starts and runs first', () => {
    expect(rank(['xxgxxuxx', 'guide', 'big uv'], 'gu', (x) => x)[0]).toBe('guide');
  });
  it('keeps everything for an empty query', () => expect(rank(['a', 'b'], '', (x) => x)).toEqual(['a', 'b']));
});

describe('git panel', () => {
  it('loads status and the diff of the first file', async () => {
    const { c, store } = await setup();
    await c.refreshGit();
    const g = store.get().git;
    expect(g.branch).toBe('main');
    expect(g.files).toHaveLength(2);
    expect(g.diff).toEqual(['@@ -1 +1 @@', '-a', '+b']);
  });
  it('opens zoomed when focused and ctrl+b works', async () => {
    const { c, store } = await setup();
    handleKey(c, store.get(), { input: 'b', ctrl: true });
    expect(store.get().focus).toBe('git');
    expect(store.get().zoom).toBe('git');
  });
  it('commit types the command and returns to the command line', async () => {
    const { c, store } = await setup();
    c.focus('git');
    handleKey(c, store.get(), { input: 'c' });
    expect(store.get().input).toBe('git commit -m "');
    expect(store.get().focus).toBe('cmd');
  });
  it('moves the selection', async () => {
    const { c, store } = await setup();
    await c.refreshGit();
    await c.moveGit(1);
    expect(store.get().git.index).toBe(1);
    await c.moveGit(5);
    expect(store.get().git.index).toBe(1);
  });
});

describe('palette', () => {
  it('lists history first in history mode and filters as you type', async () => {
    const { c, store } = await setup();
    await c.openPalette('history');
    expect(store.get().palette.items.map((i) => i.label)).toEqual(['ls -l']);
    c.paletteType('zz');
    expect(store.get().palette.items).toHaveLength(0);
  });
  it('offers actions, files and commands', async () => {
    const { c, store } = await setup();
    await c.openPalette('all');
    const kinds = new Set(store.get().palette.items.map((i) => i.kind));
    expect(kinds).toEqual(new Set(['action', 'history', 'file', 'command']));
  });
  it('choosing a history item fills the command line', async () => {
    const { c, store } = await setup();
    await c.openPalette('history');
    await c.paletteChoose();
    expect(store.get().input).toBe('ls -l');
    expect(store.get().palette.open).toBe(false);
  });
  it('choosing an action runs it', async () => {
    const { c, store } = await setup();
    await c.openPalette('all');
    for (const ch of 'go to proc') c.paletteType(ch);
    await c.paletteChoose();
    expect(store.get().focus).toBe('procs');
  });
  it('keys: ctrl+k opens, escape closes', async () => {
    const { c, store } = await setup();
    handleKey(c, store.get(), { input: 'k', ctrl: true });
    await new Promise((r) => setTimeout(r, 10));
    expect(store.get().palette.open).toBe(true);
    handleKey(c, store.get(), { input: '', escape: true });
    expect(store.get().palette.open).toBe(false);
  });
});

describe('completion popup', () => {
  it('opens a list and tab walks through it', async () => {
    const { c, store } = await setup();
    c.setInput('e');
    await c.complete();
    expect(store.get().popup?.items).toEqual(['echo', 'edit']);
    c.popupMove(1);
    expect(store.get().input).toBe('echo');
    c.popupMove(1);
    expect(store.get().input).toBe('edit');
    c.closePopup();
    expect(store.get().popup).toBeNull();
  });
  it('any other key closes the list and types', async () => {
    const { c, store } = await setup();
    c.setInput('e');
    await c.complete();
    handleKey(c, store.get(), { input: 'x' });
    expect(store.get().popup).toBeNull();
    expect(store.get().input).toBe('ex');
  });
});

describe('find, copy and themes', () => {
  it('ctrl+s opens find, typing sets the query, escape closes', async () => {
    const { c, store } = await setup();
    handleKey(c, store.get(), { input: 's', ctrl: true });
    expect(store.get().find.open).toBe(true);
    handleKey(c, store.get(), { input: 'a' });
    expect(store.get().find.query).toBe('a');
    handleKey(c, store.get(), { input: '', escape: true });
    expect(store.get().find.open).toBe(false);
  });
  it('copies the last output', async () => {
    const engine = fakeEngine();
    const store = new Store();
    const copied: string[] = [];
    const c = new Controller(store, { engine, columns: () => 140, quit: () => {}, runInTerminal: async () => 0, copy: (t) => copied.push(t) });
    await c.init();
    await c.submit('echo x');
    c.copyLast();
    expect(copied).toEqual(['out\n']);
  });
  it('previews a theme while you move and restores it on escape', async () => {
    const { c, store } = await setup();
    await c.openThemes();
    c.paletteMove(1);
    expect(store.get().theme).toBe('ocean');
    c.closePalette();
    expect(store.get().theme).toBe('default');
  });
  it('keeps the chosen theme by running the theme command', async () => {
    const { c, engine } = await setup();
    await c.openThemes();
    c.paletteMove(2);
    await c.paletteChoose();
    expect(engine.lines).toEqual(['theme forest']);
  });
});

describe('mouse', () => {
  it('finds the panel under the pointer', () => {
    expect(panelAt(140, 40, null, 5, 5)?.name).toBe('files');
    expect(panelAt(140, 40, null, 60, 5)?.name).toBe('cmd');
    expect(panelAt(140, 40, null, 120, 5)?.name).toBe('procs');
    expect(panelAt(140, 40, null, 120, 36)?.name).toBe('cron');
    expect(panelAt(140, 40, null, 5, 1)).toBeNull();
    expect(panelAt(140, 40, 'git', 5, 5)?.name).toBe('git');
  });
  it('numbers the rows inside a panel from the title line', () => {
    expect(panelAt(140, 40, null, 5, 2)?.row).toBe(-1);
    expect(panelAt(140, 40, null, 5, 3)?.row).toBe(0);
  });
  it('a click focuses a panel and a second click on a file opens it', async () => {
    const { c, store } = await setup();
    await c.mouse(5, 4, 0); // row 1 is the "d/" folder
    expect(store.get().focus).toBe('files');
    expect(store.get().files.index).toBe(1);
  });
  it('the wheel scrolls the panel under it', async () => {
    const { c, store } = await setup();
    await c.mouse(60, 5, 64);
    expect(store.get().scroll).toBe(3);
  });
});

describe('panel frame', () => {
  it('draws every border row exactly as wide as the panel', async () => {
    const { frame } = await import('../src/components/rows.js');
    for (const [w, title, hint] of [[40, 'Commands', ''], [30, 'Processes', 'sort cpu'], [20, 'A', 'x']] as const) {
      const rows = frame([], w, 5, title, true, PALETTES.default!, hint);
      for (const r of rows) expect(r.reduce((n, g) => n + [...g.t].length, 0)).toBe(w);
    }
  });
});

describe('tabs', () => {
  const make = async (): Promise<Session> => {
    const { c, store } = await setup();
    return { store, controller: c, close: () => undefined };
  };
  it('adds, switches and removes tabs', async () => {
    const tabs = new Tabs();
    const a = await make();
    const b = await make();
    tabs.add(a);
    tabs.add(b);
    expect(tabs.active).toBe(1);
    tabs.step(1);
    expect(tabs.current()).toBe(a);
    expect(tabs.remove(a)).toBe(1);
    expect(tabs.current()).toBe(b);
    expect(tabs.remove(b)).toBe(0);
  });
  it('redraws when a tab changes', async () => {
    const tabs = new Tabs();
    const a = await make();
    tabs.add(a);
    const v = tabs.version;
    a.store.set({ input: 'x' });
    expect(tabs.version).toBeGreaterThan(v);
  });
  it('header spans match the labels', () => {
    const spans = tabSpans(['a', 'bb']);
    expect(spans[0]![1] - spans[0]![0] + 1).toBe(7);
    expect(spans[1]![0]).toBeGreaterThan(spans[0]![1]);
  });
  it('moves a tab, resets widths and tracks the hover', async () => {
    const tabs = new Tabs();
    const a = await make(); const b = await make();
    tabs.add(a); tabs.add(b);
    tabs.go(0);
    tabs.move(1);
    expect(tabs.sessions[1]).toBe(a);
    expect(tabs.active).toBe(1);
    tabs.move(1);
    expect(tabs.active).toBe(1);
    tabs.setWidth(0, 12); tabs.setWidth(1, 14);
    tabs.resetWidths();
    expect(tabs.widthOf(0) + tabs.widthOf(1)).toBe(0);
    tabs.setHover(1);
    expect(tabs.hover).toBe(1);
  });
  it('opens the tab menu with every tab action', async () => {
    const a = await make();
    a.controller.openTabMenu();
    const pal = a.store.get().palette;
    expect(pal.open && pal.mode).toBe('tabs');
    expect(pal.items.map((i) => i.value)).toEqual(expect.arrayContaining(['tab-wider', 'tab-fit', 'tab-left', 'tab-right', 'tab-reset', 'tab-others', 'quit']));
  });
  it('renames a tab and drags it to a new place', async () => {
    const tabs = new Tabs();
    const a = await make(); const b = await make(); const c = await make();
    tabs.add(a); tabs.add(b); tabs.add(c);
    tabs.rename(1, '  api   server  ');
    expect(tabs.labelOf(1)).toBe('api server');
    tabs.rename(1, '');
    expect(tabs.labelOf(1)).toBe(tabLabel(b.store.get()));
    tabs.rename(0, 'x'.repeat(50));
    expect(tabs.labelOf(0)).toHaveLength(30);
    tabs.go(0);
    tabs.moveTo(0, 2);
    expect(tabs.sessions.map((s) => s)).toEqual([b, c, a]);
    expect(tabs.active).toBe(2);
    tabs.moveTo(5, 0);
    expect(tabs.sessions[0]).toBe(b);
  });
  it('opens the rename box with the current name', async () => {
    const a = await make();
    const seen: string[] = [];
    (a.controller as unknown as { deps: { tabName?: (n?: string) => string } }).deps.tabName = (n) => { if (n !== undefined) seen.push(n); return 'cur'; };
    a.controller.openRename();
    expect(a.store.get().palette).toMatchObject({ open: true, mode: 'rename', query: 'cur' });
    a.controller.paletteType('2');
    await a.controller.paletteChoose();
    expect(seen).toEqual(['cur2']);
    expect(a.store.get().palette.open).toBe(false);
  });
  it('splits two tabs, swaps panes with the arrows and ends the split when you leave', async () => {
    const tabs = new Tabs();
    const a = await make(); const b = await make(); const c = await make();
    tabs.add(a); tabs.add(b); tabs.add(c);
    tabs.go(1);
    tabs.split(c);
    expect(tabs.pair).toEqual([b, c]);
    tabs.step(1);
    expect(tabs.current()).toBe(c);
    tabs.step(1);
    expect(tabs.current()).toBe(b);
    expect(tabs.pair).not.toBeNull();
    tabs.go(0);
    expect(tabs.pair).toBeNull();
    tabs.go(1); tabs.split(a);
    expect(tabs.pair).toEqual([a, b]);
    tabs.remove(a);
    expect(tabs.pair).toBeNull();
  });
  it('shows the menu dots only on the open or hovered tab', () => {
    expect(tabText(0, 'a', 0, false).endsWith('  ')).toBe(true);
    expect(tabText(0, 'a', 0, true).endsWith('⋯ ')).toBe(true);
    expect(cells(tabText(0, 'a', 0, true))).toBe(cells(tabText(0, 'a', 0, false)));
  });
  it('resizes a tab, clamps it and goes back to fit', async () => {
    const tabs = new Tabs();
    const a = await make();
    tabs.add(a);
    expect(tabs.widthOf(0)).toBe(0);
    tabs.resize(4, 10);
    expect(tabs.widthOf(0)).toBe(14);
    tabs.setWidth(0, 2);
    expect(tabs.widthOf(0)).toBe(6);
    tabs.setWidth(0, 500);
    expect(tabs.widthOf(0)).toBe(40);
    tabs.setWidth(0, 0);
    expect(tabs.widthOf(0)).toBe(0);
  });
  it('draws a fixed width tab padded or cut', () => {
    expect(tabSpans(['a', 'bb'], [12, 0])[0]).toEqual([11, 22]);
    const text = (labels: string[], widths: number[]) => header(new Store().get(), PALETTES.default!, 100, { labels, active: 0, widths }).map((g) => g.t).join('');
    expect(text(['one', 'two'], [12, 0])).toContain(' 1 one    ⋯ ');
    expect(text(['averyverylongname', 'two'], [8, 0])).toContain(' 1 av…⋯ ');
  });
  it('shows tab labels only when there are several', async () => {
    const { store } = await setup();
    const row = (labels: string[]) => header(store.get(), PALETTES.default!, 100, { labels, active: 0 }).map((g) => g.t).join('');
    expect(row(['one'])).not.toContain(' 1 one ');
    expect(row(['one', 'two'])).toContain(' 2 two ');
  });
});

describe('aliases and variables', () => {
  it('lists the three sections and switches between them', async () => {
    const { c, store } = await setup();
    c.focus('env');
    await c.refreshEnv();
    expect(c.envRows()[0]?.name).toBe('ll');
    c.switchEnv(1);
    expect(c.envRows()[0]).toMatchObject({ name: 'HOME', note: 'exported' });
    c.switchEnv(1);
    expect(c.envRows()[0]?.name).toBe('f');
    expect(store.get().zoom).toBe('env');
  });
  it('edit types the alias command, delete runs unalias', async () => {
    const { c, store, engine } = await setup();
    await c.refreshEnv();
    c.envEdit(false);
    expect(store.get().input).toBe("alias ll='ls -l'");
    await c.envDelete();
    expect(engine.lines).toEqual(['unalias ll']);
  });
  it('ctrl+o opens the panel', async () => {
    const { c, store } = await setup();
    handleKey(c, store.get(), { input: 'o', ctrl: true });
    expect(store.get().focus).toBe('env');
  });
});

describe("Pip's hints", () => {
  const withInput = async (text: string) => {
    const { store, c } = await setup();
    c.setInput(text);
    return pipHint(store.get());
  };
  it('explains pipes, redirects and open quotes', async () => {
    expect(await withInput('ls | wc')).toContain('pipe');
    expect(await withInput('echo hi > f')).toContain('file');
    expect(await withInput('echo "hi')).toContain('quote');
  });
  it('knows a few commands', async () => {
    expect(await withInput('git st')).toContain('Ctrl+B');
    expect(await withInput('rm x')).toContain('deletes');
  });
  it('is quiet for an ordinary line', async () => expect(await withInput('whoami')).toBe(''));
});
