import type { Controller } from './controller.js';
import type { Store } from './store.js';

export interface Session {
  store: Store;
  controller: Controller;
  close: () => void;
}

/** The open shell tabs. Each tab has its own engine, folder, history position and output. */
export class Tabs {
  sessions: Session[] = [];
  active = 0;
  version = 0;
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
    this.sessions.splice(at, 1);
    if (this.active > at || this.active >= this.sessions.length) this.active = Math.max(0, this.active - 1);
    this.bump();
    return this.sessions.length;
  }

  go(index: number): void {
    if (index < 0 || index >= this.sessions.length) return;
    this.active = index;
    this.bump();
  }

  step(by: number): void {
    const n = this.sessions.length;
    if (n > 1) this.go((this.active + by + n) % n);
  }
}
