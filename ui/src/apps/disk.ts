import { promises as fsp } from 'node:fs';
import { dirname, join } from 'node:path';
import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import { truncate, type Row, type Seg } from '../text.js';
import { errorText, resolvePath, type App, type AppHost } from './base.js';

export interface DiskEntry {
  name: string;
  size: number;
  dir: boolean;
  /** True while the size of a folder is still being counted. */
  pending: boolean;
}

export function human(n: number): string {
  let v = n;
  for (const unit of ['B', 'K', 'M', 'G', 'T']) {
    if (v < 1024 || unit === 'T') return unit === 'B' ? `${Math.round(v)}B` : `${v.toFixed(1)}${unit}`;
    v /= 1024;
  }
  return `${n}B`;
}

const used = (st: { size: number; blocks?: number }): number => (process.platform === 'win32' || st.blocks === undefined ? st.size : st.blocks * 512);

interface Cancel { stop: boolean }

/** Size of everything under a folder. Links are not followed and files linked twice count once. */
export async function treeSize(path: string, seen: Set<string>, cancel: Cancel = { stop: false }): Promise<number> {
  let total = 0;
  const stack = [path];
  while (stack.length && !cancel.stop) {
    const d = stack.pop() as string;
    let names: string[];
    try { names = await fsp.readdir(d); } catch { continue; }
    for (const n of names) {
      if (cancel.stop) break;
      const p = join(d, n);
      try {
        const st = await fsp.lstat(p);
        if (st.isDirectory()) { stack.push(p); total += used(st); continue; }
        if (st.nlink > 1 && st.ino) { const k = `${st.dev}:${st.ino}`; if (seen.has(k)) continue; seen.add(k); }
        total += used(st);
      } catch { /* a file that vanished or cannot be read counts as zero */ }
    }
  }
  return total;
}

/** Lists a folder at once with file sizes, then counts each subfolder and reports it through onUpdate. */
export async function scanFolder(path: string, onUpdate: (entries: DiskEntry[]) => void, cancel: Cancel = { stop: false }): Promise<DiskEntry[]> {
  const names = await fsp.readdir(path);
  const seen = new Set<string>();
  const entries: DiskEntry[] = [];
  const dirs: DiskEntry[] = [];
  for (const name of names) {
    try {
      const st = await fsp.lstat(join(path, name));
      if (st.isDirectory()) { const e = { name, size: used(st), dir: true, pending: true }; entries.push(e); dirs.push(e); continue; }
      if (st.nlink > 1 && st.ino) { const k = `${st.dev}:${st.ino}`; if (seen.has(k)) continue; seen.add(k); }
      entries.push({ name, size: used(st), dir: false, pending: false });
    } catch { /* skip what cannot be read */ }
  }
  onUpdate(entries);
  for (const e of dirs) {
    if (cancel.stop) break;
    e.size += await treeSize(join(path, e.name), seen, cancel);
    e.pending = false;
    onUpdate(entries);
  }
  return entries;
}

export class DiskApp implements App {
  kind = 'disk' as const;
  dir = '';
  entries: DiskEntry[] = [];
  sort: 'size' | 'name' = 'size';
  sel = 0;
  top = 0;
  scanning = false;
  error = '';
  confirm: DiskEntry | null = null;
  private height = 10;
  private cancel: Cancel = { stop: false };
  private lastClick = -1;

  constructor(private host: AppHost, start = '') {
    void this.open(start ? resolvePath(host.cwd(), start) : host.cwd());
  }

  title(): string { return 'Disk usage'; }
  hint(): string { return this.scanning ? 'counting...' : `${human(this.total)} in ${this.entries.length} items`; }
  keys(): Array<[string, string]> {
    if (this.confirm) return [['y', 'delete'], ['n', 'keep']];
    return [['↑↓', 'move'], ['Enter →', 'open'], ['← Bksp', 'up'], ['s', 'sort'], ['d', 'delete'], ['r', 'recount'], ['y', 'copy path'], ['Esc', 'leave']];
  }

  get total(): number { return this.entries.reduce((a, e) => a + e.size, 0); }

  get shown(): DiskEntry[] {
    const list = [...this.entries];
    list.sort(this.sort === 'size' ? (a, b) => b.size - a.size || a.name.localeCompare(b.name) : (a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
    return list;
  }

  async open(path: string, keep = ''): Promise<void> {
    this.cancel.stop = true;
    const cancel: Cancel = { stop: false };
    this.cancel = cancel;
    // Keep the cursor on the same name only when the folder stays the same or the caller names one.
    // A new folder starts at the top, because sizes arrive in a changing order while it is counted.
    const follow = keep || (path === this.dir ? this.shown[this.sel]?.name ?? '' : '');
    this.error = ''; this.scanning = true; this.confirm = null;
    if (path !== this.dir) { this.entries = []; this.sel = 0; this.top = 0; }
    this.dir = path;
    try {
      await scanFolder(path, (list) => {
        if (cancel.stop) return;
        this.entries = list.map((e) => ({ ...e }));
        const at = follow ? this.shown.findIndex((e) => e.name === follow) : -1;
        if (at >= 0) this.sel = at;
        this.host.changed();
      }, cancel);
    } catch (e) {
      if (!cancel.stop) {
        const m = errorText(e);
        this.error = /EACCES|EPERM/.test(m) ? 'No permission to read this folder.' : /ENOENT/.test(m) ? 'This folder is gone.' : /ENOTDIR/.test(m) ? 'This is a file, not a folder.' : m;
        this.entries = [];
      }
    }
    if (!cancel.stop) { this.scanning = false; this.host.changed(); }
  }

  private current(): DiskEntry | undefined { return this.shown[this.sel]; }

  private enter(): void {
    const e = this.current();
    if (e?.dir) void this.open(join(this.dir, e.name));
  }

  private up(): void {
    const parent = dirname(this.dir);
    if (parent === this.dir) return;
    const from = this.dir.slice(parent.length).replace(/^[\\/]+/, '');
    void this.open(parent, from);
  }

  private async remove(e: DiskEntry): Promise<void> {
    this.scanning = true; // the list is out of date until the folder is read again
    try {
      await fsp.rm(join(this.dir, e.name), { recursive: true });
      this.host.say(`Deleted ${e.name} (${human(e.size)})`, 'ok');
    } catch (err) {
      this.host.say(`Could not delete ${e.name}: ${errorText(err).replace(/^.*?, /, '')}`, 'bad');
    }
    await this.open(this.dir);
  }

  key(ev: KeyEvent): boolean {
    const { input } = ev;
    if (this.confirm) {
      const e = this.confirm;
      this.confirm = null;
      if (input === 'y' || input === 'Y') void this.remove(e);
      return false;
    }
    if (ev.escape) { this.cancel.stop = true; return true; }
    const n = this.shown.length;
    if (ev.upArrow || input === 'k') this.sel = Math.max(0, this.sel - 1);
    else if (ev.downArrow || input === 'j') this.sel = Math.min(n - 1, this.sel + 1);
    else if (ev.pageUp) this.sel = Math.max(0, this.sel - this.height);
    else if (ev.pageDown) this.sel = Math.min(n - 1, this.sel + this.height);
    else if (ev.home) this.sel = 0;
    else if (ev.end) this.sel = Math.max(0, n - 1);
    else if (ev.rightArrow || ev.return || input === 'l') this.enter();
    else if (ev.leftArrow || ev.backspace || ev.delete || input === 'h') this.up();
    else if (input === 's') { const name = this.current()?.name; this.sort = this.sort === 'size' ? 'name' : 'size'; const at = this.shown.findIndex((e) => e.name === name); this.sel = Math.max(0, at); }
    else if (input === 'r') void this.open(this.dir, this.current()?.name);
    else if (input === 'd') { const e = this.current(); if (e && !e.pending) this.confirm = e; else if (e) this.host.say('Wait until the count ends', 'muted'); }
    else if (input === 'y' && this.host.copy) { const e = this.current(); const p = e ? join(this.dir, e.name) : this.dir; this.host.copy(p); this.host.say(`Copied ${p}`, 'ok'); }
    return false;
  }

  mouse(_x: number, y: number, button: number, release: boolean): void {
    const n = this.shown.length;
    if (button === 64 || button === 65) { this.sel = Math.max(0, Math.min(n - 1, this.sel + (button === 64 ? -3 : 3))); return; }
    if (release || button !== 0 || y < 1) return;
    const at = this.top + y - 1;
    if (at < 0 || at >= n) return;
    if (at === this.sel && this.lastClick === at) this.enter();
    this.sel = at; this.lastClick = at;
  }

  rows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const room = Math.max(1, height - 2);
    this.height = room;
    const list = this.shown;
    const total = this.total || 1;
    const max = Math.max(1, ...list.map((e) => e.size));
    this.sel = Math.max(0, Math.min(this.sel, list.length - 1));
    if (this.sel < this.top) this.top = this.sel;
    if (this.sel >= this.top + room) this.top = this.sel - room + 1;
    const head: Row = [{ t: ' ' + truncate(this.dir, Math.max(8, width - 14)), c: p.accent, bg, b: true }, { t: `  by ${this.sort}`, c: p.muted, bg }];
    const body: Row[] = [];
    const barW = Math.max(6, Math.min(24, Math.floor(width / 4)));
    for (let i = 0; i < room; i++) {
      const e = list[this.top + i];
      if (!e) break;
      const rb = this.top + i === this.sel ? p.selectBg : bg;
      const fill = e.pending ? 0 : Math.round((e.size / max) * barW);
      const size = e.pending ? '...' : human(e.size);
      const pct = e.pending ? '' : `${Math.round((100 * e.size) / total)}%`;
      const segs: Seg[] = [
        { t: ' ' + size.padStart(7) + ' ', c: e.pending ? p.muted : p.warn, bg: rb },
        { t: '█'.repeat(fill), c: e.dir ? p.info : p.accent, bg: rb },
        { t: '░'.repeat(barW - fill), c: p.border, bg: rb },
        { t: ' ' + pct.padStart(4) + '  ', c: p.muted, bg: rb },
        { t: truncate(e.name + (e.dir ? '/' : ''), Math.max(6, width - barW - 20)), c: e.dir ? p.info : p.text, bg: rb, b: e.dir },
      ];
      body.push(segs);
    }
    if (!list.length) body.push([{ t: this.error ? ' ' + this.error : this.scanning ? ' Counting...' : ' This folder is empty.', c: this.error ? p.error : p.muted, bg }]);
    while (body.length < room) body.push([]);
    let status: Row;
    if (this.confirm) status = [{ t: ` Delete ${this.confirm.name}${this.confirm.dir ? '/ and everything in it' : ''} (${human(this.confirm.size)})? y or n`, c: p.warn, bg, b: true }];
    else if (this.error && list.length) status = [{ t: ' ' + this.error, c: p.error, bg, b: true }];
    else status = [{ t: ` ${list.length} items, ${human(this.total)}`, c: p.muted, bg }];
    return [head, ...body.slice(0, room), status];
  }
}
