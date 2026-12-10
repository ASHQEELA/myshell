import { describe, expect, it } from 'vitest';
import { DbApp, colWidths, show } from '../src/apps/dbview.js';
import { TasksApp } from '../src/apps/tasks.js';
import { parseAppLine } from '../src/controller.js';
import type { AppHost } from '../src/apps/base.js';
import { PALETTES } from '../src/theme.js';

const P = PALETTES.default!;
const k = (input = '', more: Record<string, unknown> = {}) => ({ input, ...more }) as never;
const text = (a: { rows: (p: typeof P, w: number, h: number) => Array<Array<{ t: string }>> }, w = 90, h = 16) => a.rows(P, w, h).map((r) => r.map((g) => g.t).join('')).join('\n');
const tick = () => new Promise((r) => setTimeout(r, 20));

function host(answers: Record<string, unknown>, calls: Array<[string, unknown]> = []): AppHost {
  return {
    cwd: () => '/work', say() {}, changed() {},
    engine: {
      async call(m: string, p: unknown) { calls.push([m, p]); const a = answers[m]; if (a instanceof Error) throw a; return (typeof a === 'function' ? (a as (x: unknown) => unknown)(p) : a) as never; },
      async run(line: string, out: (t: string) => void) { calls.push(['run', line]); out('\x1b[32mhello\x1b[0m\nline2'); return { status: 0, cwd: '/work', branch: '', seconds: 0, theme: 'default', exit: null }; },
      close() {}, onExit() {},
    },
  } as unknown as AppHost;
}

const tables = { tables: [
  { name: 'users', kind: 'table', rows: 3, columns: [{ name: 'id', type: 'INTEGER', pk: true }, { name: 'name', type: 'TEXT', pk: false }] },
  { name: 'v', kind: 'view', rows: 3, columns: [{ name: 'name', type: '', pk: false }] },
] };
const result = { columns: ['id', 'name'], rows: [[1, 'ann'], [2, null], [3, 'cy']], more: false };

describe('db program', () => {
  it('opens a file, lists tables and shows the first table', async () => {
    const calls: Array<[string, unknown]> = [];
    const app = new DbApp(host({ db_tables: tables, db_query: result }, calls), '/work/a.db');
    await tick();
    const t = text(app);
    expect(t).toContain('users'); expect(t).toContain('ann'); expect(t).toContain('NULL');
    expect(calls[0]).toEqual(['db_tables', { path: '/work/a.db' }]);
    expect(app.rows(P, 90, 16).length).toBe(16);
  });

  it('moves between tables, runs SQL, shows the schema and exports', async () => {
    const calls: Array<[string, unknown]> = [];
    const app = new DbApp(host({ db_tables: tables, db_query: result, db_export: { rows: 3, path: '/work/o.csv' } }, calls), '/work/a.db');
    await tick();
    app.key(k('', { downArrow: true })); await tick();
    expect(app.sel).toBe(1);
    expect(calls.some((c) => c[0] === 'db_query' && (c[1] as { sql: string }).sql === 'select * from "v"')).toBe(true);
    app.key(k('s')); expect(text(app)).toContain('Column');
    app.key(k('s'));
    app.key(k('/')); for (const c of 'select 1') app.key(k(c)); app.key(k('', { return: true })); await tick();
    expect(app.focus).toBe('data');
    expect(calls.some((c) => JSON.stringify(c[1]).includes('select 1'))).toBe(true);
    app.key(k('', { downArrow: true })); app.key(k('', { rightArrow: true }));
    expect([app.row, app.col]).toEqual([1, 1]);
    app.key(k('e')); app.key(k('', { return: true })); await tick();
    expect(calls.some((c) => c[0] === 'db_export')).toBe(true);
    expect(app.note).toContain('Saved 3 rows');
    expect(app.key(k('', { escape: true }))).toBe(true);
  });

  it('shows an error and helps', async () => {
    const app = new DbApp(host({ db_tables: new Error('x.db: no such file') }), '/work/x.db');
    await tick();
    expect(text(app)).toContain('no such file');
    expect(new DbApp(host({}), '').error).toContain('db FILE');
    expect(show(null)).toBe('NULL'); expect(show('a\nb')).toBe('a b');
    expect(colWidths({ columns: ['id'], rows: [['x'.repeat(80)]], more: false })).toEqual([28]);
  });

  it('opens from the line only with one file word', () => {
    expect(parseAppLine('db a.db')).toEqual({ kind: 'db', args: ['a.db'] });
    expect(parseAppLine('db a.db "select 1"')).toBeNull();
    expect(parseAppLine('db')).toBeNull();
    expect(parseAppLine('tasks')).toEqual({ kind: 'tasks', args: [] });
    expect(parseAppLine('tasks build')).toBeNull();
  });
});

describe('tasks program', () => {
  const list = { tasks: [
    { name: 'build', source: 'make', command: 'make build', info: 'Build it' },
    { name: 'dev', source: 'npm', command: 'npm run dev', info: 'vite' },
  ] };

  it('lists, filters and runs a task with output', async () => {
    const calls: Array<[string, unknown]> = [];
    const app = new TasksApp(host({ tasks_list: list }, calls));
    await tick();
    expect(text(app)).toContain('build'); expect(text(app)).toContain('vite');
    app.key(k('/')); app.key(k('d')); app.key(k('e')); app.key(k('', { return: true }));
    expect(app.shown.map((t) => t.name)).toEqual(['dev']);
    app.key(k('', { return: true })); await tick(); await tick();
    expect(calls.some((c) => c[0] === 'run' && c[1] === 'npm run dev')).toBe(true);
    const t = text(app);
    expect(t).toContain('$ npm run dev'); expect(t).toContain('hello'); expect(t).not.toContain('\x1b');
    expect(app.status).toBe('Done.');
    expect(app.key(k('', { escape: true }))).toBe(false);
    expect(app.out.length).toBe(0);
    expect(app.key(k('', { escape: true }))).toBe(true);
  });

  it('says so when a folder has no tasks', async () => {
    const app = new TasksApp(host({ tasks_list: { tasks: [] } }));
    await tick();
    expect(text(app)).toContain('No Makefile');
  });
});
