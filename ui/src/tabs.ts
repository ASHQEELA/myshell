import type { Controller } from './controller.js';
import type { Store } from './store.js';

export interface Session {
  store: Store;
  controller: Controller;
  close: () => void;
}

export function tabLabel(st: { cwd: string }): string {
  const name = st.cwd.split(/[\\/]/).filter(Boolean).pop() ?? '/';
  return name.length > 14 ? name.slice(0, 13) + '…' : name;
}

export const MIN_TAB = 6;
export const MAX_TAB = 40;

/** The open shell tabs. Each tab has its own engine, folder, history position and output. */
export class Tabs {
  sessions: Session[] = [];
  active = 0;
  version = 0;
  /** Names the person gave tabs. A tab with no entry is named after its folder. */
  names = new Map<Session, string>();
  /** Two tabs shown side by side, left then right. The open tab is always one of them. */
  pair: [Session, Session] | null = null;
  /** The tab under the mouse, or -1. */
  hover = -1;
  /** Fixed width of each tab in columns. A tab with no entry is as wide as its label. */
  widths = new Map<Session, number>();
  private listeners = new Set<() => void>();
  private unsubs = new Map<Session, () => void>();

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getVersion = (): number => this.version;

  private bump(): void {
    this.version++;
    for (const fn of [...this.listeners]) fn();
  }

  current(): Session {
    return this.sessions[this.active] as Session;
  }

  add(s: Session): void {
    this.sessions.push(s);
    this.unsubs.set(s, s.store.subscribe(() => this.bump())); // any tab changing redraws the screen
    this.active = this.sessions.length - 1;
    this.bump();
  }

  /** Remove a tab and return how many are left. */
  remove(s: Session): number {
    const at = this.sessions.indexOf(s);
    if (at < 0) return this.sessions.length;
    this.unsubs.get(s)?.();
    this.unsubs.delete(s);
    this.widths.delete(s);
    this.names.delete(s);
    if (this.pair?.includes(s)) this.pair = null;
    this.sessions.splice(at, 1);
    if (this.active > at || this.active >= this.sessions.length) this.active = Math.max(0, this.active - 1);
    this.bump();
    return this.sessions.length;
  }

  widthOf(index: number): number {
    const s = this.sessions[index];
    return s ? this.widths.get(s) ?? 0 : 0;
  }

  /** Set the width of one tab. 0 goes back to fitting the label. */
  setWidth(index: number, width: number): void {
    const s = this.sessions[index];
    if (!s) return;
    if (width <= 0) this.widths.delete(s);
    else this.widths.set(s, Math.max(MIN_TAB, Math.min(MAX_TAB, Math.round(width))));
    this.bump();
  }

  /** Make the open tab wider or narrower by some columns. `from` is its width now when it fits its label. */
  resize(by: number, from: number): void {
    const cur = this.widthOf(this.active) || from;
    this.setWidth(this.active, cur + by);
  }

  setHover(index: number): void {
    if (index === this.hover) return;
    this.hover = index;
    this.bump();
  }

  labelOf(index: number): string {
    const s = this.sessions[index];
    return s ? this.names.get(s) ?? tabLabel(s.store.get()) : '';
  }

  /** Name the tab at an index. An empty name goes back to the folder name. */
  rename(index: number, name: string): void {
    const s = this.sessions[index];
    if (!s) return;
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, 30);
    if (clean) this.names.set(s, clean);
    else this.names.delete(s);
    this.bump();
  }

  /** Drag a tab to a new place. The tab you moved stays the open one. */
  moveTo(from: number, to: number): void {
    const n = this.sessions.length;
    if (from === to || from < 0 || to < 0 || from >= n || to >= n) return;
    const open = this.sessions[this.active];
    const [s] = this.sessions.splice(from, 1);
    this.sessions.splice(to, 0, s as Session);
    this.active = Math.max(0, this.sessions.indexOf(open as Session));
    this.bump();
  }

  /** Swap the open tab with its neighbour. */
  move(by: number): void {
    const to = this.active + by;
    if (to < 0 || to >= this.sessions.length) return;
    const [s] = this.sessions.splice(this.active, 1);
    this.sessions.splice(to, 0, s as Session);
    this.active = to;
    this.bump();
  }

  resetWidths(): void {
    this.widths.clear();
    this.bump();
  }

  go(index: number): void {
    if (index < 0 || index >= this.sessions.length) return;
    this.active = index;
    if (this.pair && !this.pair.includes(this.sessions[index] as Session)) this.pair = null; // leaving the pair ends the split
    this.bump();
  }

  /** Show the open tab and another tab side by side. With one tab only, the caller opens a second first. */
  split(other: Session): void {
    const cur = this.current();
    if (other === cur) return;
    this.pair = this.sessions.indexOf(cur) < this.sessions.indexOf(other) ? [cur, other] : [other, cur];
    this.bump();
  }

  unsplit(): void {
    if (!this.pair) return;
    this.pair = null;
    this.bump();
  }

  step(by: number): void {
    if (this.pair) { // in a split, the arrows swap between the two panes
      const other = this.pair[0] === this.current() ? this.pair[1] : this.pair[0];
      this.go(this.sessions.indexOf(other));
      return;
    }
    const n = this.sessions.length;
    if (n > 1) this.go((this.active + by + n) % n);
  }
}
