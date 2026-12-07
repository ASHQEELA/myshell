import { readFileSync, statSync } from 'node:fs';
import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import { truncate, type Row, type Seg } from '../text.js';
import { errorText, resolvePath, type App, type AppHost } from './base.js';
import { TextBuf } from './textbuf.js';

export interface JNode {
  key: string | number | null;
  value: unknown;
  depth: number;
  path: string;
  parent: JNode | null;
  open: boolean;
  kids?: JNode[];
}

export const isContainer = (v: unknown): v is object => v !== null && typeof v === 'object';

export function childPath(parent: string, key: string | number): string {
  if (typeof key === 'number') return `${parent}[${key}]`;
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `${parent}.${key}` : `${parent}[${JSON.stringify(key)}]`;
}

export function makeKids(n: JNode): JNode[] {
  if (n.kids) return n.kids;
  const v = n.value;
  const entries: Array<[string | number, unknown]> = Array.isArray(v) ? v.map((x, i) => [i, x]) : isContainer(v) ? Object.entries(v) : [];
  n.kids = entries.map(([k, x]) => ({ key: k, value: x, depth: n.depth + 1, path: childPath(n.path, k), parent: n, open: false }));
  return n.kids;
}

export function flatten(root: JNode): JNode[] {
  const out: JNode[] = [];
  const walk = (n: JNode) => { out.push(n); if (n.open && isContainer(n.value)) makeKids(n).forEach(walk); };
  walk(root);
  return out;
}

export function describe(v: unknown): string {
  if (Array.isArray(v)) return `array, ${v.length} item${v.length === 1 ? '' : 's'}`;
  if (isContainer(v)) { const n = Object.keys(v).length; return `object, ${n} key${n === 1 ? '' : 's'}`; }
  return v === null ? 'null' : typeof v;
}

/** The node numbers (in walk order) whose key or value holds the text. */
export function findMatches(root: JNode, query: string): JNode[] {
  const q = query.toLowerCase();
  if (!q) return [];
  const found: JNode[] = [];
  const walk = (n: JNode) => {
    const k = n.key === null ? '' : String(n.key).toLowerCase();
    const v = isContainer(n.value) ? '' : String(n.value).toLowerCase();
    if (k.includes(q) || v.includes(q)) found.push(n);
    if (isContainer(n.value)) makeKids(n).forEach(walk);
  };
  walk(root);
  return found;
}

export class JsonApp implements App {
  kind = 'json' as const;
  root: JNode | null = null;
  file = '';
  sel = 0;
  top = 0;
  mode: 'tree' | 'open' | 'search' = 'tree';
  prompt = new TextBuf('', false);
  query = '';
  matches: JNode[] = [];
  matchAt = -1;
  error = '';
  private height = 10;

  constructor(private host: AppHost, file = '') {
    if (file) this.load(file); else this.openPrompt();
  }

  title(): string { return 'JSON' + (this.file ? '  ' + this.file : ''); }
  hint(): string { const n = this.current; return n ? describe(n.value) : ''; }
  keys(): Array<[string, string]> {
    if (this.mode !== 'tree') return [['Enter', 'ok'], ['Esc', 'cancel']];
    return [['↑↓', 'move'], ['→←', 'open, close'], ['e', 'open all'], ['c', 'close all'], ['/', 'search'], ['n', 'next'], ['y', 'copy path'], ['Y', 'copy value'], ['Esc', 'leave']];
  }

  load(file: string): void {
    try {
      const path = resolvePath(this.host.cwd(), file);
      if (statSync(path).size > 40 * 1024 * 1024) throw new Error('The file is larger than 40 MB.');
      const text = readFileSync(path, 'utf8').replace(/^﻿/, '');
      const value = JSON.parse(text) as unknown;
      this.root = { key: null, value, depth: 0, path: '$', parent: null, open: true };
      this.file = file; this.sel = 0; this.top = 0; this.error = ''; this.mode = 'tree'; this.matches = []; this.matchAt = -1;
      this.host.say(`${describe(value)}`, 'muted');
    } catch (e) {
      const m = errorText(e);
      this.error = /ENOENT/.test(m) ? `There is no file called ${file}.` : /EISDIR/.test(m) ? `${file} is a folder.` : /JSON/.test(m) ? `${file} is not valid JSON. ${m.replace(/^.*?JSON/, 'JSON')}` : m;
      if (!this.root) this.openPrompt(file);
    }
  }

  private openPrompt(text = ''): void { this.prompt.set(text); this.prompt.cx = this.prompt.line.length; this.mode = 'open'; }

  get rowsList(): JNode[] { return this.root ? flatten(this.root) : []; }
  get current(): JNode | undefined { return this.rowsList[this.sel]; }

  private reveal(n: JNode): void {
    for (let p = n.parent; p; p = p.parent) p.open = true;
    const at = this.rowsList.indexOf(n);
    if (at >= 0) this.sel = at;
  }

  private gotoMatch(by: number): void {
    if (!this.matches.length) { this.host.say(this.query ? 'No match' : 'Press / to search', 'muted'); return; }
    this.matchAt = (this.matchAt + by + this.matches.length) % this.matches.length;
    this.reveal(this.matches[this.matchAt] as JNode);
    this.host.say(`Match ${this.matchAt + 1} of ${this.matches.length}`, 'muted');
  }

  private setAll(open: boolean): void {
    if (!this.root) return;
    const walk = (n: JNode, depth: number) => {
      if (!isContainer(n.value)) return;
      n.open = open || depth === 0;
      if (open && depth < 12) makeKids(n).forEach((k) => walk(k, depth + 1));
      else if (!open && n.kids) n.kids.forEach((k) => walk(k, depth + 1));
    };
    walk(this.root, 0);
    if (!open) this.sel = 0;
  }

  key(ev: KeyEvent): boolean {
    if (this.mode !== 'tree') {
      if (ev.escape) { if (!this.root) return true; this.mode = 'tree'; return false; }
      if (ev.return) {
        const text = this.prompt.text().trim();
        if (this.mode === 'open') { if (text) this.load(text); }
        else {
          this.query = text; this.mode = 'tree';
          this.matches = this.root ? findMatches(this.root, text) : []; this.matchAt = -1;
          this.gotoMatch(1);
        }
        return false;
      }
      this.prompt.edit(ev);
      return false;
    }
    const { input } = ev;
    const list = this.rowsList;
    const n = list[this.sel];
    if (ev.escape) return true;
    this.error = '';
    if (ev.upArrow) this.sel = Math.max(0, this.sel - 1);
    else if (ev.downArrow) this.sel = Math.min(list.length - 1, this.sel + 1);
    else if (ev.pageUp) this.sel = Math.max(0, this.sel - this.height);
    else if (ev.pageDown) this.sel = Math.min(list.length - 1, this.sel + this.height);
    else if (ev.home) this.sel = 0;
    else if (ev.end) this.sel = list.length - 1;
    else if (ev.rightArrow || ev.return || input === 'l') { if (n && isContainer(n.value)) { if (!n.open) n.open = true; else if (this.sel + 1 < list.length) this.sel += 1; } }
    else if (ev.leftArrow || input === 'h') {
      if (n?.open && isContainer(n.value) && n.parent) n.open = false;
      else if (n?.parent) this.sel = list.indexOf(n.parent);
      else if (n) n.open = false;
    }
    else if (input === ' ') { if (n && isContainer(n.value)) n.open = !n.open; }
    else if (input === 'e') this.setAll(true);
    else if (input === 'c') this.setAll(false);
    else if (input === '/') { this.prompt.set(this.query); this.prompt.cx = this.prompt.line.length; this.mode = 'search'; }
    else if (input === 'n') this.gotoMatch(1);
    else if (input === 'N') this.gotoMatch(-1);
    else if (input === 'o') this.openPrompt();
    else if ((input === 'y' || input === 'Y') && n && this.host.copy) {
      const text = input === 'y' ? n.path : JSON.stringify(n.value, null, 2);
      this.host.copy(text); this.host.say(input === 'y' ? `Copied ${n.path}` : 'Copied the value', 'ok');
    }
    return false;
  }

  mouse(_x: number, y: number, button: number, release: boolean): void {
    if (this.mode !== 'tree' || !this.root) return;
    const list = this.rowsList;
    if (button === 64 || button === 65) { this.sel = Math.max(0, Math.min(list.length - 1, this.sel + (button === 64 ? -3 : 3))); return; }
    if (release || button !== 0) return;
    const at = this.top + y;
    if (at < 0 || at >= list.length) return;
    const n = list[at] as JNode;
    if (at === this.sel && isContainer(n.value)) n.open = !n.open;
    this.sel = at;
  }

  rows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const room = Math.max(1, height - 1);
    this.height = room;
    const body: Row[] = [];
    if (!this.root) {
      body.push([{ t: ' Type the path of a JSON file and press Enter.', c: p.muted, bg }]);
    } else {
      const list = this.rowsList;
      this.sel = Math.max(0, Math.min(this.sel, list.length - 1));
      if (this.sel < this.top) this.top = this.sel;
      if (this.sel >= this.top + room) this.top = this.sel - room + 1;
      for (let i = 0; i < room; i++) {
        const n = list[this.top + i];
        if (!n) break;
        const here = this.top + i === this.sel;
        const rb = here ? p.selectBg : bg;
        const hit = this.matches.includes(n);
        const segs: Seg[] = [{ t: ' ' + '  '.repeat(Math.min(n.depth, 20)), bg: rb }];
        const box = isContainer(n.value);
        segs.push({ t: box ? (n.open ? '▾ ' : '▸ ') : '  ', c: p.muted, bg: rb });
        if (n.key !== null) segs.push({ t: String(n.key), c: hit ? p.warn : p.info, bg: rb, b: hit }, { t: ': ', c: p.muted, bg: rb });
        const room2 = Math.max(8, width - 2 - 2 * n.depth - (n.key === null ? 0 : String(n.key).length + 2) - 3);
        const v = n.value;
        if (box) segs.push({ t: n.open ? (Array.isArray(v) ? '[' : '{') : describe(v).replace(/^(array|object), /, Array.isArray(v) ? '[ ' : '{ ') + (Array.isArray(v) ? ' ]' : ' }'), c: p.muted, bg: rb });
        else if (typeof v === 'string') segs.push({ t: truncate(JSON.stringify(v), room2), c: p.success, bg: rb });
        else if (typeof v === 'number') segs.push({ t: String(v), c: p.warn, bg: rb });
        else segs.push({ t: String(v), c: p.accent, bg: rb });
        body.push(segs);
      }
    }
    while (body.length < room) body.push([]);
    let status: Row = [];
    if (this.mode !== 'tree') {
      const t = this.prompt.text(), cx = this.prompt.cx;
      status = [{ t: this.mode === 'open' ? ' Open file: ' : ' Search: ', c: p.accent, bg, b: true }, { t: t.slice(0, cx), c: p.text, bg: p.selectBg }, { t: t[cx] ?? ' ', i: true, bg: p.selectBg, c: p.text }, { t: t.slice(cx + 1), c: p.text, bg: p.selectBg }];
      if (this.error) status.push({ t: '   ' + this.error, c: p.error, bg });
    } else if (this.error) status = [{ t: ' ' + this.error, c: p.error, bg, b: true }];
    else if (this.current) status = [{ t: ' ' + this.current.path, c: p.accent, bg }, { t: '  ' + describe(this.current.value), c: p.muted, bg }];
    return [...body.slice(0, room), status];
  }
}
