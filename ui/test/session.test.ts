import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { liveFolders, loadSession, saveSession, SessionSaver } from '../src/session.js';

let dir = '';
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'msess-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('session file', () => {
  it('saves and loads tabs, widths, the open tab and the mouse switch', () => {
    const f = join(dir, 'session.json');
    saveSession({ tabs: [{ cwd: dir, width: 14 }, { cwd: '/x', width: 0 }], active: 1, mouse: false }, f);
    expect(loadSession(f)).toEqual({ tabs: [{ cwd: dir, width: 14 }, { cwd: '/x', width: 0 }], active: 1, mouse: false });
  });
  it('gives null for a missing, damaged or empty file', () => {
    const f = join(dir, 'session.json');
    expect(loadSession(f)).toBeNull();
    writeFileSync(f, '{nope');
    expect(loadSession(f)).toBeNull();
    writeFileSync(f, JSON.stringify({ tabs: [] }));
    expect(loadSession(f)).toBeNull();
  });
  it('cleans odd values', () => {
    const f = join(dir, 'session.json');
    writeFileSync(f, JSON.stringify({ tabs: [{ cwd: 'a', width: -3 }, { cwd: 5 }, { cwd: 'b', width: 'x' }], active: 99 }));
    const s = loadSession(f)!;
    expect(s.tabs).toEqual([{ cwd: 'a', width: 0 }, { cwd: 'b', width: 0 }]);
    expect(s.active).toBe(1);
    expect(s.mouse).toBe(true);
  });
  it('keeps a valid split and drops a bad one', () => {
    const f = join(dir, 'session.json');
    const base = { tabs: [{ cwd: 'a' }, { cwd: 'b' }, { cwd: 'c' }], active: 0 };
    writeFileSync(f, JSON.stringify({ ...base, split: [0, 2] }));
    expect(loadSession(f)!.split).toEqual([0, 2]);
    for (const bad of [[0, 0], [0, 9], [-1, 1], 'x', [1]]) {
      writeFileSync(f, JSON.stringify({ ...base, split: bad }));
      expect(loadSession(f)!.split).toBeUndefined();
    }
  });
  it('blanks a folder that is gone', () => {
    const s = liveFolders({ tabs: [{ cwd: dir, width: 0 }, { cwd: join(dir, 'gone'), width: 9 }], active: 0, mouse: true });
    expect(s.tabs.map((t) => t.cwd)).toEqual([dir, '']);
    expect(s.tabs[1]!.width).toBe(9);
  });
  it('writes only when the session changed', () => {
    const f = join(dir, 'session.json');
    let n = 0;
    const saver = new SessionSaver(() => ({ tabs: [{ cwd: dir, width: n }], active: 0, mouse: true }), f, 5);
    saver.flush();
    const first = readFileSync(f, 'utf8');
    writeFileSync(f, 'marker');
    saver.flush();
    expect(readFileSync(f, 'utf8')).toBe('marker'); // same session, no write
    n = 7;
    saver.flush();
    expect(readFileSync(f, 'utf8')).not.toBe(first);
    expect(loadSession(f)!.tabs[0]!.width).toBe(7);
  });
  it('keeps the last file when there are no tabs', () => {
    const f = join(dir, 'session.json');
    new SessionSaver(() => null, f).flush();
    expect(loadSession(f)).toBeNull();
  });
});
