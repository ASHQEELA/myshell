import type { EngineLike } from './engine.js';
import { HELP, NEEDS_TERMINAL } from './help.js';
import { computeLayout, panelAt, visibleNormally } from './layout.js';
import type { ProcInfo } from './protocol.js';
import { rank } from './fuzzy.js';
import { Store, type PaletteItem, type PanelName, type SortMode, type State, type Tone } from './store.js';
import { quote } from './text.js';
import type { App, AppHost, AppKind } from './apps/base.js';
import { DrawApp } from './apps/draw.js';
import { CodeApp } from './apps/code.js';
import { MailApp } from './apps/mail.js';
import { HttpApp } from './apps/http.js';
import { NotesApp } from './apps/notes.js';
import { JsonApp } from './apps/json.js';
import { DiskApp } from './apps/disk.js';
import { LiveApp, parseInterval } from './apps/live.js';
import { GitApp } from './apps/git.js';
import { procTopRows } from './components/panes.js';
import { NetSimApp } from './apps/netsim.js';
import { DbApp } from './apps/dbview.js';
import { resolvePath } from './apps/base.js';
import { TasksApp } from './apps/tasks.js';
import { DockerApp } from './apps/docker.js';
import { PlayApp } from './apps/play.js';
import { CalcApp } from './apps/calc.js';
import { TimerApp } from './apps/timer.js';
import { WelcomeApp } from './apps/welcome.js';

const LOG_LIMIT = 400;
export const PANELS: PanelName[] = ['cmd', 'files', 'procs', 'cron'];

export interface Deps {
  engine: EngineLike;
  /** Run a line with the real terminal, then return. The screen is hidden meanwhile. */
  runInTerminal: (line: string, cwd: string) => Promise<number>;
  /** The current time. Tests set it. */
  now?: () => Date;
  /** The terminal width, read when a panel is focused. */
  columns: () => number;
  rows?: () => number;
  quit: (code: number) => void;
  /** Put text on the clipboard. */
  copy?: (text: string) => void;
  /** Turn the terminal's mouse reporting on or off. */
  setMouse?: (on: boolean) => void;
  /** Tabs. Left out when the screen has a single shell. */
  newTab?: () => void;
  stepTab?: (by: number) => void;
  /** Change the width of the open tab: by some columns, or 'fit' to follow the label. */
  tabWidth?: (by: number | 'fit') => void;
  /** Close every tab and leave. */
  quitAll?: () => void;
}

/** Everything the screen does. The React parts only draw the store and forward keys here. */
export class Controller {
  /** The full-screen program that is open, if any. */
  app: App | null = null;

  constructor(public store: Store, private deps: Deps) {}

  private get s(): State {
    return this.store.get();
  }

  say(text: string, tone: Tone = 'muted'): void {
    this.store.set({ message: { text, tone } });
    if (text && this.app) {
      // inside a program the key hints matter more, so a message fades after a few seconds
      const t = setTimeout(() => { if (this.s.message.text === text) this.store.set({ message: { text: '', tone: 'muted' } }); }, 5000);
      t.unref?.();
    }
  }

  // ---- start up
  async init(): Promise<void> {
    const hello = await this.deps.engine.call('hello', {});
    this.store.set({
      version: hello.version, platform: hello.platform, home: hello.home, cwd: hello.cwd,
      branch: hello.branch, theme: hello.theme, status: hello.status, history: hello.history,
    });
    this.tickClock();
    if (hello.firstRun) {
      // the first time on this computer, Pip welcomes the person with a short tour
      this.openApp('welcome');
      void this.deps.engine.call('welcome_seen', {}).catch(() => undefined);
    }
    await Promise.all([this.refreshFiles(), this.refreshProcs(), this.refreshSched()]);
  }

  /** Keep the header clock current. The screen calls this every few seconds. */
  tickClock(): void {
    const d = this.deps.now?.() ?? new Date();
    const clock = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (clock !== this.s.clock) this.store.set({ clock });
  }

  // ---- the log
  private addEntry(kind: 'cmd' | 'out' | 'note', text: string): number {
    const id = this.s.nextId;
    let log = [...this.s.log, { id, kind, text }];
    if (log.length > LOG_LIMIT) log = log.slice(-(LOG_LIMIT - 100));
    this.store.set({ log, nextId: id + 1, scroll: 0 });
    return id;
  }

  note(text: string): void {
    this.addEntry('note', text);
  }

  private appendOutput(id: number, chunk: string): void {
    this.store.set((s) => ({
      log: s.log.map((e) => (e.id === id ? { ...e, text: e.text + chunk } : e)),
      scroll: 0,
    }));
  }

  private setStatus(id: number, status: number): void {
    this.store.set((s) => ({ log: s.log.map((e) => (e.id === id ? { ...e, status } : e)), status }));
  }

  clearLog(): void {
    this.store.set({ log: [{ id: this.s.nextId, kind: 'note', text: 'Cleared. Press F1 for the keys.' }], nextId: this.s.nextId + 1, scroll: 0 });
  }

  // ---- running commands
  needsTerminal(line: string): boolean {
    if (line.startsWith('!')) return true;
    const words = line.trim().split(/\s+/);
    const first = words[0] ?? '';
    if (first === 'hosts') return ['connect', 'ssh', 'run', 'cp'].includes(words[1] ?? ''); // these may ask for a password
    if (!NEEDS_TERMINAL.has(first)) return false;
    return !(first === 'top' && words.includes('-n')); // top -n 1 prints once and returns
  }

  async submit(raw: string): Promise<void> {
    if (this.s.running) {
      await this.sendLine(raw);
      return;
    }
    const line = raw.trim();
    if (!line) return;
    const history = this.s.history[this.s.history.length - 1] === line ? this.s.history : [...this.s.history, line];
    this.store.set({ history, histPos: -1, draft: '' });
    if (line === 'clear' || line === 'cls') return this.clearLog();
    const launch = parseAppLine(line);
    if (launch) return this.openApp(launch.kind, launch.args);
    const cmdId = this.addEntry('cmd', line);
    if (this.needsTerminal(line)) {
      const status = await this.deps.runInTerminal(line.replace(/^!/, ''), this.s.cwd);
      this.setStatus(cmdId, status);
      await this.afterCommand();
      return;
    }
    this.store.set({ running: line });
    this.outId = null;
    try {
      const result = await this.deps.engine.run(line, (chunk) => {
        if (this.outId === null) this.outId = this.addEntry('out', '');
        this.appendOutput(this.outId, chunk);
      }, this.outputWidth());
      this.setStatus(cmdId, result.status);
      this.store.set({ cwd: result.cwd, branch: result.branch, theme: result.theme, running: null });
      if (result.exit !== null) {
        this.store.set({ exited: result.exit });
        this.deps.quit(result.exit);
        return;
      }
    } catch (err) {
      this.addEntry('note', `The shell engine stopped: ${(err as Error).message}`);
      this.store.set({ running: null });
    }
    await this.afterCommand();
  }

  private outId: number | null = null;

  /** Programs wrap their output to this many columns, so it fits the command panel. */
  private outputWidth(): number {
    const cols = this.deps.columns();
    const box = computeLayout(cols, 40, this.s.zoom === 'cmd' ? null : this.s.zoom).panels.cmd;
    return Math.max(20, (box?.width ?? cols) - 2);
  }

  /** A command is running and waits for input, like guide or read. Send it the line. */
  private async sendLine(raw: string): Promise<void> {
    if (this.outId === null) this.outId = this.addEntry('out', '');
    this.appendOutput(this.outId, raw + '\n');
    try {
      await this.deps.engine.call('stdin', { data: raw + '\n' });
    } catch {
      this.say('Could not send the line.', 'bad');
    }
  }

  async endInput(): Promise<void> {
    if (this.s.running) await this.deps.engine.call('eof', {}).catch(() => undefined);
  }

  private async afterCommand(): Promise<void> {
    await Promise.allSettled([this.refreshFiles(), this.refreshSched(), ...(this.s.focus === 'git' ? [this.refreshGit()] : [])]);
  }

  async cancel(): Promise<boolean> {
    if (!this.s.running) return false;
    try {
      const { stopped } = await this.deps.engine.call('cancel', {});
      this.say(stopped ? `Stopped ${stopped} process(es).` : 'Ended the input of the command.', 'warn');
    } catch {
      this.say('Could not stop the command.', 'bad');
    }
    return true;
  }

  // ---- editing the command line
  insert(text: string): void {
    const { input, cursor } = this.s;
    this.store.set({ input: input.slice(0, cursor) + text + input.slice(cursor), cursor: cursor + text.length, histPos: -1 });
  }

  backspace(): void {
    const { input, cursor } = this.s;
    if (cursor > 0) this.store.set({ input: input.slice(0, cursor - 1) + input.slice(cursor), cursor: cursor - 1 });
  }

  moveCursor(to: number | 'home' | 'end' | 'left' | 'right'): void {
    const { input, cursor } = this.s;
    const next = to === 'home' ? 0 : to === 'end' ? input.length : to === 'left' ? cursor - 1 : to === 'right' ? cursor + 1 : to;
    this.store.set({ cursor: Math.max(0, Math.min(input.length, next)) });
  }

  killToStart(): void {
    const { input, cursor } = this.s;
    this.store.set({ input: input.slice(cursor), cursor: 0 });
  }

  killToEnd(): void {
    this.store.set({ input: this.s.input.slice(0, this.s.cursor) });
  }

  deleteWord(): void {
    const { input, cursor } = this.s;
    const cut = input.slice(0, cursor).trimEnd().lastIndexOf(' ') + 1;
    this.store.set({ input: input.slice(0, cut) + input.slice(cursor), cursor: cut });
  }

  setInput(text: string): void {
    this.store.set({ input: text, cursor: text.length, histPos: -1 });
  }

  historyMove(step: number): void {
    const { history, histPos, input } = this.s;
    if (history.length === 0) return;
    let pos = histPos;
    let draft = this.s.draft;
    if (pos === -1) {
      if (step > 0) return;
      draft = input;
      pos = history.length;
    }
    pos = Math.max(0, Math.min(history.length, pos + step));
    const text = pos === history.length ? draft : (history[pos] as string);
    this.store.set({ input: text, cursor: text.length, draft, histPos: pos === history.length ? -1 : pos });
  }

  suggestion(): string {
    const { input, cursor, history } = this.s;
    if (!input || cursor !== input.length) return '';
    for (let i = history.length - 1; i >= 0; i--) {
      const h = history[i] as string;
      if (h.startsWith(input) && h !== input) return h.slice(input.length);
    }
    return '';
  }

  acceptSuggestion(): boolean {
    const hint = this.suggestion();
    if (!hint) return false;
    this.insert(hint);
    return true;
  }

  async complete(): Promise<void> {
    const { input, cursor } = this.s;
    const res = await this.deps.engine.call('complete', { line: input, cursor });
    if (res.items.length === 0) {
      this.say('No completions.');
      return;
    }
    const word = input.slice(res.start, cursor);
    const common = commonPrefix(res.items);
    const tail = input.slice(cursor);
    if (res.items.length === 1) {
      const done = input.slice(0, res.start) + res.items[0];
      this.store.set({ input: done + tail, cursor: done.length });
      this.say('');
      return;
    }
    const typed = common.length > word.length ? common : word;
    if (common.length > word.length) {
      const done = input.slice(0, res.start) + common;
      this.store.set({ input: done + tail, cursor: done.length });
    }
    this.say('');
    this.store.set({ popup: { items: res.items.slice(0, 200), index: -1, start: res.start, word: typed } });
  }

  popupMove(by: number): void {
    const pop = this.s.popup;
    if (!pop) return;
    const n = pop.items.length;
    const next = pop.index < 0 ? (by > 0 ? 0 : n - 1) : (pop.index + by + n) % n;
    const input = this.s.input;
    const tail = input.slice(this.s.cursor);
    const base = input.slice(0, pop.start) + pop.items[next];
    this.store.set({ input: base + tail, cursor: base.length, popup: { ...pop, index: next } });
  }

  closePopup(): void {
    if (this.s.popup) this.store.set({ popup: null });
  }

  scrollBy(rows: number): void {
    this.store.set({ scroll: Math.max(0, this.s.scroll + rows) });
  }

  // ---- panels and focus
  focus(name: PanelName): void {
    const cols = this.deps.columns();
    let zoom = this.s.zoom;
    if (name !== 'cmd' && !visibleNormally(name, cols)) zoom = name;
    else if (zoom !== null && zoom !== name) zoom = null;
    if (name === 'cmd') zoom = null;
    this.store.set({ focus: name, zoom, help: false, popup: null });
    if (name === 'git') void this.refreshGit().catch(() => undefined);
    if (name === 'env') void this.refreshEnv().catch(() => undefined);
  }

  cycle(step: number): void {
    const cols = this.deps.columns();
    const names = this.s.zoom === null ? PANELS.filter((n) => visibleNormally(n, cols)) : PANELS;
    const at = names.indexOf(this.s.focus);
    this.focus(names[(Math.max(0, at) + step + names.length) % names.length] as PanelName);
  }

  toggleZoom(): void {
    if (this.s.focus === 'cmd') return;
    this.store.set({ zoom: this.s.zoom === this.s.focus ? null : this.s.focus });
  }

  toggleHelp(): void {
    // the keys list draws in the Commands panel, so show that panel while it is open
    if (this.s.help) this.store.set({ help: false, helpScroll: 0 });
    else this.store.set({ help: true, helpScroll: 0, focus: 'cmd', zoom: null, popup: null });
  }

  scrollHelp(by: number): void {
    const rows = this.deps.rows?.() ?? 24;
    const room = Math.max(1, (computeLayout(this.deps.columns(), rows, null).panels.cmd?.height ?? 10) - 2);
    const max = Math.max(0, HELP.length - room);
    this.store.set({ helpScroll: Math.max(0, Math.min(max, this.s.helpScroll + by)) });
  }

  // ---- files
  async refreshFiles(): Promise<void> {
    const res = await this.deps.engine.call('files', { path: this.s.cwd || undefined, hidden: this.s.files.hidden });
    this.store.set((s) => ({
      files: { ...s.files, entries: res.entries, index: Math.max(0, Math.min(s.files.index, res.entries.length - 1)) },
    }));
  }

  moveFile(by: number | 'home' | 'end'): void {
    const { entries, index } = this.s.files;
    const next = by === 'home' ? 0 : by === 'end' ? entries.length - 1 : index + by;
    this.store.set((s) => ({ files: { ...s.files, index: Math.max(0, Math.min(entries.length - 1, next)) } }));
  }

  async goParent(): Promise<void> {
    const came = (this.s.cwd.split(/[\\/]/).filter(Boolean).pop() ?? '') + '/';
    await this.chdir('..');
    const at = this.s.files.entries.findIndex((e) => e.name === came);
    this.store.set((s) => ({ files: { ...s.files, index: Math.max(0, at) } }));
  }

  private async chdir(path: string): Promise<void> {
    try {
      const res = await this.deps.engine.call('chdir', { path });
      this.store.set((s) => ({ cwd: res.cwd, branch: res.branch, files: { ...s.files, index: 0 } }));
      await this.refreshFiles();
    } catch (err) {
      this.say((err as Error).message, 'bad');
    }
  }

  async openSelected(): Promise<void> {
    const entry = this.s.files.entries[this.s.files.index];
    if (!entry) return;
    if (entry.kind === 'dir' || entry.kind === 'up') {
      await this.chdir(entry.name.replace(/\/$/, ''));
    } else {
      await this.submit(`edit ${quote(entry.name)}`);
    }
  }

  async editSelected(): Promise<void> {
    const entry = this.s.files.entries[this.s.files.index];
    if (entry && entry.kind !== 'dir' && entry.kind !== 'up') await this.submit(`edit ${quote(entry.name)}`);
  }

  insertSelectedName(): void {
    const entry = this.s.files.entries[this.s.files.index];
    if (!entry || entry.kind === 'up') return;
    this.insert(quote(entry.name.replace(/\/$/, '')) + ' ');
    this.focus('cmd');
  }

  async toggleHidden(): Promise<void> {
    this.store.set((s) => ({ files: { ...s.files, hidden: !s.files.hidden } }));
    await this.refreshFiles();
    this.say('Hidden files ' + (this.s.files.hidden ? 'shown' : 'hidden'));
  }

  // ---- processes
  sortedProcs(): ProcInfo[] {
    const { rows, sort, hasCpu } = this.s.procs;
    const mode: SortMode = sort === 'cpu' && !hasCpu ? 'mem' : sort;
    const by: Record<SortMode, (a: ProcInfo, b: ProcInfo) => number> = {
      cpu: (a, b) => b.cpu - a.cpu || b.rss - a.rss,
      mem: (a, b) => b.rss - a.rss,
      pid: (a, b) => a.pid - b.pid,
    };
    const f = this.s.procs.filter.trim().toLowerCase();
    const shown = f ? rows.filter((r) => r.name.toLowerCase().includes(f) || String(r.pid).includes(f)) : rows;
    return [...shown].sort(by[mode]);
  }

  /** Typing a filter into the process list. `typing` is true while the keys go to the filter. */
  setProcFilter(text: string, typing = this.s.procs.typing): void {
    this.store.set((s) => ({ procs: { ...s.procs, filter: text, typing, index: 0, pid: null } }));
    this.syncProcSelection();
  }

  async refreshProcs(): Promise<void> {
    const res = await this.deps.engine.call('procs', {});
    this.store.set((s) => ({ procs: { ...s.procs, rows: res.procs, hasCpu: res.hasCpu, jobs: res.jobs } }));
    this.syncProcSelection();
  }

  /** Keep the selection on the same process while the list reorders. */
  private syncProcSelection(): void {
    const list = this.sortedProcs();
    const { pid, index } = this.s.procs;
    let at = pid === null ? -1 : list.findIndex((p) => p.pid === pid);
    if (at < 0) at = Math.max(0, Math.min(index, list.length - 1));
    this.store.set((s) => ({ procs: { ...s.procs, index: at, pid: list[at]?.pid ?? null } }));
  }

  moveProc(by: number): void {
    const list = this.sortedProcs();
    if (!list.length) return;
    const at = Math.max(0, Math.min(list.length - 1, this.s.procs.index + by));
    this.store.set((s) => ({ procs: { ...s.procs, index: at, pid: list[at]?.pid ?? null } }));
  }

  cycleSort(): void {
    const order: SortMode[] = ['cpu', 'mem', 'pid'];
    const next = order[(order.indexOf(this.s.procs.sort) + 1) % 3] as SortMode;
    this.store.set((s) => ({ procs: { ...s.procs, sort: next } }));
    this.syncProcSelection();
    this.say(`Sorted by ${next}`);
  }

  askKill(force: boolean): void {
    const p = this.sortedProcs()[this.s.procs.index];
    if (!p) return;
    this.store.set({
      confirm: { action: force ? 'kill' : 'term', target: String(p.pid), question: `${force ? 'Force kill' : 'Stop'} ${p.name} (pid ${p.pid})?` },
    });
  }

  // ---- schedule
  async refreshSched(): Promise<void> {
    const res = await this.deps.engine.call('sched', {});
    for (const n of res.notices) this.note(n);
    this.store.set((s) => ({
      sched: { ...s.sched, cron: res.cron, at: res.at, log: res.log,
        index: Math.max(0, Math.min(s.sched.index, res.cron.length + res.at.length - 1)) },
    }));
  }

  schedRows(): Array<{ kind: 'cron' | 'at'; id: number; when: string; text: string }> {
    const { cron, at } = this.s.sched;
    return [
      ...cron.map((t) => ({ kind: 'cron' as const, id: t.id, when: t.next, text: `${t.expr}  ${t.cmd}` })),
      ...at.map((t) => ({ kind: 'at' as const, id: t.id, when: t.when, text: t.cmd })),
    ];
  }

  moveSched(by: number): void {
    const n = this.schedRows().length;
    this.store.set((s) => ({ sched: { ...s.sched, index: Math.max(0, Math.min(n - 1, s.sched.index + by)) } }));
  }

  askRemove(): void {
    const row = this.schedRows()[this.s.sched.index];
    if (!row) return;
    this.store.set({ confirm: { action: 'remove', target: `${row.kind} ${row.id}`, question: `Remove ${row.kind} #${row.id} (${row.text.slice(0, 30)})?` } });
  }

  prefillCron(): void {
    this.setInput("cron add '*/5 * * * *' ");
    this.focus('cmd');
    this.say('Edit the schedule and the command, then press Enter. at +10m CMD runs once.', 'ok');
  }

  async runSelectedCron(): Promise<void> {
    const row = this.schedRows()[this.s.sched.index];
    if (row?.kind === 'cron') await this.submit(`cron run ${row.id}`);
  }

  async answer(yes: boolean): Promise<void> {
    const c = this.s.confirm;
    this.store.set({ confirm: null });
    if (!c) return;
    if (!yes) {
      this.say('Cancelled');
      return;
    }
    if (c.action === 'remove') {
      const [kind, id] = c.target.split(' ');
      await this.submit(`${kind} rm ${id}`);
      return;
    }
    try {
      await this.deps.engine.call('signal', { pid: Number(c.target), signal: c.action });
      this.say(`Sent ${c.action === 'term' ? 'SIGTERM' : 'SIGKILL'} to ${c.target}`, 'ok');
      await this.refreshProcs();
    } catch (err) {
      this.say((err as Error).message, 'bad');
    }
  }

  // ---- find in the output, copy, rerun
  openFind(): void {
    this.store.set({ find: { open: true, query: '', index: 0, total: 0 }, scroll: 0 });
  }

  closeFind(): void {
    this.store.set((s) => ({ find: { ...s.find, open: false } }));
  }

  findType(text: string): void {
    this.store.set((s) => ({ find: { ...s.find, query: s.find.query + text, index: 0 } }));
  }

  findBackspace(): void {
    this.store.set((s) => ({ find: { ...s.find, query: s.find.query.slice(0, -1), index: 0 } }));
  }

  findStep(by: number): void {
    this.store.set((s) => ({ find: { ...s.find, index: Math.max(0, s.find.index + by) } }));
  }

  lastOutput(): string {
    for (let i = this.s.log.length - 1; i >= 0; i--) {
      const e = this.s.log[i] as State['log'][number];
      if (e.kind === 'out') return e.text.replace(/\x1b\[[0-9;]*m/g, '');
    }
    return '';
  }

  copyLast(): void {
    const text = this.lastOutput();
    if (!text.trim()) return this.say('There is no output to copy yet.', 'warn');
    if (!this.deps.copy) return this.say('This terminal cannot be reached for copying.', 'warn');
    this.deps.copy(text);
    this.say(`Copied ${text.trimEnd().split('\n').length} lines.`, 'ok');
  }

  async rerun(): Promise<void> {
    const last = this.s.history[this.s.history.length - 1];
    if (last) await this.submit(last);
  }

  // ---- header numbers
  async refreshSys(): Promise<void> {
    const r = await this.deps.engine.call('sysinfo', {});
    this.store.set((s) => ({
      sys: { cpu: r.cpu === null ? s.sys.cpu : [...s.sys.cpu, r.cpu].slice(-12), mem: r.memPercent, memHist: r.memPercent === null ? s.sys.memHist : [...s.sys.memHist, r.memPercent].slice(-30) },
    }));
  }

  // ---- mouse
  /** A press or a wheel turn. x and y count from 1. */
  // ---- the small programs: draw, code, mail, http and notes

  private appHost(): AppHost {
    return {
      engine: this.deps.engine,
      cwd: () => this.s.cwd,
      say: (text, tone = 'muted') => this.say(text, tone),
      changed: () => this.store.set((s) => ({ appTick: s.appTick + 1 })),
      copy: this.deps.copy,
    };
  }

  openApp(kind: AppKind, args: string[] = []): void {
    const host = this.appHost();
    const cols = this.deps.columns();
    const rows = this.deps.rows?.() ?? 24;
    if (kind === 'draw') {
      const size = args.map((a) => /^(\d{1,3})x(\d{1,3})$/i.exec(a)).find(Boolean);
      const file = args.find((a) => !/^\d+x\d+$/i.test(a)) ?? '';
      this.app = new DrawApp(host, file, size ? { w: Math.max(2, Number(size[1])), h: Math.max(2, Number(size[2])) } : undefined, cols - 2, rows - 4);
    } else if (kind === 'code') this.app = new CodeApp(host, args[0] ?? '');
    else if (kind === 'http') this.app = new HttpApp(host, args.join(' '));
    else if (kind === 'notes') this.app = new NotesApp(host);
    else if (kind === 'json') this.app = new JsonApp(host, args[0] ?? '');
    else if (kind === 'play') this.app = new PlayApp(host, args[0] ?? '');
    else if (kind === 'calc') this.app = new CalcApp(host);
    else if (kind === 'timer') this.app = new TimerApp(host, args.join(' '));
    else if (kind === 'welcome') this.app = new WelcomeApp(host);
    else if (kind === 'disk') this.app = new DiskApp(host, args[0] ?? '');
    else if (kind === 'git') this.app = new GitApp(host);
    else if (kind === 'sim') this.app = new NetSimApp(host);
    else if (kind === 'db') this.app = new DbApp(host, args[0] ? resolvePath(host.cwd(), args[0]) : '');
    else if (kind === 'tasks') this.app = new TasksApp(host);
    else if (kind === 'docker') this.app = new DockerApp(host);
    else if (kind === 'live') {
      if (args[0] === 'tail') this.app = new LiveApp(host, 'tail', args[1] ?? '');
      else { const o = parseInterval(args.slice(1)); this.app = new LiveApp(host, 'watch', o.rest.join(' '), o.secs); }
    }
    else this.app = new MailApp(host);
    this.store.set({ app: kind, popup: null, find: { open: false, query: '', index: 0, total: 0 }, help: false });
    this.say('', 'muted');
  }

  closeApp(): void {
    this.app?.dispose?.();
    this.app = null;
    this.store.set({ app: null });
    this.say('');
    void this.refreshFiles().catch(() => undefined);
  }

  async mouse(x: number, y: number, button: number, release = false): Promise<void> {
    if (this.app) {
      // the frame takes one cell on each side, and the header and its top edge take two rows
      if (!(y === 1 && !release)) { this.app.mouse(x - 2, y - 3, button, release); this.store.set((s) => ({ appTick: s.appTick + 1 })); return; }
    }
    if (release) return;
    if (this.s.palette.open) return;
    const cols = this.deps.columns();
    const rows = this.deps.rows?.() ?? 24;
    if (this.s.help && (button === 64 || button === 65)) return this.scrollHelp(button === 64 ? -3 : 3);
    const hit = panelAt(cols, rows, this.s.zoom, x, y);
    if (!hit) return;
    const wheel = button === 64 ? -1 : button === 65 ? 1 : 0;
    if (wheel) {
      const n = wheel * 3;
      if (hit.name === 'cmd') this.scrollBy(-n);
      else if (hit.name === 'files') this.moveFile(n);
      else if (hit.name === 'procs') this.moveProc(n);
      else if (hit.name === 'cron') this.moveSched(n);
      else await this.moveGit(wheel);
      return;
    }
    if (button !== 0) return;
    const was = this.s.focus;
    if (hit.name !== was) this.focus(hit.name);
    if (hit.row < 0) return;
    const height = (computeLayout(cols, rows, this.s.zoom).panels[hit.name]?.height ?? 3) - 2;
    const windowTop = (index: number, count: number, room: number): number => Math.max(0, Math.min(index - Math.floor(room / 2), count - room));
    if (hit.name === 'files') {
      const at = windowTop(this.s.files.index, this.s.files.entries.length, height) + hit.row;
      if (at >= this.s.files.entries.length) return;
      const again = at === this.s.files.index && was === 'files';
      this.store.set((s) => ({ files: { ...s.files, index: at } }));
      if (again) await this.openSelected();
    } else if (hit.name === 'procs') {
      const list = this.sortedProcs();
      const above = procTopRows(height, this.s.procs.typing || Boolean(this.s.procs.filter));
      const room = Math.max(1, height - above - Math.min(2, this.s.procs.jobs.length));
      const at = windowTop(this.s.procs.index, list.length, room) + hit.row - above;
      if (at >= 0 && at < list.length) this.store.set((s) => ({ procs: { ...s.procs, index: at, pid: list[at]?.pid ?? null } }));
    } else if (hit.name === 'cron') {
      const at = hit.row;
      if (at < this.schedRows().length) this.store.set((s) => ({ sched: { ...s.sched, index: at } }));
    }
  }

  // ---- mouse and themes
  toggleMouse(): void {
    const on = !this.s.mouse;
    this.store.set({ mouse: on });
    this.deps.setMouse?.(on);
    this.say(on ? 'Mouse on. Hold Shift to select text.' : 'Mouse off. You can select text normally.', 'ok');
  }

  private themeBefore = '';

  async openThemes(): Promise<void> {
    const names = ['default', 'ocean', 'forest', 'sunset', 'light', 'mono'];
    this.themeBefore = this.s.theme;
    const items: PaletteItem[] = names.map((n) => ({ kind: 'action', label: n, value: n, hint: n === this.s.theme ? 'current' : 'theme' }));
    this.allItems = items;
    this.store.set({ palette: { open: true, mode: 'theme', query: '', items, index: Math.max(0, names.indexOf(this.s.theme)) }, help: false });
  }

  // ---- aliases, variables, functions
  async refreshEnv(): Promise<void> {
    const r = await this.deps.engine.call('env_list', {});
    this.store.set((s) => ({ env: { ...s.env, aliases: r.aliases, vars: r.vars, funcs: r.functions } }));
  }

  envRows(): Array<{ name: string; value: string; note: string }> {
    const e = this.s.env;
    if (e.section === 'aliases') return e.aliases.map((a) => ({ name: a.name, value: a.value, note: '' }));
    if (e.section === 'vars') return e.vars.map((v) => ({ name: v.name, value: v.value, note: v.exported ? 'exported' : 'shell' }));
    return e.funcs.map((f) => ({ name: f, value: '', note: 'function' }));
  }

  switchEnv(by: number): void {
    const order: State['env']['section'][] = ['aliases', 'vars', 'funcs'];
    const next = order[(order.indexOf(this.s.env.section) + by + 3) % 3] as State['env']['section'];
    this.store.set((s) => ({ env: { ...s.env, section: next, index: 0 } }));
  }

  moveEnv(by: number): void {
    const n = this.envRows().length;
    this.store.set((s) => ({ env: { ...s.env, index: Math.max(0, Math.min(n - 1, s.env.index + by)) } }));
  }

  async envDelete(): Promise<void> {
    const row = this.envRows()[this.s.env.index];
    if (!row) return;
    const cmd = this.s.env.section === 'aliases' ? `unalias ${quote(row.name)}` : this.s.env.section === 'vars' ? `unset ${row.name}` : `unset -f ${row.name}`;
    await this.submit(cmd);
    await this.refreshEnv();
  }

  envEdit(add: boolean): void {
    const row = add ? undefined : this.envRows()[this.s.env.index];
    const sec = this.s.env.section;
    if (sec === 'funcs') return this.say('Define a function on the command line: name() { ... }', 'warn');
    const text = sec === 'aliases'
      ? (row ? `alias ${row.name}='${row.value.replace(/'/g, "'\\''")}'` : 'alias ')
      : (row ? `export ${row.name}=${quote(row.value)}` : 'export ');
    this.prefill(text, 'Change it, then press Enter.');
  }

  // ---- git
  async refreshGit(): Promise<void> {
    const res = await this.deps.engine.call('git_status', {});
    if (!res.repo) {
      this.store.set((s) => ({ git: { ...s.git, repo: false, error: res.error ?? 'not a git folder', files: [], diff: [], diffFor: '' } }));
      return;
    }
    this.store.set((s) => {
      const files = res.files ?? [];
      const keep = files.findIndex((f) => f.path === s.git.files[s.git.index]?.path);
      return {
        git: { ...s.git, repo: true, error: '', branch: res.branch ?? '', ahead: res.ahead ?? 0, behind: res.behind ?? 0,
               files, index: keep >= 0 ? keep : Math.min(s.git.index, Math.max(0, files.length - 1)) },
      };
    });
    await this.loadDiff();
  }

  async loadDiff(): Promise<void> {
    const f = this.s.git.files[this.s.git.index];
    if (!f) {
      this.store.set((s) => ({ git: { ...s.git, diff: [], diffFor: '' } }));
      return;
    }
    const untracked = f.x === '?';
    const staged = !untracked && f.x !== ' ' && f.y === ' ';
    const key = `${f.path}|${f.x}${f.y}`;
    const res = await this.deps.engine.call('git_diff', { path: f.path, staged, untracked });
    this.store.set((s) => ({ git: { ...s.git, diff: res.lines, truncated: res.truncated, diffFor: key, diffScroll: 0 } }));
  }

  async moveGit(by: number): Promise<void> {
    const n = this.s.git.files.length;
    if (!n) return;
    this.store.set((s) => ({ git: { ...s.git, index: Math.max(0, Math.min(n - 1, s.git.index + by)) } }));
    await this.loadDiff();
  }

  scrollDiff(by: number): void {
    this.store.set((s) => ({ git: { ...s.git, diffScroll: Math.max(0, s.git.diffScroll + by) } }));
  }

  async toggleStage(): Promise<void> {
    const f = this.s.git.files[this.s.git.index];
    if (!f) return;
    const hasStaged = f.x !== ' ' && f.x !== '?';
    const res = await this.deps.engine.call('git_stage', { path: f.path, on: !(hasStaged && f.y === ' ') });
    if (!res.ok) this.say(res.error || 'git failed', 'bad');
    await this.refreshGit();
  }

  async stageAll(on: boolean): Promise<void> {
    const res = await this.deps.engine.call('git_stage', { path: '*', on });
    if (!res.ok) this.say(res.error || 'git failed', 'bad');
    await this.refreshGit();
  }

  /** Commit and push need a message or a network, so the screen types the command and lets you finish it. */
  prefill(text: string, note: string): void {
    this.setInput(text);
    this.focus('cmd');
    this.say(note, 'ok');
  }

  // ---- the palette
  private allItems: PaletteItem[] = [];
  private commandNames: string[] = [];

  async openPalette(mode: 'all' | 'history'): Promise<void> {
    if (this.commandNames.length === 0 && mode === 'all') {
      try { this.commandNames = (await this.deps.engine.call('commands', {})).names; } catch { /* the palette still works */ }
    }
    const seen = new Set<string>();
    const history: PaletteItem[] = [];
    for (let i = this.s.history.length - 1; i >= 0; i--) {
      const h = this.s.history[i] as string;
      if (!seen.has(h)) { seen.add(h); history.push({ kind: 'history', label: h, value: h, hint: 'history' }); }
    }
    let items = history;
    if (mode === 'all') {
      const actions: PaletteItem[] = [
        ['Go to files', 'files'], ['Go to processes', 'procs'], ['Go to schedule', 'cron'], ['Go to git', 'git'], ['Aliases and variables', 'env'],
        ['Show the keys', 'help'], ['Clear the output', 'clear'], ['Search the output', 'find'], ['Copy the last output', 'copy'],
        ['Pick a theme', 'themes'], ['Run the last command again', 'rerun'], ['Mouse on or off', 'mouse'], ['New tab', 'tab-new'], ['Next tab', 'tab-next'], ['Previous tab', 'tab-prev'], ['Make the tab wider', 'tab-wider'], ['Make the tab narrower', 'tab-narrower'], ['Fit the tab to its name', 'tab-fit'], ['Close this tab', 'quit'], ['Quit myshell', 'quit-all'],
      ].map(([label, value]) => ({ kind: 'action' as const, label: label as string, value: value as string, hint: 'action' }));
      const files = this.s.files.entries.filter((e) => e.kind !== 'up').map((e): PaletteItem => ({ kind: 'file', label: e.name, value: e.name, hint: 'file' }));
      const commands = this.commandNames.map((n): PaletteItem => ({ kind: 'command', label: n, value: n, hint: 'command' }));
      items = [...actions, ...history, ...files, ...commands];
    }
    this.allItems = items;
    this.store.set({ palette: { open: true, mode, query: '', items: items.slice(0, 200), index: 0 }, help: false });
  }

  closePalette(restore = true): void {
    if (restore && this.s.palette.mode === 'theme' && this.s.palette.open) this.store.set({ theme: this.themeBefore });
    this.store.set((s) => ({ palette: { ...s.palette, open: false } }));
  }

  paletteType(text: string): void {
    this.setPaletteQuery(this.s.palette.query + text);
  }

  paletteBackspace(): void {
    this.setPaletteQuery(this.s.palette.query.slice(0, -1));
  }

  private setPaletteQuery(query: string): void {
    const items = rank(this.allItems, query, (i) => i.label);
    this.store.set((s) => ({ palette: { ...s.palette, query, items, index: 0 } }));
  }

  paletteMove(by: number): void {
    const n = this.s.palette.items.length;
    if (!n) return;
    this.store.set((s) => ({ palette: { ...s.palette, index: (s.palette.index + by + n) % n } }));
    if (this.s.palette.mode === 'theme') this.store.set({ theme: this.s.palette.items[this.s.palette.index]?.value ?? this.s.theme });
  }

  async paletteChoose(): Promise<void> {
    const item = this.s.palette.items[this.s.palette.index];
    const themes = this.s.palette.mode === 'theme';
    this.closePalette(false);
    if (!item) return;
    if (themes) {
      this.store.set({ theme: this.themeBefore });
      await this.submit(`theme ${item.value}`);
      return;
    }
    if (item.kind === 'history') {
      this.setInput(item.value);
      this.focus('cmd');
    } else if (item.kind === 'command') {
      this.setInput(item.value + ' ');
      this.focus('cmd');
    } else if (item.kind === 'file') {
      this.insert(quote(item.value) + ' ');
      this.focus('cmd');
    } else {
      await this.runAction(item.value);
    }
  }

  async runAction(id: string): Promise<void> {
    if (id === 'files' || id === 'procs' || id === 'cron' || id === 'git' || id === 'env') this.focus(id);
    else if (id === 'help') this.toggleHelp();
    else if (id === 'clear') this.clearLog();
    else if (id === 'find') this.openFind();
    else if (id === 'copy') this.copyLast();
    else if (id === 'themes') await this.openThemes();
    else if (id === 'rerun') await this.rerun();
    else if (id === 'mouse') this.toggleMouse();
    else if (id === 'tab-new') this.deps.newTab?.();
    else if (id === 'tab-next') this.deps.stepTab?.(1);
    else if (id === 'tab-prev') this.deps.stepTab?.(-1);
    else if (id === 'tab-wider') this.deps.tabWidth?.(4);
    else if (id === 'tab-narrower') this.deps.tabWidth?.(-4);
    else if (id === 'tab-fit') this.deps.tabWidth?.('fit');
    else if (id === 'quit-all') this.quitAll();
    else if (id === 'quit') this.quit();
    else await this.submit(id);
  }

  quit(): void {
    this.deps.quit(this.s.status);
  }

  quitAll(): void {
    (this.deps.quitAll ?? (() => this.deps.quit(this.s.status)))();
  }
}

export function commonPrefix(items: string[]): string {
  if (items.length === 0) return '';
  let prefix = items[0] as string;
  for (const it of items) while (!it.startsWith(prefix)) prefix = prefix.slice(0, -1);
  return prefix;
}

const APP_WORDS: Record<string, AppKind> = { draw: 'draw', code: 'code', mail: 'mail', http: 'http', notes: 'notes', json: 'json', play: 'play', calc: 'calc', timer: 'timer', welcome: 'welcome', disk: 'disk', live: 'live', git: 'git', gitui: 'git', sim: 'sim', netsim: 'sim', db: 'db', tasks: 'tasks', docker: 'docker', dockerui: 'docker' };

/** `draw art.png 40x20`, `code main.py`, `mail`, `http`, `notes`, `json`, `play`, `calc`, `timer` and `disk` open a program. A pipe or a list means a normal command. */
export function parseAppLine(line: string): { kind: AppKind; args: string[] } | null {
  const live = /^(watch|tail)\s+(.*)$/.exec(line.trim());
  if (live) {
    if (/[|;&<>$`]/.test(live[2] as string) && live[1] === 'tail') return null;
    const words = [...(live[2] as string).matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((x) => x[1] ?? x[2] ?? x[3] ?? '');
    if (live[1] === 'tail') {
      const follows = words.some((w) => w === '-f' || w === '-F' || w === '--follow');
      const files = words.filter((w) => !w.startsWith('-') && !/^\d+$/.test(w));
      return follows && files.length === 1 ? { kind: 'live', args: ['tail', files[0] as string] } : null;
    }
    return parseInterval(words).rest.length ? { kind: 'live', args: ['watch', ...words] } : null;
  }
  const m = /^(draw|code|mail|http|notes|json|play|calc|timer|welcome|disk|git|gitui|sim|netsim|db|tasks|docker|dockerui)(?:\s+(.*))?$/.exec(line.trim());
  if (!m || /[|;&<>$`]/.test(m[2] ?? '')) return null;
  const args = [...(m[2] ?? '').matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((x) => x[1] ?? x[2] ?? x[3] ?? '');
  if ((m[1] === 'mail' || m[1] === 'notes' || m[1] === 'http' || m[1] === 'calc' || m[1] === 'welcome' || m[1] === 'git' || m[1] === 'gitui' || m[1] === 'sim' || m[1] === 'netsim' || m[1] === 'tasks' || m[1] === 'docker' || m[1] === 'dockerui') && args.length) return null;
  if (m[1] === 'db' && args.length !== 1) return null; // db FILE opens the browser. db with a query prints a table // mail send and friends run as commands
  return { kind: APP_WORDS[m[1] as string] as AppKind, args };
}
