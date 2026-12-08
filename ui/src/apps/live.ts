import { closeSync, openSync, readSync, statSync } from 'node:fs';
import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import { truncate, wrapText, type Row, type Seg } from '../text.js';
import { errorText, resolvePath, type App, type AppHost } from './base.js';

const MAX_LINES = 5000;
const START_BYTES = 64 * 1024;

export type LiveMode = 'watch' | 'tail';

const clean = (t: string): string => t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r\n?/g, '\n');

/** Which lines differ from the same line of the last run. */
export function changedLines(old: string[], now: string[]): boolean[] {
  return now.map((l, i) => i >= old.length || old[i] !== l);
}

export type Level = 'error' | 'warn' | 'info' | 'debug' | null;
export function levelOf(line: string): Level {
  if (/\b(ERROR|FATAL|CRITICAL|PANIC|Traceback|Exception)\b/i.test(line)) return 'error';
  if (/\bWARN(ING)?\b/i.test(line)) return 'warn';
  if (/\bINFO\b/i.test(line)) return 'info';
  if (/\b(DEBUG|TRACE)\b/i.test(line)) return 'debug';
  return null;
}

export function parseInterval(args: string[]): { secs: number; rest: string[] } {
  let secs = 2;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    if (rest.length === 0 && (a === '-n' || a === '--interval') && args[i + 1] !== undefined) { const v = Number(args[++i]); if (v > 0) secs = Math.max(0.2, v); }
    else if (rest.length === 0 && /^-n\d/.test(a)) { const v = Number(a.slice(2)); if (v > 0) secs = Math.max(0.2, v); }
    else if (rest.length === 0 && (a === '-d' || a === '-t' || a === '--differences' || a === '--no-title')) continue;
    else rest.push(a);
  }
  return { secs, rest };
}

export class LiveApp implements App {
  kind = 'live' as const;
  mode: LiveMode;
  lines: string[] = [];
  changed: boolean[] = [];
  paused = false;
  wrap = false;
  diff = true;
  filter = '';
  editing = false;
  offset = 0; // lines scrolled up from the bottom. 0 follows the end
  secs: number;
  runs = 0;
  exit: number | null = null;
  lastRun = '';
  error = '';
  private path = '';
  private command = '';
  private pos = 0;
  private ino = -1;
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private room = 10;

  constructor(private host: AppHost, mode: LiveMode, target: string, secs = 2) {
    this.mode = mode;
    this.secs = secs;
    if (mode === 'tail') {
      this.path = resolvePath(host.cwd(), target);
      this.initTail();
    } else {
      this.command = target;
    }
    this.start();
  }

  title(): string { return this.mode === 'watch' ? 'Watch' : 'Follow'; }
  hint(): string { return this.paused ? 'paused' : this.mode === 'watch' ? `every ${this.secs}s` : 'live'; }
  keys(): Array<[string, string]> {
    if (this.editing) return [['Enter', 'keep filter'], ['Esc', 'clear it']];
    const k: Array<[string, string]> = [['Space', this.paused ? 'resume' : 'pause'], ['↑↓', 'scroll'], ['End', 'latest'], ['/', 'filter'], ['w', 'wrap']];
    if (this.mode === 'watch') k.push(['+ -', 'speed'], ['r', 'run now'], ['d', 'changes']);
    else k.push(['c', 'clear']);
    k.push(['Esc', 'leave']);
    return k;
  }

  private start(): void {
    this.stop();
    const every = this.mode === 'watch' ? this.secs * 1000 : 300;
    this.timer = setInterval(() => { void this.tick(); }, every);
    this.timer.unref?.();
    void this.tick();
  }

  private stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }
  dispose(): void { this.stop(); }

  // ---- tail
  private initTail(): void {
    try {
      const st = statSync(this.path);
      if (!st.isFile()) { this.error = 'This is not a file.'; return; }
      const from = Math.max(0, st.size - START_BYTES);
      this.read(from, st.size);
      if (from > 0) this.lines.shift(); // the first line is probably cut
      this.pos = st.size; this.ino = st.ino;
    } catch (e) {
      this.error = /ENOENT/.test(errorText(e)) ? 'No such file yet. Waiting for it...' : errorText(e);
    }
  }

  private carry = '';
  private read(from: number, to: number): void {
    const fd = openSync(this.path, 'r');
    try {
      const buf = Buffer.alloc(to - from);
      const n = readSync(fd, buf, 0, buf.length, from);
      this.addText(buf.subarray(0, n).toString('utf8'));
    } finally { closeSync(fd); }
  }

  private addText(text: string): void {
    const parts = (this.carry + clean(text)).split('\n');
    this.carry = parts.pop() ?? '';
    this.lines.push(...parts);
    if (this.lines.length > MAX_LINES) this.lines = this.lines.slice(-MAX_LINES);
  }

  /** One round of work. Public so tests can drive it. */
  async tick(): Promise<void> {
    if (this.paused) return;
    if (this.mode === 'tail') {
      try {
        const st = statSync(this.path);
        if (this.error && st.isFile()) { this.error = ''; this.pos = 0; this.ino = st.ino; }
        if ((this.ino !== -1 && st.ino !== this.ino) || st.size < this.pos) { this.pos = 0; this.carry = ''; if (st.ino !== this.ino) this.lines.push('--- file replaced ---'); else this.lines.push('--- file truncated ---'); this.ino = st.ino; }
        if (this.ino === -1) this.ino = st.ino;
        if (st.size > this.pos) { this.read(this.pos, st.size); this.pos = st.size; this.host.changed(); }
      } catch { /* the file is not there at the moment */ }
      return;
    }
    if (this.busy) return;
    this.busy = true;
    const out: string[] = [];
    let tail = '';
    try {
      const r = await this.host.engine.run(this.command, (t) => { const p = (tail + clean(t)).split('\n'); tail = p.pop() ?? ''; out.push(...p); }, 200);
      if (tail) out.push(tail);
      this.exit = r.status;
      this.error = '';
    } catch (e) {
      this.error = errorText(e);
    }
    this.busy = false;
    this.changed = changedLines(this.lines, out);
    if (this.runs === 0) this.changed = out.map(() => false);
    this.lines = out;
    this.runs += 1;
    this.lastRun = new Date().toTimeString().slice(0, 8);
    this.host.changed();
  }

  get visible(): Array<{ text: string; mark: boolean }> {
    const f = this.filter.toLowerCase();
    const all = this.lines.map((text, i) => ({ text, mark: !!this.changed[i] }));
    return f ? all.filter((l) => l.text.toLowerCase().includes(f)) : all;
  }

  key(ev: KeyEvent): boolean {
    const { input } = ev;
    if (this.editing) {
      if (ev.escape) { this.filter = ''; this.editing = false; }
      else if (ev.return) this.editing = false;
      else if (ev.backspace || ev.delete) this.filter = this.filter.slice(0, -1);
      else if (input && !ev.ctrl && !ev.meta) this.filter += input;
      this.offset = 0;
      return false;
    }
    if (ev.escape) { if (this.filter) { this.filter = ''; return false; } return true; }
    if (ev.upArrow || input === 'k') this.offset += 1;
    else if (ev.downArrow || input === 'j') this.offset = Math.max(0, this.offset - 1);
    else if (ev.pageUp) this.offset += this.room;
    else if (ev.pageDown) this.offset = Math.max(0, this.offset - this.room);
    else if (ev.home || input === 'g') this.offset = 1e9;
    else if (ev.end || input === 'G') this.offset = 0;
    else if (input === ' ') { this.paused = !this.paused; if (!this.paused) void this.tick(); }
    else if (input === '/') this.editing = true;
    else if (input === 'w') this.wrap = !this.wrap;
    else if (input === 'c' && this.mode === 'tail') { this.lines = []; this.offset = 0; }
    else if (this.mode === 'watch' && (input === '+' || input === '=')) { this.secs = Math.max(0.2, Math.round((this.secs / 2) * 10) / 10); this.start(); }
    else if (this.mode === 'watch' && (input === '-' || input === '_')) { this.secs = Math.min(3600, Math.round(this.secs * 2 * 10) / 10); this.start(); }
    else if (this.mode === 'watch' && input === 'r') { const was = this.paused; this.paused = false; void this.tick().then(() => { this.paused = was; }); }
    else if (this.mode === 'watch' && input === 'd') this.diff = !this.diff;
    return false;
  }

  mouse(_x: number, _y: number, button: number): void {
    if (button === 64) this.offset += 3;
    else if (button === 65) this.offset = Math.max(0, this.offset - 3);
  }

  rows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const room = Math.max(1, height - 2);
    this.room = room;
    const src = this.visible;
    const shown: Array<{ text: string; mark: boolean; first: boolean }> = [];
    for (const l of src) {
      if (this.wrap) wrapText(l.text, Math.max(10, width - 2)).forEach((t, i) => shown.push({ text: t, mark: l.mark, first: i === 0 }));
      else shown.push({ text: truncate(l.text.replace(/\t/g, '  '), Math.max(10, width - 2)), mark: l.mark, first: true });
    }
    const maxOff = Math.max(0, shown.length - room);
    this.offset = Math.max(0, Math.min(this.offset, maxOff));
    const end = shown.length - this.offset;
    const slice = shown.slice(Math.max(0, end - room), end);
    const head: Row = this.mode === 'watch'
      ? [{ t: ' ' + truncate(this.command, Math.max(8, width - 24)), c: p.accent, bg, b: true }, { t: `  every ${this.secs}s`, c: p.muted, bg }]
      : [{ t: ' ' + truncate(this.path, Math.max(8, width - 12)), c: p.accent, bg, b: true }];
    const body: Row[] = slice.map((l) => {
      const lvl = this.mode === 'tail' ? levelOf(l.text) : null;
      const c = lvl === 'error' ? p.error : lvl === 'warn' ? p.warn : lvl === 'info' ? p.info : lvl === 'debug' ? p.muted : p.text;
      const hot = this.mode === 'watch' && this.diff && l.mark;
      return [{ t: ' ' + l.text, c: hot ? p.onAccent : c, bg: hot ? p.warn : bg } as Seg];
    });
    if (!body.length) body.push([{ t: this.error ? ' ' + this.error : this.filter ? ' No line has that text.' : this.mode === 'watch' ? ' Running...' : ' Waiting for new lines...', c: this.error ? p.error : p.muted, bg }]);
    while (body.length < room) body.unshift([]);
    let status: Row;
    if (this.editing) status = [{ t: ' Filter: ' + this.filter + '▏', c: p.accent, bg, b: true }];
    else {
      const bits: string[] = [];
      if (this.mode === 'watch') { bits.push(this.runs ? `run ${this.runs} at ${this.lastRun}` : 'starting'); if (this.exit) bits.push(`exit ${this.exit}`); }
      else bits.push(`${this.lines.length} lines`);
      if (this.filter) bits.push(`filter "${this.filter}"`);
      if (this.offset) bits.push(`${this.offset} lines up, End goes to the latest`);
      if (this.paused) bits.push('paused');
      status = [{ t: ' ' + bits.join('  '), c: this.paused || this.offset ? p.warn : p.muted, bg }];
    }
    return [head, ...body.slice(-room), status];
  }
}
