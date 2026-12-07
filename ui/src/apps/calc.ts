import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import { truncate, type Row } from '../text.js';
import type { App, AppHost } from './base.js';
import { TextBuf } from './textbuf.js';

export class CalcError extends Error {}

const FUNCS: Record<string, (...a: number[]) => number> = {
  sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, log: Math.log10, ln: Math.log, abs: Math.abs,
  round: (x, n = 0) => Math.round(x * 10 ** n) / 10 ** n, floor: Math.floor, ceil: Math.ceil, exp: Math.exp,
};
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

export function formatNumber(v: number): string {
  if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v);
  return String(Number(v.toPrecision(12)));
}

/** Evaluate an expression. vars holds ans and any names the person set with name = value. */
export function evaluate(text: string, vars: Record<string, number> = {}): number {
  const src = text.replace(/\s+/g, ' ').trim();
  let i = 0;
  const peek = () => src[i] ?? '';
  const skip = () => { while (src[i] === ' ') i++; };
  const fail = (m: string): never => { throw new CalcError(m); };

  function number(): number {
    const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
    if (!m) return fail('I expected a number here');
    i += m[0].length;
    return Number(m[0]);
  }
  function atom(): number {
    skip();
    const c = peek();
    if (c === '(') {
      i++; const v = expr(); skip();
      if (peek() !== ')') fail('A bracket is not closed');
      i++; return v;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_]\w*/.exec(src.slice(i)) as RegExpExecArray;
      i += m[0].length; skip();
      const name = m[0].toLowerCase();
      if (peek() === '(') {
        const fn = FUNCS[name];
        if (!fn) return fail(`I do not know the function ${m[0]}`);
        i++; const args: number[] = [expr()]; skip();
        while (peek() === ',') { i++; args.push(expr()); skip(); }
        if (peek() !== ')') fail('A bracket is not closed');
        i++; return fn(...args);
      }
      if (name in vars) return vars[name] as number;
      if (name in CONSTS) return CONSTS[name] as number;
      return fail(`I do not know ${m[0]}`);
    }
    return number();
  }
  function unary(): number {
    skip();
    if (peek() === '-') { i++; return -unary(); }
    if (peek() === '+') { i++; return unary(); }
    const base = atom(); skip();
    if (peek() === '^' || (peek() === '*' && src[i + 1] === '*')) {
      i += peek() === '^' ? 1 : 2;
      const exp = unary();
      if (Math.abs(exp) > 10000) fail('That power is too large');
      return base ** exp;
    }
    return base;
  }
  function term(): number {
    let v = unary();
    for (;;) {
      skip();
      const c = peek();
      if (c === '*' && src[i + 1] !== '*') { i++; v *= unary(); }
      else if (c === '/' && src[i + 1] === '/') { i += 2; const d = unary(); if (d === 0) fail('You cannot divide by zero'); v = Math.floor(v / d); }
      else if (c === '/') { i++; const d = unary(); if (d === 0) fail('You cannot divide by zero'); v /= d; }
      else if (c === '%') { i++; const d = unary(); if (d === 0) fail('You cannot divide by zero'); v = ((v % d) + d) % d; }
      else return v;
    }
  }
  function expr(): number {
    let v = term();
    for (;;) {
      skip();
      if (peek() === '+') { i++; v += term(); }
      else if (peek() === '-') { i++; v -= term(); }
      else return v;
    }
  }
  if (!src) return fail('Type a sum first');
  const v = expr(); skip();
  if (i < src.length) fail(`I did not expect "${src.slice(i, i + 6)}" here`);
  if (Number.isNaN(v)) return fail('That has no answer in real numbers');
  if (!Number.isFinite(v)) return fail('That number is too large');
  return v;
}

interface Entry { expr: string; result?: string; error?: string; set?: boolean }

export class CalcApp implements App {
  kind = 'calc' as const;
  input = new TextBuf('', false);
  history: Entry[] = [];
  vars: Record<string, number> = {};
  recall = -1;
  scroll = 0;
  private last = '';

  constructor(private host: AppHost) {}

  title(): string { return 'Calculator'; }
  hint(): string { return this.last ? `ans = ${this.last}` : 'type a sum'; }
  keys(): Array<[string, string]> { return [['Enter', 'calculate'], ['↑↓', 'earlier sums'], ['^Y', 'copy answer'], ['^L', 'clear'], ['Esc', 'leave']]; }

  submit(): void {
    const text = this.input.text().trim();
    if (!text) return;
    const assign = /^([A-Za-z_]\w*)\s*=(?!=)\s*(.+)$/.exec(text);
    try {
      const value = evaluate(assign ? (assign[2] as string) : text, this.vars);
      const shown = formatNumber(value);
      if (assign) {
        const name = (assign[1] as string).toLowerCase();
        if (name in CONSTS || name === 'ans') throw new CalcError(`${assign[1]} is taken`);
        this.vars[name] = value;
      }
      this.vars.ans = value;
      this.last = shown;
      this.history.push({ expr: text, result: assign ? `${assign[1]} = ${shown}` : shown, set: !!assign });
    } catch (e) {
      this.history.push({ expr: text, error: e instanceof CalcError ? e.message : 'That did not work' });
    }
    this.input.set(''); this.recall = -1; this.scroll = 0;
  }

  key(ev: KeyEvent): boolean {
    if (ev.escape) return true;
    if (ev.return) { this.submit(); return false; }
    if (ev.ctrl && ev.input === 'l') { this.history = []; return false; }
    if (ev.ctrl && ev.input === 'y') {
      if (this.last && this.host.copy) { this.host.copy(this.last); this.host.say('Copied ' + this.last, 'ok'); }
      return false;
    }
    if (ev.upArrow || ev.downArrow) {
      const asked = this.history.map((h) => h.expr);
      if (!asked.length) return false;
      this.recall = ev.upArrow ? Math.min(asked.length - 1, this.recall + 1) : Math.max(-1, this.recall - 1);
      this.input.set(this.recall < 0 ? '' : (asked[asked.length - 1 - this.recall] as string));
      this.input.cx = this.input.line.length;
      return false;
    }
    if (ev.pageUp) { this.scroll += 5; return false; }
    if (ev.pageDown) { this.scroll = Math.max(0, this.scroll - 5); return false; }
    this.input.edit(ev);
    return false;
  }

  mouse(_x: number, _y: number, button: number): void {
    if (button === 64) this.scroll += 3;
    else if (button === 65) this.scroll = Math.max(0, this.scroll - 3);
  }

  rows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const room = Math.max(1, height - 3);
    const lines: Row[] = [];
    for (const h of this.history) {
      const right = h.result ?? h.error ?? '';
      const left = truncate(h.expr, Math.max(4, width - right.length - 6));
      const gap = Math.max(1, width - left.length - right.length - 5);
      lines.push([{ t: '  ' + left, c: p.muted, bg }, { t: ' '.repeat(gap), bg }, { t: h.error ? '! ' + right : h.set ? right : '= ' + right, c: h.error ? p.error : p.accent, bg, b: !h.error }]);
    }
    if (!lines.length) {
      lines.push([{ t: '  Type a sum and press Enter. Try 2 * (3 + 4), sqrt(2) ^ 3 or 15 % 4.', c: p.muted, bg }]);
      lines.push([{ t: '  Set a name with x = 12. The last answer is called ans. Functions: sqrt sin cos tan log ln abs round floor ceil exp.', c: p.muted, bg }]);
    }
    this.scroll = Math.min(this.scroll, Math.max(0, lines.length - room));
    const end = lines.length - this.scroll;
    const shown = lines.slice(Math.max(0, end - room), end);
    const rows: Row[] = [...Array.from({ length: room - shown.length }, (): Row => []), ...shown];
    const t = this.input.text(), cx = this.input.cx;
    rows.push([{ t: '─'.repeat(width), c: p.border, bg }]);
    rows.push([{ t: ' > ', c: p.accent, bg, b: true }, { t: t.slice(0, cx), c: p.text, bg }, { t: t[cx] ?? ' ', i: true, bg, c: p.text }, { t: t.slice(cx + 1), c: p.text, bg }]);
    rows.push([]);
    return rows.slice(0, height);
  }
}
