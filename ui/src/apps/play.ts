import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import { pad, type Row, type Seg } from '../text.js';
import type { App, AppHost } from './base.js';

export type Dir = 'up' | 'down' | 'left' | 'right';
const DELTA: Record<Dir, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };

export class SnakeGame {
  body: Array<{ x: number; y: number }>;
  dir: Dir = 'right';
  private queued: Dir[] = [];
  food = { x: 0, y: 0 };
  score = 0;
  alive = true;
  won = false;

  constructor(public w: number, public h: number, private rand: () => number = Math.random) {
    const y = Math.floor(h / 2), x = Math.max(2, Math.floor(w / 3));
    this.body = [{ x, y }, { x: x - 1, y }, { x: x - 2, y }];
    this.placeFood();
  }

  private placeFood(): void {
    const free: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (!this.body.some((b) => b.x === x && b.y === y)) free.push({ x, y });
    if (!free.length) { this.won = true; this.alive = false; return; }
    this.food = free[Math.floor(this.rand() * free.length)] as { x: number; y: number };
  }

  /** Ask to turn. A turn back into the body is ignored. Two quick turns are kept in order. */
  turn(d: Dir): void {
    const last = this.queued[this.queued.length - 1] ?? this.dir;
    if (d === last || d === OPPOSITE[last]) return;
    if (this.queued.length < 2) this.queued.push(d);
  }

  step(): void {
    if (!this.alive) return;
    const next = this.queued.shift();
    if (next) this.dir = next;
    const [dx, dy] = DELTA[this.dir];
    const head = { x: (this.body[0] as { x: number }).x + dx, y: (this.body[0] as { y: number }).y + dy };
    const eats = head.x === this.food.x && head.y === this.food.y;
    const tail = eats ? this.body : this.body.slice(0, -1);
    if (head.x < 0 || head.y < 0 || head.x >= this.w || head.y >= this.h || tail.some((b) => b.x === head.x && b.y === head.y)) { this.alive = false; return; }
    this.body.unshift(head);
    if (eats) { this.score += 1; this.placeFood(); } else this.body.pop();
  }

  /** Milliseconds between steps. It gets shorter with the score. */
  get delay(): number { return Math.max(60, 150 - this.score * 4); }
}

export class Game2048 {
  board: number[][] = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  score = 0;
  won = false;
  over = false;

  constructor(private rand: () => number = Math.random) {
    this.spawn(); this.spawn();
  }

  private spawn(): void {
    const free: Array<[number, number]> = [];
    this.board.forEach((r, y) => r.forEach((v, x) => { if (!v) free.push([x, y]); }));
    if (!free.length) return;
    const [x, y] = free[Math.floor(this.rand() * free.length)] as [number, number];
    (this.board[y] as number[])[x] = this.rand() < 0.9 ? 2 : 4;
  }

  private static slide(line: number[]): { line: number[]; gain: number } {
    const nums = line.filter(Boolean);
    const out: number[] = [];
    let gain = 0;
    for (let i = 0; i < nums.length; i++) {
      if (nums[i] === nums[i + 1]) { const v = (nums[i] as number) * 2; out.push(v); gain += v; i++; } else out.push(nums[i] as number);
    }
    while (out.length < 4) out.push(0);
    return { line: out, gain };
  }

  /** Returns true when something moved. */
  move(d: Dir): boolean {
    if (this.over) return false;
    let moved = false;
    for (let k = 0; k < 4; k++) {
      const get = (i: number) => (d === 'left' || d === 'right' ? (this.board[k] as number[])[i] : (this.board[i] as number[])[k]) as number;
      const set = (i: number, v: number) => { if (d === 'left' || d === 'right') (this.board[k] as number[])[i] = v; else (this.board[i] as number[])[k] = v; };
      const rev = d === 'right' || d === 'down';
      const line = [0, 1, 2, 3].map((i) => get(rev ? 3 - i : i));
      const r = Game2048.slide(line);
      r.line.forEach((v, i) => { const at = rev ? 3 - i : i; if (get(at) !== v) { moved = true; set(at, v); } });
      this.score += r.gain;
    }
    if (moved) this.spawn();
    if (this.board.some((r) => r.includes(2048))) this.won = true;
    this.over = !this.canMove();
    return moved;
  }

  canMove(): boolean {
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const v = (this.board[y] as number[])[x] as number;
      if (!v) return true;
      if (x < 3 && v === (this.board[y] as number[])[x + 1]) return true;
      if (y < 3 && v === (this.board[y + 1] as number[])[x]) return true;
    }
    return false;
  }
}

type Scores = { snake: number; 2048: number };
export const scoresPath = (): string => join(homedir(), '.myshell', 'scores.json');

export function loadScores(path = scoresPath()): Scores {
  try {
    const d = JSON.parse(readFileSync(path, 'utf8')) as Partial<Scores>;
    return { snake: Number(d.snake) || 0, 2048: Number(d[2048]) || 0 };
  } catch { return { snake: 0, 2048: 0 }; }
}
export function saveScores(s: Scores, path = scoresPath()): void {
  try { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, JSON.stringify(s)); } catch { /* the best score is a convenience */ }
}

type Mode = 'menu' | 'snake' | '2048';
const GAMES: Array<{ id: 'snake' | '2048'; name: string; about: string }> = [
  { id: 'snake', name: 'Snake', about: 'Eat, grow, and keep off the walls and your tail. Arrows or WASD.' },
  { id: '2048', name: '2048', about: 'Slide the tiles. Equal tiles merge. Reach 2048. Arrows or WASD.' },
];

export class PlayApp implements App {
  kind = 'play' as const;
  mode: Mode = 'menu';
  menu = 0;
  snake: SnakeGame | null = null;
  g2048: Game2048 | null = null;
  paused = false;
  scores: Scores;
  private size = { w: 28, h: 16 };
  private acc = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;

  constructor(private host: AppHost, game = '', private path = scoresPath(), private rand: () => number = Math.random, ticking = true) {
    this.scores = loadScores(path);
    const pick = GAMES.findIndex((g) => g.id === game.toLowerCase());
    if (pick >= 0) this.start(GAMES[pick]!.id);
    if (ticking) this.timer = setInterval(() => this.advance(Date.now() - (this.lastTick || Date.now()), Date.now()), 40);
  }

  title(): string { return this.mode === 'menu' ? 'Play' : this.mode === 'snake' ? 'Snake' : '2048'; }
  hint(): string {
    if (this.mode === 'snake' && this.snake) return `score ${this.snake.score}  best ${this.scores.snake}`;
    if (this.mode === '2048' && this.g2048) return `score ${this.g2048.score}  best ${this.scores[2048]}`;
    return 'pick a game';
  }
  keys(): Array<[string, string]> {
    if (this.mode === 'menu') return [['↑↓', 'pick'], ['Enter', 'play'], ['Esc', 'leave']];
    if (this.mode === 'snake') return [['←↑↓→', 'steer'], ['p', 'pause'], ['r', 'again'], ['Esc', 'menu']];
    return [['←↑↓→', 'slide'], ['r', 'again'], ['Esc', 'menu']];
  }

  dispose(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }

  start(id: 'snake' | '2048'): void {
    this.mode = id; this.paused = false; this.acc = 0;
    if (id === 'snake') this.snake = new SnakeGame(this.size.w, this.size.h, this.rand);
    else this.g2048 = new Game2048(this.rand);
  }

  /** Move the game on by ms milliseconds. The timer calls this. Tests call it directly. */
  advance(ms: number, now = 0): void {
    this.lastTick = now;
    const s = this.snake;
    if (this.mode !== 'snake' || !s || !s.alive || this.paused) return;
    this.acc += Math.max(0, Math.min(ms, 500));
    let moved = false;
    while (this.acc >= s.delay && s.alive) { this.acc -= s.delay; s.step(); moved = true; }
    if (moved) { this.recordBest(); this.host.changed(); }
  }

  private recordBest(): void {
    if (this.mode === 'snake' && this.snake && this.snake.score > this.scores.snake) { this.scores.snake = this.snake.score; saveScores(this.scores, this.path); }
    if (this.mode === '2048' && this.g2048 && this.g2048.score > this.scores[2048]) { this.scores[2048] = this.g2048.score; saveScores(this.scores, this.path); }
  }

  key(ev: KeyEvent): boolean {
    const { input } = ev;
    if (this.mode === 'menu') {
      if (ev.escape) return true;
      if (ev.upArrow) this.menu = Math.max(0, this.menu - 1);
      else if (ev.downArrow) this.menu = Math.min(GAMES.length - 1, this.menu + 1);
      else if (ev.return || input === ' ') this.start(GAMES[this.menu]!.id);
      return false;
    }
    if (ev.escape) { this.recordBest(); this.mode = 'menu'; return false; }
    if (input === 'r') { this.start(this.mode); return false; }
    const d: Dir | null = ev.upArrow || input === 'w' || input === 'k' ? 'up' : ev.downArrow || input === 's' || input === 'j' ? 'down' : ev.leftArrow || input === 'a' || input === 'h' ? 'left' : ev.rightArrow || input === 'd' || input === 'l' ? 'right' : null;
    if (this.mode === 'snake') {
      if (input === 'p' || input === ' ') this.paused = !this.paused;
      else if (d && this.snake) { this.paused = false; this.snake.turn(d); }
    } else if (d && this.g2048) { this.g2048.move(d); this.recordBest(); }
    return false;
  }

  mouse(_x: number, _y: number, button: number, release: boolean): void {
    if (this.mode === 'menu' && !release && button === 0) { this.start(GAMES[this.menu]!.id); }
  }

  // ---- drawing

  rows(p: Palette, width: number, height: number): Row[] {
    if (this.mode === 'menu') return this.menuRows(p, width, height);
    return this.mode === 'snake' ? this.snakeRows(p, width, height) : this.tileRows(p, width, height);
  }

  private menuRows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const rows: Row[] = [[{ t: ' Pick a game', c: p.accent, bg, b: true }], []];
    GAMES.forEach((g, i) => {
      const on = i === this.menu;
      const rb = on ? p.selectBg : bg;
      rows.push([{ t: on ? ' ▸ ' : '   ', c: p.accent, bg: rb }, { t: pad(g.name, 8), c: p.text, bg: rb, b: on }, { t: g.about, c: p.muted, bg: rb }, { t: ' '.repeat(Math.max(0, width - g.about.length - 12)), bg: rb }]);
      rows.push([{ t: '            best ' + this.scores[g.id], c: p.muted, bg }]);
    });
    while (rows.length < height) rows.push([]);
    return rows.slice(0, height);
  }

  private snakeRows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const w = Math.max(10, Math.min(40, Math.floor((width - 4) / 2)));
    const h = Math.max(6, Math.min(24, height - 4));
    // the field follows the window size only before the game starts moving
    if (this.snake && this.snake.score === 0 && this.snake.body.length === 3 && (this.snake.w !== w || this.snake.h !== h)) { this.size = { w, h }; this.snake = new SnakeGame(w, h, this.rand); }
    else if (!this.snake) { this.size = { w, h }; this.snake = new SnakeGame(w, h, this.rand); }
    const s = this.snake;
    const pad0 = ' '.repeat(Math.max(0, Math.floor((width - (s.w * 2 + 2)) / 2)));
    const rows: Row[] = [];
    const head = s.body[0];
    const cells = new Map<string, Seg>();
    s.body.forEach((b, i) => cells.set(`${b.x},${b.y}`, { t: '██', c: i === 0 ? p.accent : p.success, bg }));
    cells.set(`${s.food.x},${s.food.y}`, { t: '██', c: p.warn, bg });
    const edge = (l: string, r: string): Row => [{ t: pad0 + l + '─'.repeat(s.w * 2) + r, c: p.border, bg }];
    rows.push([{ t: ` Score ${s.score}`, c: p.accent, bg, b: true }, { t: `   Best ${this.scores.snake}`, c: p.muted, bg }]);
    rows.push(edge('┌', '┐'));
    for (let y = 0; y < s.h; y++) {
      const row: Row = [{ t: pad0 + '│', c: p.border, bg }];
      for (let x = 0; x < s.w; x++) row.push(cells.get(`${x},${y}`) ?? { t: '· ', c: p.border, bg });
      row.push({ t: '│', c: p.border, bg });
      rows.push(row);
    }
    rows.push(edge('└', '┘'));
    const msg = !s.alive ? (s.won ? ' You filled the board. Press r to play again.' : ' Game over. Press r to try again.') : this.paused ? ' Paused. Press p to go on.' : head ? ' Steer with the arrow keys.' : '';
    rows.push([{ t: msg, c: !s.alive ? p.error : p.muted, bg, b: !s.alive }]);
    return rows.slice(0, height);
  }

  private tileRows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const g = this.g2048 as Game2048;
    const tw = width >= 40 ? 8 : 6;
    const th = height >= 18 ? 3 : 1;
    const left = ' '.repeat(Math.max(0, Math.floor((width - (tw * 4 + 5)) / 2)));
    const palette = [p.selectBg, p.info, p.success, p.warn, p.accent, p.error];
    const rows: Row[] = [[{ t: ` Score ${g.score}`, c: p.accent, bg, b: true }, { t: `   Best ${this.scores[2048]}`, c: p.muted, bg }], []];
    for (let y = 0; y < 4; y++) {
      for (let k = 0; k < th; k++) {
        const row: Row = [{ t: left + ' ', bg }];
        for (let x = 0; x < 4; x++) {
          const v = (g.board[y] as number[])[x] as number;
          const level = v ? Math.min(palette.length - 1, Math.log2(v) - 1) : 0;
          const tbg = v ? (palette[Math.max(0, level) % palette.length] as string) : p.appBg;
          const label = k === Math.floor(th / 2) && v ? String(v) : '';
          const padL = Math.floor((tw - label.length) / 2);
          row.push({ t: ' '.repeat(padL) + label + ' '.repeat(tw - padL - label.length), c: v && level > 0 ? p.onAccent : p.text, bg: tbg, b: true }, { t: ' ', bg });
        }
        rows.push(row);
      }
      if (th > 1) rows.push([]);
    }
    const msg = g.over ? ' No moves left. Press r to play again.' : g.won ? ' You reached 2048. Keep going if you like.' : ' Slide with the arrow keys.';
    rows.push([{ t: msg, c: g.over ? p.error : g.won ? p.success : p.muted, bg, b: g.over }]);
    return rows.slice(0, height);
  }
}
