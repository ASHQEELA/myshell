import type { EngineLike } from '../engine.js';
import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import type { Row } from '../text.js';
import type { Tone } from '../store.js';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

export type AppKind = 'draw' | 'code' | 'mail' | 'http' | 'notes' | 'json' | 'play' | 'calc' | 'timer' | 'welcome' | 'disk' | 'live' | 'git' | 'sim' | 'db' | 'tasks' | 'docker' | 'diff' | 'serve';

/** What a program gets from the screen. */
export interface AppHost {
  engine: EngineLike;
  cwd: () => string;
  say: (text: string, tone?: Tone) => void;
  /** Ask the screen to draw again after the program changed something. */
  changed: () => void;
  copy?: (text: string) => void;
}

/** A full-screen program. The screen draws its rows inside a frame and forwards keys and the mouse. */
export interface App {
  kind: AppKind;
  title(): string;
  /** Text at the right end of the frame's top edge. */
  hint(): string;
  /** Key hints for the footer, as [key, what it does]. */
  keys(): Array<[string, string]>;
  /** Returns true when the program wants to close. */
  key(ev: KeyEvent): boolean;
  /** Coordinates are zero based inside the frame. release is true when the button comes up. */
  mouse(x: number, y: number, button: number, release: boolean): void;
  fkey?(n: number): void;
  rows(p: Palette, width: number, height: number): Row[];
  dispose?(): void;
}

export function resolvePath(cwd: string, p: string): string {
  const t = p.trim();
  const home = homedir();
  const expanded = t === '~' ? home : t.startsWith('~/') || t.startsWith('~\\') ? home + t.slice(1) : t;
  return resolve(cwd, expanded);
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
