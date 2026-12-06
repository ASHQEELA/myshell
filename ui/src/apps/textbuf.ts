import type { KeyEvent } from '../keys.js';
import { cells } from '../text.js';

/** Text with a cursor. One line when multiline is false (a form field). */
export class TextBuf {
  lines: string[] = [''];
  cy = 0;
  cx = 0;

  constructor(text = '', public multiline = true) {
    this.set(text);
  }

  set(text: string): void {
    const parts = text.split(/\r\n|\r|\n/);
    this.lines = this.multiline ? parts : [parts.join(' ')];
    this.cy = 0;
    this.cx = 0;
  }

  text(): string {
    return this.lines.join('\n');
  }

  get line(): string {
    return this.lines[this.cy] ?? '';
  }

  isEmpty(): boolean {
    return this.lines.length === 1 && this.lines[0] === '';
  }

  /** Cells from the left edge to the cursor. */
  column(): number {
    return cells(this.line.slice(0, this.cx));
  }

  insert(s: string): void {
    const parts = s.replace(/\t/g, '    ').split(/\r\n|\r|\n/);
    if (!this.multiline) parts.splice(0, parts.length, parts.join(' '));
    parts.forEach((part, i) => {
      if (i > 0) this.newline();
      this.lines[this.cy] = this.line.slice(0, this.cx) + part + this.line.slice(this.cx);
      this.cx += part.length;
    });
  }

  newline(indent = ''): void {
    if (!this.multiline) return;
    const rest = this.line.slice(this.cx);
    this.lines[this.cy] = this.line.slice(0, this.cx);
    this.lines.splice(this.cy + 1, 0, indent + rest);
    this.cy += 1;
    this.cx = indent.length;
  }

  backspace(): void {
    if (this.cx > 0) {
      this.lines[this.cy] = this.line.slice(0, this.cx - 1) + this.line.slice(this.cx);
      this.cx -= 1;
    } else if (this.cy > 0) {
      const prev = this.lines[this.cy - 1] ?? '';
      this.lines[this.cy - 1] = prev + this.line;
      this.lines.splice(this.cy, 1);
      this.cy -= 1;
      this.cx = prev.length;
    }
  }

  del(): void {
    if (this.cx < this.line.length) {
      this.lines[this.cy] = this.line.slice(0, this.cx) + this.line.slice(this.cx + 1);
    } else if (this.cy < this.lines.length - 1) {
      this.lines[this.cy] = this.line + (this.lines[this.cy + 1] ?? '');
      this.lines.splice(this.cy + 1, 1);
    }
  }

  left(): void {
    if (this.cx > 0) this.cx -= 1;
    else if (this.cy > 0) { this.cy -= 1; this.cx = this.line.length; }
  }

  right(): void {
    if (this.cx < this.line.length) this.cx += 1;
    else if (this.cy < this.lines.length - 1) { this.cy += 1; this.cx = 0; }
  }

  up(n = 1): void {
    this.cy = Math.max(0, this.cy - n);
    this.cx = Math.min(this.cx, this.line.length);
  }

  down(n = 1): void {
    this.cy = Math.min(this.lines.length - 1, this.cy + n);
    this.cx = Math.min(this.cx, this.line.length);
  }

  home(): void {
    this.cx = 0;
  }

  end(): void {
    this.cx = this.line.length;
  }

  deleteLine(): void {
    if (this.lines.length === 1) this.lines = [''];
    else this.lines.splice(this.cy, 1);
    this.cy = Math.min(this.cy, this.lines.length - 1);
    this.cx = Math.min(this.cx, this.line.length);
  }

  duplicateLine(): void {
    this.lines.splice(this.cy + 1, 0, this.line);
    this.cy += 1;
  }

  goto(line: number): void {
    this.cy = Math.max(0, Math.min(this.lines.length - 1, line));
    this.cx = Math.min(this.cx, this.line.length);
  }

  /** Move the cursor to the next match of query after the cursor, wrapping at the end. */
  find(query: string, fromNext = true): boolean {
    if (!query) return false;
    const q = query.toLowerCase();
    const n = this.lines.length;
    for (let k = 0; k <= n; k++) {
      const y = (this.cy + k) % n;
      const text = (this.lines[y] ?? '').toLowerCase();
      const start = k === 0 ? this.cx + (fromNext ? 1 : 0) : 0;
      const at = text.indexOf(q, start);
      if (at >= 0 && !(k === n && at >= this.cx)) { this.cy = y; this.cx = at; return true; }
    }
    return false;
  }

  /** Apply an editing key. Returns true when the key was one. */
  edit(ev: KeyEvent): boolean {
    if (ev.ctrl) {
      if (ev.input === 'a') { this.home(); return true; }
      if (ev.input === 'e') { this.end(); return true; }
      if (ev.input === 'u') { this.lines[this.cy] = this.line.slice(this.cx); this.cx = 0; return true; }
      if (ev.input === 'w') {
        const head = this.line.slice(0, this.cx).replace(/\S+\s*$/, '');
        this.lines[this.cy] = head + this.line.slice(this.cx);
        this.cx = head.length;
        return true;
      }
      return false;
    }
    if (ev.leftArrow) { this.left(); return true; }
    if (ev.rightArrow) { this.right(); return true; }
    if (ev.upArrow) { this.up(); return true; }
    if (ev.downArrow) { this.down(); return true; }
    if (ev.pageUp) { this.up(10); return true; }
    if (ev.pageDown) { this.down(10); return true; }
    if (ev.backspace || ev.delete) { this.backspace(); return true; }
    if (ev.return) { this.newline(); return true; }
    if (ev.tab) { this.insert('    '); return true; }
    if (ev.input && !ev.meta && !ev.input.startsWith('\x1b')) { this.insert(ev.input); return true; }
    return false;
  }
}
