import { execFile } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import { fitRow, truncate, type Row, type Seg } from '../text.js';
import { parseUnified, sideBySide, type DiffFile, type DRow } from '../diff/lines.js';
import { errorText, resolvePath, type App, type AppHost } from './base.js';

export type GitRun = (cwd: string, args: string[]) => Promise<{ code: number; out: string; err: string }>;

export const runGit: GitRun = (cwd, args) => new Promise((resolve) => {
  execFile('git', ['-c', 'core.quotepath=false', ...args], { cwd, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8', timeout: 30000 }, (error, stdout, stderr) => {
    const code = error ? (typeof (error as { code?: unknown }).code === 'number' ? (error as { code: number }).code : 1) : 0;
    const missing = error && (error as { code?: unknown }).code === 'ENOENT';
    resolve({ code, out: stdout ?? '', err: missing ? 'Git is not installed or not on your PATH.' : (stderr ?? '') });
  });
});

const lines = (text: string): string[] => {
  const parts = text.split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  return parts;
};

/** Compare two files, or show what git sees changed: no words means the working tree against HEAD. */
export class DiffApp implements App {
  kind = 'diff' as const;
  files: DiffFile[] = [];
  at = 0;
  scroll = 0;
  xoff = 0;
  full = false;
  loading = true;
  error = '';
  source = '';
  private view = 10;
  private two: { a: string[]; b: string[]; names: [string, string] } | null = null;

  constructor(private host: AppHost, private args: string[], private git: GitRun = runGit) { void this.load(); }

  title(): string { return this.two ? `Diff  ${this.two.names[0]} → ${this.two.names[1]}` : `Diff  ${this.source}`; }
  hint(): string {
    if (this.loading) return 'loading';
    const f = this.files[this.at];
    return f ? `${this.files.length > 1 ? `file ${this.at + 1}/${this.files.length}  ` : ''}+${f.adds} −${f.dels}` : '';
  }
  keys(): Array<[string, string]> {
    const k: Array<[string, string]> = [['↑↓', 'scroll'], ['n p', 'next change'], ['←→', 'sideways']];
    if (this.files.length > 1) k.push(['[ ]', 'file']);
    if (this.two) k.push(['f', this.full ? 'fold' : 'whole file']);
    k.push(['Esc', 'leave']);
    return k;
  }

  async load(): Promise<void> {
    this.loading = true; this.error = '';
    try {
      const a = this.args.filter((x) => !x.startsWith('-'));
      const flags = this.args.filter((x) => x.startsWith('-'));
      if (a.length === 2 && flags.length === 0) this.loadFiles(a[0] as string, a[1] as string);
      else await this.loadGit(a, flags);
    } catch (e) { this.error = errorText(e); }
    this.loading = false; this.scroll = 0; this.host.changed();
  }

  private readFile(p: string): string[] {
    const full = resolvePath(this.host.cwd(), p);
    if (!existsSync(full)) throw new Error(`${p}: no such file`);
    if (statSync(full).isDirectory()) throw new Error(`${p} is a folder`);
    const buf = readFileSync(full);
    if (buf.subarray(0, 4000).includes(0)) throw new Error(`${p} looks like a binary file`);
    return lines(buf.toString('utf8'));
  }

  private loadFiles(pa: string, pb: string): void {
    this.two = { a: this.readFile(pa), b: this.readFile(pb), names: [pa, pb] };
    this.build();
  }

  private build(): void {
    if (!this.two) return;
    const r = sideBySide(this.two.a, this.two.b, this.full);
    this.files = r.adds + r.dels === 0 ? [] : [{ name: this.two.names[1], rows: r.rows, adds: r.adds, dels: r.dels }];
    this.at = 0;
  }

  private async loadGit(rest: string[], flags: string[]): Promise<void> {
    const staged = flags.includes('--staged') || flags.includes('--cached');
    const cwd = this.host.cwd();
    const inside = await this.git(cwd, ['rev-parse', '--is-inside-work-tree']);
    if (inside.code !== 0) throw new Error(inside.err.includes('not installed') ? inside.err.trim() : 'This folder is not a git repository. Give two files to compare.');
    const base = ['diff', '--no-color', '--no-ext-diff', ...(staged ? ['--cached'] : [])];
    this.source = staged ? 'staged changes' : rest[0] ? `against ${rest[0]}` : 'working tree';
    let r = await this.git(cwd, [...base, ...(rest.length ? rest : staged ? [] : ['HEAD'])]);
    if (r.code !== 0 && !rest.length && !staged) r = await this.git(cwd, base); // a repository with no commits yet
    if (r.code !== 0) throw new Error(r.err.trim().split('\n')[0] || 'git diff failed.');
    this.files = parseUnified(r.out.slice(0, 4_000_000));
    this.at = 0;
  }

  // ---- movement
  private get rowsNow(): DRow[] { return this.files[this.at]?.rows ?? []; }
  private clamp(): void { this.scroll = Math.max(0, Math.min(this.scroll, Math.max(0, this.rowsNow.length - this.view))); }

  private jump(dir: 1 | -1): void {
    const rows = this.rowsNow;
    const starts: number[] = [];
    rows.forEach((r, i) => { if (r.kind === 'chg' && (i === 0 || (rows[i - 1] as DRow).kind !== 'chg')) starts.push(i); });
    const next = dir === 1 ? starts.find((i) => i > this.scroll) : [...starts].reverse().find((i) => i < this.scroll);
    if (next !== undefined) { this.scroll = next; this.clamp(); }
  }

  private file(by: number): void {
    if (this.files.length < 2) return;
    this.at = (this.at + by + this.files.length) % this.files.length;
    this.scroll = 0; this.xoff = 0;
  }

  key(ev: KeyEvent): boolean {
    const { input } = ev;
    if (ev.escape || input === 'q') return true;
    if (ev.upArrow || input === 'k') this.scroll -= 1;
    else if (ev.downArrow || input === 'j') this.scroll += 1;
    else if (ev.pageUp) this.scroll -= this.view - 1;
    else if (ev.pageDown || input === ' ') this.scroll += this.view - 1;
    else if (input === 'g') this.scroll = 0;
    else if (input === 'G') this.scroll = this.rowsNow.length;
    else if (input === 'n') { this.jump(1); return false; }
    else if (input === 'p') { this.jump(-1); return false; }
    else if (ev.leftArrow) this.xoff = Math.max(0, this.xoff - 8);
    else if (ev.rightArrow) this.xoff += 8;
    else if (input === ']' || ev.tab) this.file(1);
    else if (input === '[') this.file(-1);
    else if (input === 'f' && this.two) { this.full = !this.full; this.build(); }
    this.clamp();
    return false;
  }

  mouse(_x: number, _y: number, button: number, release: boolean): void {
    if (release) return;
    if (button === 64) this.scroll -= 3; else if (button === 65) this.scroll += 3; else return;
    this.clamp();
  }

  // ---- drawing
  rows(p: Palette, width: number, height: number): Row[] {
    const fill: Seg = { t: ' ', bg: p.panelBg };
    const out: Row[] = [];
    const say = (text: string, c: string): Row[] => [fitRow([{ t: ' ' + text, c, bg: p.panelBg }], width, fill)];
    if (this.loading) return say('Loading the changes...', p.muted);
    if (this.error) return say(this.error, p.error);
    const f = this.files[this.at];
    if (!f) return say(this.two ? 'The files are the same.' : 'No changes.', p.muted);
    this.view = Math.max(1, height - 1);
    this.clamp();
    out.push(fitRow([
      { t: ' ' + f.name, c: p.text, bg: p.panelBg, b: true },
      { t: f.note ? `  ${f.note}` : '', c: p.muted, bg: p.panelBg },
    ], width, fill));
    const all = f.rows;
    const maxN = Math.max(1, ...all.map((r) => Math.max(r.l?.n ?? 0, r.r?.n ?? 0)));
    const nw = Math.max(3, String(maxN).length);
    const half = Math.max(8, Math.floor((width - 1) / 2));
    const tw = Math.max(1, half - nw - 2);
    const cut = (s: string): string => truncate(s.slice(this.xoff), tw);
    for (const r of all.slice(this.scroll, this.scroll + this.view)) {
      if (r.kind === 'sep') {
        const label = ` ··· ${r.note} ··· `;
        const pad = Math.max(0, Math.floor((width - label.length) / 2));
        out.push(fitRow([{ t: ' '.repeat(pad) + label, c: p.muted, bg: p.panelBg }], width, fill));
        continue;
      }
      const chg = r.kind === 'chg';
      const side = (cell: { n: number; t: string } | undefined, tone: string, mark: string): Seg[] => {
        if (!cell) return [{ t: ' '.repeat(half), bg: chg ? p.selectBg : p.panelBg }];
        const bg = chg ? p.selectBg : p.panelBg;
        return [
          { t: String(cell.n).padStart(nw) + ' ', c: p.muted, bg },
          { t: mark, c: tone, bg, b: chg },
          { t: cut(cell.t), c: chg ? tone : p.text, bg },
        ];
      };
      const left = fitRow(side(r.l, p.error, chg ? '−' : ' '), half, { t: ' ', bg: chg ? p.selectBg : p.panelBg });
      const right = fitRow(side(r.r, p.success, chg ? '+' : ' '), width - half - 1, { t: ' ', bg: chg ? p.selectBg : p.panelBg });
      out.push([...left, { t: '│', c: p.border, bg: p.panelBg }, ...right]);
    }
    return out;
  }
}
