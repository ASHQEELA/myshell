import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import { cells, fitRow, truncate, type Row, type Seg } from '../text.js';
import { errorText, resolvePath, type App, type AppHost } from './base.js';

export interface DbTable { name: string; kind: string; rows: number; columns: Array<{ name: string; type: string; pk: boolean }> }
export interface DbResult { columns: string[]; rows: Array<Array<string | number | null>>; more: boolean }

const PAGE = 200;

export const show = (v: string | number | null): string => (v === null ? 'NULL' : String(v).replace(/[\r\n\t]+/g, ' '));

/** Width of each column, from the header and the first rows. Wide columns are capped. */
export function colWidths(res: DbResult, cap = 28): number[] {
  return res.columns.map((c, i) => Math.min(cap, Math.max(cells(c), ...res.rows.slice(0, 60).map((r) => cells(show(r[i] ?? null))), 3)));
}

export class DbApp implements App {
  kind = 'db' as const;
  file = '';
  tables: DbTable[] = [];
  sel = 0;
  result: DbResult | null = null;
  title2 = '';
  offset = 0;
  row = 0;
  col = 0;
  focus: 'tables' | 'data' = 'tables';
  schema = false;
  prompt: { label: string; value: string; run: (v: string) => void } | null = null;
  lastSql = '';
  error = '';
  busy = false;
  note = '';
  private h = 10;

  constructor(private host: AppHost, file = '') {
    if (!file) { this.error = 'Open a file with: db FILE.db'; return; }
    this.file = file;
    void this.load();
  }

  title(): string { return `Database ${this.file.split(/[\\/]/).pop()}`; }
  hint(): string { return this.busy ? 'working...' : `${this.tables.length} tables`; }
  keys(): Array<[string, string]> {
    if (this.prompt) return [['Enter', 'run'], ['Esc', 'cancel']];
    return [['↑↓', 'move'], ['Tab', 'tables or rows'], ['Enter', 'open'], ['/', 'query'], ['s', 'schema'], ['PgUp PgDn', 'pages'], ['e', 'export csv'], ['y', 'copy cell'], ['Esc', 'leave']];
  }

  private async load(): Promise<void> {
    this.busy = true;
    try {
      this.tables = (await this.host.engine.call('db_tables', { path: this.file })).tables;
      this.error = '';
      if (this.tables.length) await this.openTable(0);
    } catch (e) { this.error = errorText(e); }
    this.busy = false; this.host.changed();
  }

  async openTable(i: number, offset = 0): Promise<void> {
    const t = this.tables[i];
    if (!t) return;
    this.sel = i; this.schema = false;
    await this.run(`select * from "${t.name.replace(/"/g, '""')}"`, offset, t.name);
  }

  async run(sql: string, offset = 0, label = ''): Promise<void> {
    this.busy = true; this.error = ''; this.host.changed();
    try {
      const r = await this.host.engine.call('db_query', { path: this.file, sql, limit: PAGE, offset });
      this.result = r; this.lastSql = sql; this.offset = offset; this.row = 0; this.col = 0;
      this.title2 = label || sql;
      this.note = r.columns.length ? '' : 'The statement ran. It returned no rows.';
    } catch (e) { this.error = errorText(e); }
    this.busy = false; this.host.changed();
  }

  key(ev: KeyEvent): boolean {
    const { input } = ev;
    if (this.prompt) {
      const p = this.prompt;
      if (ev.escape) this.prompt = null;
      else if (ev.return) { this.prompt = null; p.run(p.value); }
      else if (ev.backspace || ev.delete) p.value = p.value.slice(0, -1);
      else if (input && !ev.ctrl && !ev.meta) p.value += input;
      return false;
    }
    if (ev.escape) return true;
    if (ev.tab) { this.focus = this.focus === 'tables' ? 'data' : 'tables'; return false; }
    if (input === '/' || input === ':') { this.prompt = { label: 'SQL', value: this.focus === 'data' ? '' : '', run: (v) => { if (v.trim()) { this.focus = 'data'; void this.run(v); } } }; return false; }
    if (input === 's') { this.schema = !this.schema; return false; }
    if (input === 'e') {
      const sql = this.lastSql;
      if (!sql) return false;
      this.prompt = { label: 'Save CSV as', value: `${(this.tables[this.sel]?.name ?? 'result')}.csv`, run: (v) => { void this.exportCsv(v.trim(), sql); } };
      return false;
    }
    if (input === 'y') { const c = this.cell(); if (c !== undefined) { this.host.copy?.(show(c)); this.host.say('Copied the cell.'); } return false; }
    if (this.focus === 'tables') {
      if (ev.upArrow) this.go(-1); else if (ev.downArrow) this.go(1);
      else if (ev.return || ev.rightArrow) { this.focus = 'data'; }
      return false;
    }
    const r = this.result;
    if (ev.upArrow) this.row = Math.max(0, this.row - 1);
    else if (ev.downArrow && r) this.row = Math.min(r.rows.length - 1, this.row + 1);
    else if (ev.leftArrow) { if (this.col === 0) this.focus = 'tables'; else this.col -= 1; }
    else if (ev.rightArrow && r) this.col = Math.min(r.columns.length - 1, this.col + 1);
    else if (ev.pageDown && r?.more) void this.run(this.lastSql, this.offset + PAGE, this.title2);
    else if (ev.pageUp && this.offset > 0) void this.run(this.lastSql, Math.max(0, this.offset - PAGE), this.title2);
    else if (ev.home) { this.row = 0; }
    else if (ev.end && r) { this.row = Math.max(0, r.rows.length - 1); }
    return false;
  }

  private go(d: number): void {
    const n = Math.max(0, Math.min(this.tables.length - 1, this.sel + d));
    if (n !== this.sel) void this.openTable(n);
  }

  private cell(): string | number | null | undefined { return this.result?.rows[this.row]?.[this.col]; }

  private async exportCsv(out: string, sql: string): Promise<void> {
    if (!out) return;
    try {
      const r = await this.host.engine.call('db_export', { path: this.file, sql, out: resolvePath(this.host.cwd(), out) });
      this.note = `Saved ${r.rows} rows to ${r.path}`;
    } catch (e) { this.error = errorText(e); }
    this.host.changed();
  }

  mouse(x: number, y: number, button: number, release: boolean): void {
    if (release || button !== 0 || this.prompt) return;
    const lw = this.leftWidth();
    if (x < lw) {
      const i = y - 1;
      if (i >= 0 && i < this.tables.length) { this.focus = 'tables'; void this.openTable(i); }
    } else {
      this.focus = 'data';
      const i = y - 3 + Math.max(0, this.row - (this.h - 4));
      if (this.result && y >= 3 && i >= 0 && i < this.result.rows.length) this.row = i;
    }
  }

  private leftWidth(): number { return Math.min(26, Math.max(14, ...this.tables.map((t) => cells(t.name) + 9))); }

  rows(p: Palette, width: number, height: number): Row[] {
    this.h = height;
    const bg = p.panelBg;
    const out: Row[] = [];
    const lw = Math.min(this.leftWidth(), Math.max(10, Math.floor(width / 3)));
    const rw = Math.max(10, width - lw - 1);
    const left: Row[] = [[{ t: ' Tables', c: p.muted, bg, b: true }]];
    this.tables.forEach((t, i) => {
      const on = i === this.sel;
      const back = on ? (this.focus === 'tables' ? p.accent : p.selectBg) : bg;
      const fg = on && this.focus === 'tables' ? p.onAccent : p.text;
      const count = t.rows >= 0 ? String(t.rows) : '?';
      const name = truncate(t.name, lw - count.length - 3);
      left.push([{ t: ' ' + name.padEnd(lw - count.length - 2), c: fg, bg: back, b: on }, { t: count + ' ', c: on && this.focus === 'tables' ? p.onAccent : p.muted, bg: back }]);
    });
    if (!this.tables.length) left.push([{ t: this.error ? '' : ' No tables', c: p.muted, bg }]);

    const right: Row[] = [];
    const t = this.tables[this.sel];
    if (this.schema && t) {
      right.push([{ t: ` ${t.name}  ${t.kind}  ${t.rows} rows`, c: p.accent, bg, b: true }]);
      right.push([{ t: ' Column'.padEnd(26) + 'Type'.padEnd(14) + 'Key', c: p.muted, bg }]);
      for (const c of t.columns) right.push([{ t: ' ' + truncate(c.name, 24).padEnd(25), c: p.text, bg }, { t: (c.type || 'any').padEnd(14), c: p.info, bg }, { t: c.pk ? 'primary' : '', c: p.warn, bg }]);
    } else if (this.result && this.result.columns.length) {
      const res = this.result;
      const widths = colWidths(res);
      // scroll sideways so the chosen column stays in view
      let first = 0;
      const span = (a: number, b: number): number => widths.slice(a, b + 1).reduce((s, w) => s + w + 2, 0);
      while (first < this.col && span(first, this.col) > rw - 1) first++;
      const shownCols: number[] = [];
      let used = 1;
      for (let i = first; i < widths.length && used + (widths[i] as number) + 2 <= rw + 1; i++) { shownCols.push(i); used += (widths[i] as number) + 2; }
      if (!shownCols.length) shownCols.push(first);
      const head: Seg[] = [{ t: ' ', c: p.muted, bg }];
      for (const i of shownCols) head.push({ t: truncate(res.columns[i] as string, widths[i] as number).padEnd((widths[i] as number) + 2), c: p.accent, bg, b: true });
      right.push([{ t: ` ${truncate(this.title2, rw - 20)}  `, c: p.muted, bg }, { t: `rows ${this.offset + 1}-${this.offset + res.rows.length}${res.more ? ' (more)' : ''}`, c: p.muted, bg }]);
      right.push(head);
      const room = Math.max(1, height - 4);
      const top = Math.max(0, Math.min(this.row - Math.floor(room / 2), res.rows.length - room));
      for (let r = top; r < Math.min(res.rows.length, top + room); r++) {
        const line: Seg[] = [{ t: ' ', c: p.text, bg }];
        for (const i of shownCols) {
          const v = res.rows[r]?.[i] ?? null;
          const here = r === this.row && i === this.col && this.focus === 'data';
          const rowOn = r === this.row;
          const txt = truncate(show(v), widths[i] as number).padEnd((widths[i] as number) + 2);
          line.push({ t: txt, c: here ? p.onAccent : v === null ? p.muted : typeof v === 'number' ? p.info : p.text, bg: here ? p.accent : rowOn ? p.selectBg : bg, b: here });
        }
        right.push(line);
      }
      if (!res.rows.length) right.push([{ t: ' No rows.', c: p.muted, bg }]);
    } else if (this.note) right.push([{ t: ' ' + this.note, c: p.success, bg }]);

    const body = Math.max(1, height - 1);
    for (let i = 0; i < body; i++) {
      const l = fitRow(left[i] ?? [], lw, { t: '', bg });
      const r = fitRow(right[i] ?? [], rw, { t: '', bg });
      out.push([...l, { t: '│', c: p.border, bg }, ...r]);
    }
    let last: Row;
    if (this.prompt) last = [{ t: ` ${this.prompt.label}: ${this.prompt.value}▏`, c: p.accent, bg, b: true }];
    else if (this.error) last = [{ t: ' ' + truncate(this.error, width - 2), c: p.error, bg }];
    else last = [{ t: ' ' + truncate(this.note || (this.result ? `${this.result.rows.length} rows. Press / to run SQL.` : 'Press / to run SQL.'), width - 2), c: p.muted, bg }];
    out.push(fitRow(last, width, { t: '', bg }));
    return out.slice(0, height);
  }
}
