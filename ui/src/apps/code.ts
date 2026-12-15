import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname } from 'node:path';
import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import { cells, fitRow, quote, wrapText, type Row, type Seg } from '../text.js';
import { errorText, resolvePath, type App, type AppHost } from './base.js';
import { TextBuf } from './textbuf.js';
import { renderMarkdown, type Rendered } from './mdrender.js';
import { highlightLine, langOf, toSegs, type Carry, type Lang } from './highlight.js';

const MAX_UNDO = 200;
const MAX_OUT = 500;

/** The command that runs a file, or null when there is no runner for it. */
export function runnerFor(path: string, platform: string = process.platform): string | null {
  const q = quote(path);
  switch (extname(path).toLowerCase()) {
    case '.py': return `${platform === 'win32' ? 'python' : 'python3'} ${q}`;
    case '.js': case '.mjs': case '.cjs': return `node ${q}`;
    case '.ts': return `node --experimental-strip-types ${q}`;
    case '.msh': return `source ${q}`;
    case '.sh': return platform === 'win32' ? `source ${q}` : `sh ${q}`;
    case '.go': return `go run ${q}`;
    case '.rb': return `ruby ${q}`;
    case '.php': return `php ${q}`;
    case '.pl': return `perl ${q}`;
    default: return null;
  }
}

type Prompt = { kind: 'find' | 'goto' | 'saveas'; buf: TextBuf } | null;
interface Snap { lines: string[]; cx: number; cy: number }

export class CodeApp implements App {
  kind = 'code' as const;
  buf: TextBuf;
  file: string;
  lang: Lang;
  dirty = false;
  top = 0;
  left = 0;
  undo: Snap[] = [];
  redo: Snap[] = [];
  prompt: Prompt = null;
  lastFind = '';
  out: string[] = [];
  showOut = false;
  running = false;
  exit: number | null = null;
  leaving = false;
  private viewH = 20;
  private gutter = 5;
  private codeW = 60;
  private carryCache: { version: number; carries: Carry[] } | null = null;
  private version = 0;
  /** A rendered view of the text beside the editor. Markdown files only. */
  preview = false;
  private splitAt = 0;
  private mdCache: { version: number; width: number; theme: string; out: Rendered } | null = null;

  constructor(private host: AppHost, file: string) {
    this.file = file;
    this.lang = langOf(file);
    this.buf = new TextBuf('');
    if (file) {
      try {
        this.buf.set(readFileSync(resolvePath(host.cwd(), file), 'utf8').replace(/\r\n/g, '\n'));
        host.say(`Opened ${file}`, 'ok');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') host.say(errorText(e), 'bad');
        else host.say(`New file ${file}`, 'muted');
      }
    }
  }

  title(): string { return 'Code  ' + (this.file || 'untitled') + (this.dirty ? ' *' : ''); }
  hint(): string { return `${this.lang}  ${this.buf.cy + 1}:${this.buf.cx + 1}`; }
  keys(): Array<[string, string]> {
    if (this.prompt) return [['Enter', 'ok'], ['Esc', 'cancel']];
    return [['^S', 'save'], ['^R', 'run'], ['^F', 'find'], ['^G', 'line'], ['^Z ^Y', 'undo redo'], ['^T', 'output'], ['^P', this.preview ? 'hide preview' : 'preview'], ['^D', 'del line'], ['Esc', 'leave']];
  }

  // ---- editing

  private snapshot(): void {
    this.undo.push({ lines: this.buf.lines.slice(), cx: this.buf.cx, cy: this.buf.cy });
    if (this.undo.length > MAX_UNDO) this.undo.shift();
    this.redo = [];
  }

  private touch(): void {
    this.dirty = true;
    this.version += 1;
  }

  private restore(from: Snap[], to: Snap[]): void {
    const s = from.pop();
    if (!s) return this.host.say('Nothing to do', 'muted');
    to.push({ lines: this.buf.lines.slice(), cx: this.buf.cx, cy: this.buf.cy });
    this.buf.lines = s.lines; this.buf.cx = s.cx; this.buf.cy = s.cy;
    this.touch();
  }

  private indentOf(line: string): string {
    return /^\s*/.exec(line)?.[0] ?? '';
  }

  save(name = this.file): boolean {
    if (!name) { this.prompt = { kind: 'saveas', buf: new TextBuf('', false) }; return false; }
    try {
      const target = resolvePath(this.host.cwd(), name);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, this.buf.text().replace(/\n*$/, '') + '\n', 'utf8');
      if (name !== this.file) { this.file = name; this.lang = langOf(name); this.version += 1; }
      this.dirty = false;
      this.host.say(`Saved ${name}`, 'ok');
      return true;
    } catch (e) {
      this.host.say(errorText(e), 'bad');
      return false;
    }
  }

  async run(): Promise<void> {
    if (this.running) return this.host.say('Already running. Press Ctrl+C to stop it', 'warn');
    if (!this.file) { this.host.say('Save the file first. Press Ctrl+S', 'warn'); return; }
    const line = runnerFor(resolvePath(this.host.cwd(), this.file));
    if (!line) { this.host.say(`No runner for ${extname(this.file) || 'this file type'}`, 'warn'); return; }
    if (this.dirty && !this.save()) return;
    this.out = []; this.exit = null; this.showOut = true; this.running = true;
    this.host.changed();
    let tail = '';
    const take = (text: string) => {
      const parts = (tail + text).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r\n?/g, '\n').split('\n');
      tail = parts.pop() ?? '';
      this.out.push(...parts);
      if (this.out.length > MAX_OUT) this.out = this.out.slice(-MAX_OUT);
      this.host.changed();
    };
    try {
      const r = await this.host.engine.run(line, take, Math.max(20, this.codeW));
      if (tail) this.out.push(tail);
      this.exit = r.status;
    } catch (e) {
      this.out.push(errorText(e));
      this.exit = 1;
    } finally {
      this.running = false;
      this.host.changed();
    }
  }

  private stop(): void {
    void this.host.engine.call('cancel', {}).catch(() => undefined);
  }

  fkey(n: number): void {
    if (n === 5) void this.run();
  }

  key(ev: KeyEvent): boolean {
    const { input } = ev;
    if (this.prompt) return this.promptKey(ev);
    if (ev.escape) {
      if (this.dirty && !this.leaving) { this.leaving = true; this.host.say('Unsaved changes. Press Esc again to leave, or Ctrl+S to save', 'warn'); return false; }
      return true;
    }
    this.leaving = false;
    if (ev.ctrl) {
      switch (input) {
        case 's': this.save(); break;
        case 'r': void this.run(); break;
        case 'c': if (this.running) this.stop(); break;
        case 't': this.showOut = !this.showOut; break;
        case 'p':
          if (this.lang === 'markdown') this.preview = !this.preview;
          else this.host.say('The preview works for markdown files.', 'warn');
          break;
        case 'f': this.prompt = { kind: 'find', buf: new TextBuf(this.lastFind, false) }; this.prompt.buf.end(); break;
        case 'g': this.prompt = { kind: 'goto', buf: new TextBuf('', false) }; break;
        case 'z': this.restore(this.undo, this.redo); break;
        case 'y': this.restore(this.redo, this.undo); break;
        case 'd': this.snapshot(); this.buf.deleteLine(); this.touch(); break;
        case 'n': if (this.lastFind) this.buf.find(this.lastFind); break;
        default: this.buf.edit(ev);
      }
      return false;
    }
    const moves = ev.leftArrow || ev.rightArrow || ev.upArrow || ev.downArrow || ev.pageUp || ev.pageDown;
    if (moves) { this.buf.edit(ev); return false; }
    this.snapshot();
    if (ev.return) {
      const before = this.buf.line.slice(0, this.buf.cx);
      let indent = this.indentOf(this.buf.line);
      if (/[:{(\[]\s*$/.test(before)) indent += '    ';
      this.buf.newline(indent);
    } else if (ev.tab && ev.shift) {
      const line = this.buf.line;
      const cut = /^( {1,4}|\t)/.exec(line)?.[0].length ?? 0;
      this.buf.lines[this.buf.cy] = line.slice(cut);
      this.buf.cx = Math.max(0, this.buf.cx - cut);
    } else if (!this.buf.edit(ev)) { this.undo.pop(); return false; }
    this.touch();
    return false;
  }

  private promptKey(ev: KeyEvent): boolean {
    const p = this.prompt as NonNullable<Prompt>;
    if (ev.escape) { this.prompt = null; return false; }
    if (ev.return) {
      const v = p.buf.text().trim();
      this.prompt = null;
      if (p.kind === 'find') {
        this.lastFind = v;
        if (v && !this.buf.find(v, true)) this.host.say(`No match for "${v}"`, 'warn');
      } else if (p.kind === 'goto') {
        const n = Number(v);
        if (Number.isInteger(n) && n > 0) this.buf.goto(n - 1); else this.host.say('Type a line number', 'warn');
      } else if (v) this.save(v);
      return false;
    }
    p.buf.edit(ev);
    return false;
  }

  mouse(ix: number, iy: number, button: number, release: boolean): void {
    if (button === 64 || button === 65) {
      const by = button === 64 ? -3 : 3;
      if (this.showOut && iy >= this.viewH) return;
      this.top = Math.max(0, Math.min(this.buf.lines.length - 1, this.top + by));
      return;
    }
    if (release || button !== 0 || this.prompt) return;
    if (this.preview && this.lang === 'markdown' && ix >= this.splitAt) return; // a click on the preview does nothing
    const y = this.top + iy;
    if (iy < 0 || iy >= this.viewH || y >= this.buf.lines.length) return;
    this.buf.cy = y;
    let cell = 0, at = 0;
    const line = this.buf.line;
    const target = Math.max(0, ix - this.gutter + this.left);
    while (at < line.length && cell + cells(line[at] as string) <= target) { cell += cells(line[at] as string); at++; }
    this.buf.cx = at;
  }

  private carries(): Carry[] {
    if (this.carryCache && this.carryCache.version === this.version) return this.carryCache.carries;
    const carries: Carry[] = [];
    let c: Carry = '';
    for (const line of this.buf.lines) { carries.push(c); c = highlightLine(this.lang, line, c).carry; }
    this.carryCache = { version: this.version, carries };
    return carries;
  }

  rows(p: Palette, width: number, height: number): Row[] {
    if (!this.preview || this.lang !== 'markdown' || width < 40) { this.splitAt = 0; return this.editorRows(p, width, height); }
    // the editor on the left, the rendered text on the right, joined at one line
    const left = Math.floor((width - 1) / 2);
    this.splitAt = left;
    const right = width - left - 1;
    const edit = this.editorRows(p, left, height);
    const key = p.name;
    if (!this.mdCache || this.mdCache.version !== this.version || this.mdCache.width !== right || this.mdCache.theme !== key) {
      this.mdCache = { version: this.version, width: right, theme: key, out: renderMarkdown(this.buf.lines, p, right - 2) };
    }
    const { rows: md, lineRow } = this.mdCache.out;
    const at = lineRow[Math.min(this.buf.cy, lineRow.length - 1)] ?? 0;
    const top = Math.max(0, Math.min(at - Math.floor(this.viewH / 3), Math.max(0, md.length - this.viewH)));
    const bg = p.panelBg;
    return edit.map((row, y) => {
      const mine = y < this.viewH ? (md[top + y] ?? []) : [];
      const pane = fitRow([{ t: ' ', bg }, ...mine], right, { t: ' ', bg });
      return [...fitRow(row, left, { t: ' ', bg }), { t: '│', c: p.border, bg }, ...pane];
    });
  }

  private editorRows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const outH = this.showOut ? Math.max(4, Math.min(12, Math.floor(height / 3))) : 0;
    this.viewH = Math.max(2, height - 1 - outH);
    this.gutter = Math.max(4, String(this.buf.lines.length).length + 2);
    this.codeW = Math.max(10, width - this.gutter);
    // keep the cursor in view
    if (this.buf.cy < this.top) this.top = this.buf.cy;
    if (this.buf.cy >= this.top + this.viewH) this.top = this.buf.cy - this.viewH + 1;
    const col = this.buf.column();
    if (col < this.left) this.left = col;
    if (col >= this.left + this.codeW - 1) this.left = col - this.codeW + 2;
    const carries = this.carries();
    const rows: Row[] = [];
    for (let y = 0; y < this.viewH; y++) {
      const ln = this.top + y;
      if (ln >= this.buf.lines.length) { rows.push([{ t: '~', c: p.border, bg }]); continue; }
      const here = ln === this.buf.cy;
      const lineBg = here ? p.selectBg : bg;
      const row: Row = [{ t: String(ln + 1).padStart(this.gutter - 1) + ' ', c: here ? p.accent : p.muted, bg: lineBg }];
      const text = this.buf.lines[ln] as string;
      const { pieces } = highlightLine(this.lang, text, carries[ln] ?? '');
      let segs: Seg[] = toSegs(p, pieces, lineBg);
      // crop to the horizontal window
      const cropped: Seg[] = [];
      let skip = this.left, room = this.codeW;
      for (const seg of segs) {
        let t = '';
        for (const ch of seg.t) {
          const w = cells(ch);
          if (skip > 0) { skip -= w; continue; }
          if (room - w < 0) break;
          t += ch; room -= w;
        }
        if (t) cropped.push({ ...seg, t });
      }
      segs = cropped;
      if (here && !this.prompt) { // draw the cursor as an inverted cell
        const target = col - this.left;
        const out: Seg[] = [];
        let used = 0, placed = false;
        for (const seg of segs) {
          let a = '', mark = '', b = '';
          for (const ch of seg.t) {
            const w = cells(ch);
            if (!placed && used >= target) { mark = ch; placed = true; used += w; continue; }
            if (placed && mark) b += ch; else if (!placed) a += ch;
            used += w;
          }
          if (a) out.push({ ...seg, t: a });
          if (mark) out.push({ ...seg, t: mark, i: true });
          if (b) out.push({ ...seg, t: b });
        }
        if (!placed) out.push({ t: ' ', i: true, bg: lineBg, c: p.text });
        segs = out;
      }
      rows.push([...row, ...segs]);
    }
    if (outH) {
      const status = this.running ? 'running' : this.exit === null ? '' : this.exit === 0 ? 'finished' : `exit ${this.exit}`;
      rows.push([{ t: ` Output ${status} `, c: this.exit ? p.error : this.exit === 0 ? p.success : p.accent, bg: p.selectBg, b: true }, { t: this.running ? '  Ctrl+C stops it' : '  Ctrl+T hides this', c: p.muted, bg: p.selectBg }]);
      const wrapped = this.out.flatMap((l) => wrapText(l, Math.max(10, width - 2)));
      const show = wrapped.slice(-(outH - 1));
      for (let i = 0; i < outH - 1; i++) rows.push([{ t: ' ' + (show[i] ?? ''), c: p.text, bg }]);
    }
    if (this.prompt) {
      const label = this.prompt.kind === 'find' ? ' Find: ' : this.prompt.kind === 'goto' ? ' Go to line: ' : ' Save as: ';
      const b = this.prompt.buf, t = b.text();
      rows.push([{ t: label, c: p.accent, bg, b: true }, { t: t.slice(0, b.cx), c: p.text, bg }, { t: t[b.cx] ?? ' ', i: true, bg }, { t: t.slice(b.cx + 1), c: p.text, bg }]);
    } else {
      rows.push([{ t: ` ${this.buf.lines.length} lines`, c: p.muted, bg }, { t: this.dirty ? '  unsaved' : '', c: p.warn, bg }, { t: this.running ? '  running' : '', c: p.info, bg }]);
    }
    return rows;
  }
}
