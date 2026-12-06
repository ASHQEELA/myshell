import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname } from 'node:path';
import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import { cells, truncate, type Row, type Seg } from '../text.js';
import { errorText, resolvePath, type App, type AppHost } from './base.js';
import { TextBuf } from './textbuf.js';
import { decodePng, encodePng } from './png.js';

export const COLORS = [
  '#000000', '#ffffff', '#e53935', '#fb8c00', '#fdd835', '#43a047', '#00acc1', '#1e88e5',
  '#8e24aa', '#d81b60', '#6d4c41', '#9e9e9e', '#424242', '#a5d6a7', '#90caf9', '#f8bbd0',
];
const EMPTY = -1;
const TOOLS = [
  ['p', 'pen', 'Pen'], ['e', 'eraser', 'Eraser'], ['f', 'fill', 'Fill'], ['l', 'line', 'Line'],
  ['r', 'rect', 'Box'], ['b', 'block', 'Solid box'], ['i', 'pick', 'Pick'],
] as const;
type Tool = (typeof TOOLS)[number][1];
const MAX_UNDO = 100;

const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

/** The colour in the palette that is closest to this one. */
export function nearest(r: number, g: number, b: number): number {
  let best = 0, bestD = Infinity;
  COLORS.forEach((c, i) => {
    const [cr, cg, cb] = rgb(c);
    const d = (cr - r) ** 2 + (cg - g) ** 2 + (cb - b) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

/** The pixels of a drawing and the things that change them. Kept apart from the screen so tests reach it. */
export class Canvas {
  px: number[];
  constructor(public width: number, public height: number) {
    this.px = new Array<number>(width * height).fill(EMPTY);
  }
  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }
  get(x: number, y: number): number {
    return this.inside(x, y) ? (this.px[y * this.width + x] as number) : EMPTY;
  }
  set(x: number, y: number, c: number): void {
    if (this.inside(x, y)) this.px[y * this.width + x] = c;
  }
  dot(x: number, y: number, c: number, size: number): void {
    const lo = -Math.floor((size - 1) / 2);
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) this.set(x + lo + dx, y + lo + dy, c);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: number, size = 1): void {
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.dot(x0, y0, c, size);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  rect(x0: number, y0: number, x1: number, y1: number, c: number, solid: boolean): void {
    const [a, b] = [Math.min(x0, x1), Math.max(x0, x1)];
    const [t, d] = [Math.min(y0, y1), Math.max(y0, y1)];
    for (let y = t; y <= d; y++) for (let x = a; x <= b; x++) if (solid || x === a || x === b || y === t || y === d) this.set(x, y, c);
  }
  fill(x: number, y: number, c: number): void {
    if (!this.inside(x, y)) return;
    const target = this.get(x, y);
    if (target === c) return;
    const stack: Array<[number, number]> = [[x, y]];
    while (stack.length) {
      const [cx, cy] = stack.pop() as [number, number];
      if (!this.inside(cx, cy) || this.get(cx, cy) !== target) continue;
      this.set(cx, cy, c);
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
  }
  clone(): number[] {
    return this.px.slice();
  }
  isBlank(): boolean {
    return this.px.every((v) => v === EMPTY);
  }
}

// ---- saving

export function toPng(cv: Canvas, scale = 8): Buffer {
  const w = cv.width * scale, h = cv.height * scale;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = cv.get(Math.floor(x / scale), Math.floor(y / scale));
      if (c === EMPTY) continue;
      const [r, g, b] = rgb(COLORS[c] as string);
      const o = (y * w + x) * 4;
      data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255;
    }
  }
  return encodePng({ width: w, height: h, data, scale });
}

export function toSvg(cv: Canvas, scale = 10): string {
  const rects: string[] = [];
  for (let y = 0; y < cv.height; y++) {
    let x = 0;
    while (x < cv.width) {
      const c = cv.get(x, y);
      if (c === EMPTY) { x++; continue; }
      let run = 1;
      while (cv.get(x + run, y) === c) run++;
      rects.push(`<rect x="${x * scale}" y="${y * scale}" width="${run * scale}" height="${scale}" fill="${COLORS[c]}"/>`);
      x += run;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${cv.width * scale}" height="${cv.height * scale}" viewBox="0 0 ${cv.width * scale} ${cv.height * scale}" shape-rendering="crispEdges">\n${rects.join('\n')}\n</svg>\n`;
}

export function toText(cv: Canvas): string {
  const lines: string[] = [];
  for (let y = 0; y < cv.height; y++) {
    let s = '';
    for (let x = 0; x < cv.width; x++) s += cv.get(x, y) === EMPTY ? '  ' : '██';
    lines.push(s.replace(/\s+$/, ''));
  }
  return lines.join('\n').replace(/\n+$/, '') + '\n';
}

export function toAnsi(cv: Canvas): string {
  const lines: string[] = [];
  for (let y = 0; y < cv.height; y++) {
    let s = '';
    for (let x = 0; x < cv.width; x++) {
      const c = cv.get(x, y);
      if (c === EMPTY) s += '\x1b[0m  ';
      else { const [r, g, b] = rgb(COLORS[c] as string); s += `\x1b[48;2;${r};${g};${b}m  `; }
    }
    lines.push(s + '\x1b[0m');
  }
  return lines.join('\n') + '\n';
}

export function fromPng(file: Uint8Array): Canvas {
  const img = decodePng(file);
  const w = Math.floor(img.width / img.scale), h = Math.floor(img.height / img.scale);
  if (w < 1 || h < 1 || w > 400 || h > 400) throw new Error(`A ${w} by ${h} picture is too big. Pictures made here are at most 400 by 400.`);
  const cv = new Canvas(w, h);
  const half = Math.floor(img.scale / 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = ((y * img.scale + half) * img.width + (x * img.scale + half)) * 4;
      if ((img.data[o + 3] as number) < 128) continue;
      cv.set(x, y, nearest(img.data[o] as number, img.data[o + 1] as number, img.data[o + 2] as number));
    }
  }
  return cv;
}

// ---- the program

type Prompt = { kind: 'save' | 'open'; buf: TextBuf } | null;

export class DrawApp implements App {
  kind = 'draw' as const;
  cv: Canvas;
  tool: Tool = 'pen';
  color = 2;
  size = 1;
  cx = 0; cy = 0;           // the keyboard cursor
  ox = 0; oy = 0;           // top left pixel in view
  undo: number[][] = [];
  redo: number[][] = [];
  file: string;
  dirty = false;
  prompt: Prompt = null;
  anchor: { x: number; y: number } | null = null;
  last: { x: number; y: number } | null = null;
  preview: { x: number; y: number } | null = null;
  leaving = false;
  private viewW = 40;
  private viewH = 20;

  constructor(private host: AppHost, file: string, size?: { w: number; h: number }, viewW = 60, viewH = 20) {
    this.file = file;
    this.viewW = Math.floor(viewW / 2);
    this.viewH = Math.max(4, viewH - 4);
    this.cv = new Canvas(size?.w ?? this.viewW, size?.h ?? this.viewH);
    if (file) {
      try {
        this.cv = fromPng(readFileSync(resolvePath(host.cwd(), file)));
        host.say(`Opened ${file}`, 'ok');
      } catch (e) {
        const err = e as NodeJS.ErrnoException;
        if (err.code !== 'ENOENT') host.say(errorText(e), 'bad');
        else host.say(`New picture ${file}`, 'muted');
      }
    }
    this.cx = Math.floor(this.cv.width / 2);
    this.cy = Math.floor(this.cv.height / 2);
  }

  title(): string { return 'Draw  ' + (this.file || 'untitled') + (this.dirty ? ' *' : ''); }
  hint(): string { return `${this.cv.width}×${this.cv.height}`; }
  keys(): Array<[string, string]> {
    if (this.prompt) return [['Enter', this.prompt.kind === 'save' ? 'save' : 'open'], ['Esc', 'cancel']];
    return [['Click', 'draw'], ['p e f l r b i', 'tools'], ['1-9 ,.', 'color'], ['u y', 'undo redo'], ['^S', 'save'], ['^O', 'open'], ['Esc', 'leave']];
  }

  private push(): void {
    this.undo.push(this.cv.clone());
    if (this.undo.length > MAX_UNDO) this.undo.shift();
    this.redo = [];
    this.dirty = true;
  }

  private stepBack(): void {
    const prev = this.undo.pop();
    if (!prev) return this.host.say('Nothing to undo', 'muted');
    this.redo.push(this.cv.clone());
    this.cv.px = prev;
  }

  private stepForward(): void {
    const next = this.redo.pop();
    if (!next) return this.host.say('Nothing to redo', 'muted');
    this.undo.push(this.cv.clone());
    this.cv.px = next;
  }

  private ink(): number { return this.tool === 'eraser' ? EMPTY : this.color; }

  /** Start, continue or end a stroke at a pixel. */
  stroke(phase: 'down' | 'move' | 'up', x: number, y: number): void {
    x = Math.max(0, Math.min(this.cv.width - 1, x));
    y = Math.max(0, Math.min(this.cv.height - 1, y));
    const t = this.tool;
    if (phase === 'down') {
      if (t === 'fill') { this.push(); this.cv.fill(x, y, this.color); return; }
      if (t === 'pick') { const c = this.cv.get(x, y); if (c !== EMPTY) this.color = c; this.tool = 'pen'; return; }
      this.push();
      this.anchor = { x, y };
      this.last = { x, y };
      if (t === 'pen' || t === 'eraser') this.cv.dot(x, y, this.ink(), this.size);
      else this.preview = { x, y };
    } else if (phase === 'move' && this.anchor) {
      if (t === 'pen' || t === 'eraser') {
        const l = this.last ?? { x, y };
        this.cv.line(l.x, l.y, x, y, this.ink(), this.size);
        this.last = { x, y };
      } else this.preview = { x, y };
    } else if (phase === 'up' && this.anchor) {
      if (t === 'line') this.cv.line(this.anchor.x, this.anchor.y, x, y, this.ink(), this.size);
      else if (t === 'rect' || t === 'block') this.cv.rect(this.anchor.x, this.anchor.y, x, y, this.ink(), t === 'block');
      this.anchor = null; this.last = null; this.preview = null;
    }
  }

  private viewPixel(ix: number, iy: number): { x: number; y: number } | null {
    const y = iy - 2;
    if (y < 0 || y >= this.viewH + 0) return null;
    return { x: this.ox + Math.floor(ix / 2), y: this.oy + y };
  }

  mouse(ix: number, iy: number, button: number, release: boolean): void {
    if (this.prompt) return;
    if (button === 64 || button === 65) { this.oy = Math.max(0, Math.min(Math.max(0, this.cv.height - this.viewH), this.oy + (button === 64 ? -2 : 2))); return; }
    if (!release && button === 0 && iy === 1) { // the colour bar
      const i = Math.floor((ix - 1) / 3);
      if (i >= 0 && i < COLORS.length) { this.color = i; if (this.tool === 'eraser') this.tool = 'pen'; }
      return;
    }
    if (!release && button === 0 && iy === 0) { // the tool bar
      let x = 1;
      for (const [, id, label] of TOOLS) {
        const w = cells(label) + 2;
        if (ix >= x && ix < x + w) { this.tool = id; return; }
        x += w + 1;
      }
      return;
    }
    const px = this.viewPixel(ix, iy);
    if (button === 0 && !release && px) this.stroke('down', px.x, px.y);
    else if (button === 32 && px) this.stroke('move', px.x, px.y);
    else if (release && this.anchor) this.stroke('up', px ? px.x : this.anchor.x, px ? px.y : this.anchor.y);
    if (px) { this.cx = px.x; this.cy = px.y; }
  }

  private save(name: string): void {
    const target = resolvePath(this.host.cwd(), name);
    const ext = extname(name).toLowerCase();
    try {
      mkdirSync(dirname(target), { recursive: true });
      if (ext === '.svg') writeFileSync(target, toSvg(this.cv));
      else if (ext === '.txt') writeFileSync(target, toText(this.cv));
      else if (ext === '.ans') writeFileSync(target, toAnsi(this.cv));
      else if (ext === '.png') writeFileSync(target, toPng(this.cv));
      else return this.host.say('Use a name ending in .png, .svg, .txt or .ans', 'warn');
      this.file = ext === '.png' ? name : this.file || name;
      if (ext === '.png') this.dirty = false;
      this.host.say(`Saved ${name}${ext === '.png' ? '' : '. Save a .png too to edit it later'}`, 'ok');
    } catch (e) {
      this.host.say(errorText(e), 'bad');
    }
  }

  private open(name: string): void {
    try {
      this.cv = fromPng(readFileSync(resolvePath(this.host.cwd(), name)));
      this.file = name; this.dirty = false; this.undo = []; this.redo = [];
      this.ox = 0; this.oy = 0; this.cx = 0; this.cy = 0;
      this.host.say(`Opened ${name}`, 'ok');
    } catch (e) {
      this.host.say((e as NodeJS.ErrnoException).code === 'ENOENT' ? `No file ${name}` : errorText(e), 'bad');
    }
  }

  key(ev: KeyEvent): boolean {
    const { input } = ev;
    if (this.prompt) {
      if (ev.escape) { this.prompt = null; return false; }
      if (ev.return) {
        const p = this.prompt, name = p.buf.text().trim();
        this.prompt = null;
        if (name) { if (p.kind === 'save') this.save(name); else this.open(name); }
        return false;
      }
      this.prompt.buf.edit(ev);
      return false;
    }
    if (ev.escape) {
      if (this.dirty && !this.leaving) { this.leaving = true; this.host.say('Unsaved changes. Press Esc again to leave, or Ctrl+S to save', 'warn'); return false; }
      return true;
    }
    this.leaving = false;
    if (ev.ctrl) {
      if (input === 's') this.prompt = { kind: 'save', buf: new TextBuf(this.file || 'drawing.png', false) };
      else if (input === 'o') this.prompt = { kind: 'open', buf: new TextBuf('', false) };
      else if (input === 'z') this.stepBack();
      else if (input === 'y') this.stepForward();
      if (this.prompt) this.prompt.buf.end();
      return false;
    }
    const move = (dx: number, dy: number) => {
      this.cx = Math.max(0, Math.min(this.cv.width - 1, this.cx + dx));
      this.cy = Math.max(0, Math.min(this.cv.height - 1, this.cy + dy));
      if (this.cx < this.ox) this.ox = this.cx;
      if (this.cx >= this.ox + this.viewW) this.ox = this.cx - this.viewW + 1;
      if (this.cy < this.oy) this.oy = this.cy;
      if (this.cy >= this.oy + this.viewH) this.oy = this.cy - this.viewH + 1;
      if (this.anchor) this.stroke('move', this.cx, this.cy);
    };
    if (ev.leftArrow) return move(-1, 0), false;
    if (ev.rightArrow) return move(1, 0), false;
    if (ev.upArrow) return move(0, -1), false;
    if (ev.downArrow) return move(0, 1), false;
    if (ev.pageUp) return move(0, -8), false;
    if (ev.pageDown) return move(0, 8), false;
    if (input === ' ' || ev.return) {
      if (this.anchor) this.stroke('up', this.cx, this.cy);
      else if (this.tool === 'pen' || this.tool === 'eraser' || this.tool === 'fill' || this.tool === 'pick') { this.stroke('down', this.cx, this.cy); this.anchor = null; this.last = null; }
      else this.stroke('down', this.cx, this.cy);
      return false;
    }
    const tool = TOOLS.find(([k]) => k === input);
    if (tool) { this.tool = tool[1]; this.anchor = null; this.preview = null; return false; }
    if (/^[1-9]$/.test(input)) this.color = Number(input) - 1;
    else if (input === '0') this.color = 9;
    else if (input === '.') this.color = (this.color + 1) % COLORS.length;
    else if (input === ',') this.color = (this.color + COLORS.length - 1) % COLORS.length;
    else if (input === '[') this.size = Math.max(1, this.size - 1);
    else if (input === ']') this.size = Math.min(5, this.size + 1);
    else if (input === 'u') this.stepBack();
    else if (input === 'y') this.stepForward();
    else if (input === 'c') { this.push(); this.cv.px.fill(EMPTY); this.host.say('Cleared. Press u to undo', 'muted'); }
    if (this.tool === 'eraser' && /^[0-9.,]$/.test(input)) this.tool = 'pen';
    return false;
  }

  /** The pixels the unfinished line or box would cover. */
  private ghost(): Set<number> {
    const set = new Set<number>();
    if (!this.anchor || !this.preview) return set;
    const tmp = new Canvas(this.cv.width, this.cv.height);
    if (this.tool === 'line') tmp.line(this.anchor.x, this.anchor.y, this.preview.x, this.preview.y, 1, this.size);
    else tmp.rect(this.anchor.x, this.anchor.y, this.preview.x, this.preview.y, 1, this.tool === 'block');
    tmp.px.forEach((v, i) => { if (v !== EMPTY) set.add(i); });
    return set;
  }

  rows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const rows: Row[] = [];
    this.viewW = Math.max(1, Math.floor(width / 2));
    this.viewH = Math.max(2, height - 4);
    // tools
    const tools: Row = [{ t: ' ', bg }];
    for (const [k, id, label] of TOOLS) {
      const on = this.tool === id;
      tools.push({ t: ` ${label} `, c: on ? p.onAccent : p.text, bg: on ? p.accent : p.selectBg, b: on }, { t: ' ', bg });
      void k;
    }
    tools.push({ t: ` brush ${this.size}`, c: p.muted, bg });
    rows.push(tools);
    // colours
    const bar: Row = [{ t: ' ', bg }];
    COLORS.forEach((c, i) => bar.push({ t: i === this.color ? ' ◆ ' : '   ', c: i === 1 || i === 4 || i >= 13 ? '#000000' : '#ffffff', bg: c }));
    bar.push({ t: '  ' + (this.tool === 'eraser' ? 'eraser' : `color ${this.color + 1}`), c: p.muted, bg });
    rows.push(bar);
    // the canvas
    const ghost = this.ghost();
    const alt = p.selectBg;
    for (let y = 0; y < this.viewH; y++) {
      const gy = this.oy + y;
      const row: Row = [];
      const push = (seg: Seg) => {
        const last = row[row.length - 1];
        if (last && last.bg === seg.bg && last.c === seg.c && last.b === seg.b) last.t += seg.t;
        else row.push(seg);
      };
      for (let x = 0; x < this.viewW; x++) {
        const gx = this.ox + x;
        if (gx >= this.cv.width || gy >= this.cv.height) { push({ t: '  ', bg }); continue; }
        const idx = gy * this.cv.width + gx;
        let c = this.cv.get(gx, gy);
        if (ghost.has(idx)) c = this.ink();
        const fillBg = c === EMPTY ? ((gx + gy) % 2 ? alt : bg) : (COLORS[c] as string);
        const here = gx === this.cx && gy === this.cy;
        push(here ? { t: '[]', c: c === EMPTY || c === 1 || c === 4 || c >= 13 ? '#000000' : '#ffffff', bg: fillBg, b: true } : { t: '  ', bg: fillBg });
      }
      rows.push(row);
    }
    // status
    const blank = Array.from({ length: Math.max(0, height - rows.length - 1) }, () => [] as Row);
    rows.push(...blank);
    if (this.prompt) {
      const label = this.prompt.kind === 'save' ? ' Save as: ' : ' Open file: ';
      const b = this.prompt.buf, t = b.text();
      rows.push([{ t: label, c: p.accent, bg, b: true }, { t: t.slice(0, b.cx), c: p.text, bg }, { t: t[b.cx] ?? ' ', i: true, bg }, { t: t.slice(b.cx + 1), c: p.text, bg },
        { t: '   .png keeps your work. .svg .txt .ans are for sharing', c: p.muted, bg }]);
    } else {
      rows.push([{ t: ` ${this.cx},${this.cy}`, c: p.text, bg }, { t: '  ' + truncate(this.dirty ? 'unsaved' : this.file ? 'saved' : '', 12), c: this.dirty ? p.warn : p.muted, bg },
        { t: '   arrows move, space draws, [ ] brush size, c clears', c: p.muted, bg }]);
    }
    return rows;
  }
}
