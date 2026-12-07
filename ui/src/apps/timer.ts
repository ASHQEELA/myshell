import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import { type Row } from '../text.js';
import type { App, AppHost } from './base.js';

const FONT: Record<string, string[]> = {
  '0': ['███', '█ █', '█ █', '█ █', '███'], '1': [' █ ', '██ ', ' █ ', ' █ ', '███'], '2': ['███', '  █', '███', '█  ', '███'],
  '3': ['███', '  █', '███', '  █', '███'], '4': ['█ █', '█ █', '███', '  █', '  █'], '5': ['███', '█  ', '███', '  █', '███'],
  '6': ['███', '█  ', '███', '█ █', '███'], '7': ['███', '  █', '  █', '  █', '  █'], '8': ['███', '█ █', '███', '█ █', '███'],
  '9': ['███', '█ █', '███', '  █', '███'], ':': [' ', '█', ' ', '█', ' '],
};

export function bigDigits(text: string, scale = 2): string[] {
  const rows = ['', '', '', '', ''];
  for (const ch of text) {
    const glyph = FONT[ch] ?? FONT['0']!;
    glyph.forEach((line, i) => { rows[i] += [...line].map((c) => c.repeat(scale)).join('') + ' '.repeat(scale > 1 && ch !== ':' ? 2 : 1); });
  }
  return rows;
}

export function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(r)}` : `${two(m)}:${two(r)}`;
}

/** 25, 10m, 90s, 1h30m and 1h 5m all work. A bare number counts minutes. */
export function parseDuration(text: string): number | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, '');
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(Number(t) * 60);
  const m = /^(?:(\d+)h)?(?:(\d+)m(?:in)?)?(?:(\d+)s)?$/.exec(t);
  if (!m || (!m[1] && !m[2] && !m[3])) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

type Mode = { id: string; name: string; seconds: number | null };
const BASE: Mode[] = [
  { id: 'focus', name: 'Focus', seconds: 25 * 60 },
  { id: 'short', name: 'Short break', seconds: 5 * 60 },
  { id: 'long', name: 'Long break', seconds: 15 * 60 },
  { id: 'watch', name: 'Stopwatch', seconds: null },
];

export class TimerApp implements App {
  kind = 'timer' as const;
  modes: Mode[];
  at = 0;
  running = false;
  done = false;
  sessions = 0;
  /** Seconds that were on the clock when it last stopped. */
  private banked = 0;
  private startedAt = 0;
  private handle: ReturnType<typeof setInterval> | null = null;

  constructor(private host: AppHost, arg = '', private now: () => number = Date.now, ticking = true, private bell: () => void = () => { try { process.stdout.write('\x07'); } catch { /* no terminal */ } }) {
    this.modes = BASE.map((m) => ({ ...m }));
    const custom = arg ? parseDuration(arg) : null;
    if (custom) { this.modes.unshift({ id: 'custom', name: 'Countdown', seconds: custom }); }
    else if (arg === 'watch' || arg === 'stopwatch') this.at = 3;
    if (ticking) this.handle = setInterval(() => this.tick(), 250);
  }

  get mode(): Mode { return this.modes[this.at] as Mode; }
  /** Seconds shown on the clock. */
  get shown(): number {
    const spent = this.banked + (this.running ? (this.now() - this.startedAt) / 1000 : 0);
    return this.mode.seconds === null ? spent : Math.max(0, this.mode.seconds - spent);
  }

  title(): string { return 'Timer'; }
  hint(): string { return `${this.mode.name}${this.sessions ? `  ${this.sessions} done` : ''}`; }
  keys(): Array<[string, string]> { return [['Space', this.running ? 'pause' : 'start'], ['r', 'reset'], ['Tab', 'next mode'], ['+ -', 'minutes'], ['Esc', 'leave']]; }
  dispose(): void { if (this.handle) clearInterval(this.handle); this.handle = null; }

  tick(): void {
    if (this.running && this.mode.seconds !== null && this.shown <= 0) this.finish();
    if (this.running) this.host.changed();
  }

  private finish(): void {
    this.running = false; this.done = true; this.banked = this.mode.seconds ?? 0;
    if (this.mode.id === 'focus') this.sessions += 1;
    this.bell();
    this.host.say(`${this.mode.name} is over`, 'ok');
  }

  toggle(): void {
    if (this.done) { this.reset(); return; }
    if (this.running) { this.banked += (this.now() - this.startedAt) / 1000; this.running = false; }
    else { this.startedAt = this.now(); this.running = true; }
  }

  reset(): void { this.running = false; this.done = false; this.banked = 0; }

  private switchMode(by: number): void { this.at = (this.at + by + this.modes.length) % this.modes.length; this.reset(); }

  private adjust(min: number): void {
    const m = this.mode;
    if (m.seconds === null) return;
    m.seconds = Math.max(60, Math.min(99 * 3600, m.seconds + min * 60));
    this.done = false;
  }

  key(ev: KeyEvent): boolean {
    const { input } = ev;
    if (ev.escape) return true;
    if (input === ' ' || ev.return) this.toggle();
    else if (input === 'r') this.reset();
    else if (ev.tab || input === 'm' || ev.rightArrow) this.switchMode(ev.shift ? -1 : 1);
    else if (ev.leftArrow) this.switchMode(-1);
    else if (input === '+' || input === '=' || ev.upArrow) this.adjust(input === '+' ? 5 : 1);
    else if (input === '-' || ev.downArrow) this.adjust(input === '-' ? -5 : -1);
    else if (input === 's') { this.finishEarly(); }
    return false;
  }

  /** Skip to the next mode and count a focus session that was running. */
  private finishEarly(): void { this.switchMode(1); }

  mouse(_x: number, _y: number, button: number, release: boolean): void {
    if (!release && button === 0) this.toggle();
  }

  rows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const text = clock(this.shown);
    const scale = width >= text.length * 8 + 4 ? 2 : 1;
    const big = bigDigits(text, scale);
    const bw = big[0]!.length;
    const tone = this.done ? p.success : this.running ? p.accent : p.text;
    const rows: Row[] = [];
    const tabs: Row = [{ t: ' ', bg }];
    this.modes.forEach((m, i) => {
      const on = i === this.at;
      tabs.push({ t: ` ${m.name} `, c: on ? p.onAccent : p.muted, bg: on ? p.accent : bg, b: on }, { t: ' ', bg });
    });
    rows.push(tabs, []);
    const lead = Math.max(0, Math.floor((width - bw) / 2));
    const room = height - 2;
    const top = Math.max(0, Math.floor((room - 9) / 3));
    for (let i = 0; i < top; i++) rows.push([]);
    for (const line of big) rows.push([{ t: ' '.repeat(lead) + line, c: tone, bg }]);
    rows.push([]);
    const total = this.mode.seconds;
    const barW = Math.max(10, Math.min(60, width - 8));
    if (total) {
      const frac = Math.max(0, Math.min(1, 1 - this.shown / total));
      const fill = Math.round(barW * frac);
      rows.push([{ t: ' '.repeat(Math.max(0, Math.floor((width - barW) / 2))), bg }, { t: '█'.repeat(fill), c: tone, bg }, { t: '░'.repeat(barW - fill), c: p.border, bg }]);
    }
    rows.push([]);
    const status = this.done ? `${this.mode.name} is over. Press Space for another round.` : this.running ? 'Running. Press Space to pause.' : this.shown === (total ?? 0) || (total === null && this.shown === 0) ? 'Press Space to start.' : 'Paused. Press Space to go on.';
    rows.push([{ t: ' '.repeat(Math.max(0, Math.floor((width - status.length) / 2))) + status, c: this.done ? p.success : p.muted, bg }]);
    if (this.sessions) rows.push([{ t: ' '.repeat(Math.max(0, Math.floor((width - 22) / 2))) + `Focus rounds done: ${this.sessions}`, c: p.muted, bg }]);
    while (rows.length < height) rows.push([]);
    return rows.slice(0, height);
  }
}
