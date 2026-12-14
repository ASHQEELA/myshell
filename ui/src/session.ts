import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/** What myshell remembers between runs: the open tabs, their widths, the open tab and the mouse switch. */
export interface SavedSession {
  tabs: Array<{ cwd: string; width: number; name?: string }>;
  active: number;
  mouse: boolean;
  /** Indexes of the two tabs shown side by side, or absent. */
  split?: [number, number];
}

export const sessionFile = (): string => join(process.env.MYSHELL_HOME || join(homedir(), '.myshell'), 'session.json');

/** Read the saved session. A missing or damaged file gives null, so the shell starts as if new. */
export function loadSession(file = sessionFile()): SavedSession | null {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<SavedSession>;
    if (!Array.isArray(raw.tabs)) return null;
    const tabs = raw.tabs
      .filter((t): t is { cwd: string; width: number; name?: string } => !!t && typeof t.cwd === 'string')
      .slice(0, 12)
      .map((t) => ({ cwd: t.cwd, width: Number.isFinite(t.width) ? Math.max(0, Math.floor(t.width)) : 0, ...(typeof t.name === 'string' && t.name.trim() ? { name: t.name.trim().slice(0, 30) } : {}) }));
    if (tabs.length === 0) return null;
    const active = Number.isInteger(raw.active) ? Math.min(Math.max(0, raw.active as number), tabs.length - 1) : 0;
    const sp = raw.split;
    const split = Array.isArray(sp) && sp.length === 2 && sp.every((n) => Number.isInteger(n) && n >= 0 && n < tabs.length) && sp[0] !== sp[1]
      ? ([sp[0], sp[1]] as [number, number]) : undefined;
    return { tabs, active, mouse: raw.mouse !== false, ...(split ? { split } : {}) };
  } catch {
    return null;
  }
}

/** Write the session. Errors are ignored: a read-only home folder must not stop the shell. */
export function saveSession(s: SavedSession, file = sessionFile()): void {
  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    writeFileSync(tmp, JSON.stringify(s, null, 2));
    renameSync(tmp, file);
  } catch {
    /* nothing to do */
  }
}

/** Keep only the saved folders that still exist. */
export function liveFolders(s: SavedSession): SavedSession {
  const ok = (p: string): boolean => {
    try { return existsSync(p) && statSync(p).isDirectory(); } catch { return false; }
  };
  return { ...s, tabs: s.tabs.map((t) => (ok(t.cwd) ? t : { ...t, cwd: '' })) };
}

/** Saves the session when it changes, at most once in a while. */
export class SessionSaver {
  private last = '';
  private timer: NodeJS.Timeout | null = null;
  constructor(private read: () => SavedSession | null, private file = sessionFile(), private delay = 600) {}

  poke(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, this.delay);
    this.timer.unref?.();
  }

  flush(): void {
    const s = this.read();
    if (!s) return;
    const text = JSON.stringify(s);
    if (text === this.last) return;
    this.last = text;
    saveSession(s, this.file);
  }
}
