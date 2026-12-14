import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fold, lineDiff, parseUnified, sideBySide, type DRow } from '../src/diff/lines.js';
import { DiffApp, type GitRun } from '../src/apps/diffview.js';
import { parseAppLine } from '../src/controller.js';
import { PALETTES } from '../src/theme.js';
import type { AppHost } from '../src/apps/base.js';

const split = (s: string): string[] => s.split('\n');

describe('lineDiff', () => {
  it('finds nothing in equal texts', () => {
    expect(lineDiff(['a', 'b'], ['a', 'b']).every((o) => o.t === 'eq')).toBe(true);
  });
  it('replays to the new text', () => {
    const cases: Array<[string, string]> = [
      ['a\nb\nc\nd', 'a\nx\nc\nd\ne'],
      ['', 'one\ntwo'],
      ['one\ntwo', ''],
      ['a\nb\nc', 'c\nb\na'],
      ['x\ny\nx\ny\nx', 'y\nx\ny'],
    ];
    for (const [a, b] of cases) {
      const A = a ? split(a) : [], B = b ? split(b) : [];
      const ops = lineDiff(A, B);
      const rebuilt: string[] = [];
      for (const o of ops) { if (o.t === 'eq') rebuilt.push(A[o.a] as string); else if (o.t === 'add') rebuilt.push(B[o.b] as string); }
      expect(rebuilt).toEqual(B);
      expect(ops.filter((o) => o.t !== 'add').length).toBe(A.length);
    }
  });
  it('keeps the edit short', () => {
    const A = split('1\n2\n3\n4\n5\n6\n7\n8'), B = split('1\n2\n3\n4\nX\n6\n7\n8');
    expect(lineDiff(A, B).filter((o) => o.t !== 'eq').length).toBe(2);
  });
});

describe('sideBySide', () => {
  it('pairs a removed line with the added one', () => {
    const r = sideBySide(['a', 'b', 'c'], ['a', 'B', 'c'], true);
    expect(r.adds).toBe(1);
    expect(r.dels).toBe(1);
    const chg = r.rows.find((x) => x.kind === 'chg') as DRow;
    expect(chg.l).toEqual({ n: 2, t: 'b' });
    expect(chg.r).toEqual({ n: 2, t: 'B' });
  });
  it('leaves one side empty for a pure add', () => {
    const r = sideBySide(['a'], ['a', 'b'], true);
    const chg = r.rows.find((x) => x.kind === 'chg') as DRow;
    expect(chg.l).toBeUndefined();
    expect(chg.r).toEqual({ n: 2, t: 'b' });
  });
  it('folds long unchanged runs', () => {
    const a = Array.from({ length: 30 }, (_, i) => `l${i}`);
    const b = [...a]; b[15] = 'changed';
    const r = sideBySide(a, b);
    expect(r.rows.filter((x) => x.kind === 'sep')).toHaveLength(2);
    expect(r.rows.length).toBeLessThan(15);
    expect(sideBySide(a, b, true).rows).toHaveLength(30);
  });
  it('fold keeps short runs whole', () => {
    const rows: DRow[] = [{ kind: 'chg' }, ...Array.from({ length: 5 }, (_, i): DRow => ({ kind: 'ctx', l: { n: i, t: '' }, r: { n: i, t: '' } })), { kind: 'chg' }];
    expect(fold(rows, 3)).toHaveLength(7);
  });
  it('shows tabs as spaces and control characters as dots', () => {
    const r = sideBySide(['\tx'], ['\u0001y'], true);
    const chg = r.rows[0] as DRow;
    expect(chg.l!.t).toBe('    x');
    expect(chg.r!.t).toBe('·y');
  });
});

const UNIFIED = `diff --git a/src/a.ts b/src/a.ts
index 111..222 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,4 +1,5 @@ function top
 one
-two
+TWO
+two and a half
 three
 four
diff --git a/new.txt b/new.txt
new file mode 100644
--- /dev/null
+++ b/new.txt
@@ -0,0 +1,2 @@
+hello
+world
diff --git a/img.png b/img.png
Binary files a/img.png and b/img.png differ
`;

describe('parseUnified', () => {
  const files = parseUnified(UNIFIED);
  it('splits the files and counts the lines', () => {
    expect(files.map((f) => f.name)).toEqual(['src/a.ts', 'new.txt', 'img.png']);
    expect([files[0]!.adds, files[0]!.dels]).toEqual([2, 1]);
    expect([files[1]!.adds, files[1]!.dels]).toEqual([2, 0]);
  });
  it('numbers the lines on both sides', () => {
    const rows = files[0]!.rows;
    expect(rows[0]).toMatchObject({ kind: 'sep' });
    expect(rows[1]).toMatchObject({ kind: 'ctx', l: { n: 1, t: 'one' }, r: { n: 1, t: 'one' } });
    expect(rows[2]).toMatchObject({ kind: 'chg', l: { n: 2, t: 'two' }, r: { n: 2, t: 'TWO' } });
    expect(rows[3]).toMatchObject({ kind: 'chg', r: { n: 3, t: 'two and a half' } });
    expect(rows[3]!.l).toBeUndefined();
    expect(rows[4]).toMatchObject({ kind: 'ctx', l: { n: 3 }, r: { n: 4 } });
  });
  it('notes new and binary files', () => {
    expect(files[1]!.note).toBe('New file');
    expect(files[2]!.note).toBe('Binary file');
  });
});

let dir = '';
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'mdiff-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const host = (): AppHost => ({ engine: {} as never, cwd: () => dir, say: () => undefined, changed: () => undefined });
const wait = async (app: DiffApp): Promise<void> => { for (let i = 0; i < 50 && app.loading; i++) await new Promise((r) => setTimeout(r, 5)); };
const text = (rows: ReturnType<DiffApp['rows']>): string => rows.map((r) => r.map((g) => g.t).join('')).join('\n');

describe('DiffApp', () => {
  it('compares two files side by side', async () => {
    writeFileSync(join(dir, 'a.txt'), 'one\ntwo\nthree\n');
    writeFileSync(join(dir, 'b.txt'), 'one\n2\nthree\n');
    const app = new DiffApp(host(), ['a.txt', 'b.txt']);
    await wait(app);
    const shown = text(app.rows(PALETTES.default!, 80, 10));
    expect(shown).toContain('b.txt');
    expect(shown).toContain('−two');
    expect(shown).toContain('+2');
    expect(app.hint()).toBe('+1 −1');
    expect(app.title()).toContain('a.txt → b.txt');
  });
  it('says so when the files match, and when one is missing', async () => {
    writeFileSync(join(dir, 'a.txt'), 'x\n');
    writeFileSync(join(dir, 'b.txt'), 'x\n');
    const same = new DiffApp(host(), ['a.txt', 'b.txt']);
    await wait(same);
    expect(text(same.rows(PALETTES.default!, 60, 5))).toContain('The files are the same.');
    const gone = new DiffApp(host(), ['a.txt', 'nope.txt']);
    await wait(gone);
    expect(text(gone.rows(PALETTES.default!, 60, 5))).toContain('nope.txt: no such file');
  });
  it('refuses a binary file', async () => {
    writeFileSync(join(dir, 'a.bin'), Buffer.from([1, 0, 2]));
    writeFileSync(join(dir, 'b.txt'), 'x\n');
    const app = new DiffApp(host(), ['a.bin', 'b.txt']);
    await wait(app);
    expect(app.error).toContain('binary');
  });
  it('shows git changes, one file at a time', async () => {
    const calls: string[][] = [];
    const git: GitRun = async (_cwd, args) => {
      calls.push(args);
      if (args[0] === 'rev-parse') return { code: 0, out: 'true\n', err: '' };
      return { code: 0, out: UNIFIED, err: '' };
    };
    const app = new DiffApp(host(), [], git);
    await wait(app);
    expect(calls[1]).toEqual(['diff', '--no-color', '--no-ext-diff', 'HEAD']);
    expect(app.files).toHaveLength(3);
    expect(app.hint()).toBe('file 1/3  +2 −1');
    app.key({ input: ']' } as never);
    expect(app.at).toBe(1);
    app.key({ input: '[' } as never);
    app.key({ input: '[' } as never);
    expect(app.at).toBe(2);
    expect(text(app.rows(PALETTES.default!, 80, 6))).toContain('Binary file');
  });
  it('passes --staged and a revision to git', async () => {
    const calls: string[][] = [];
    const git: GitRun = async (_c, args) => { calls.push(args); return args[0] === 'rev-parse' ? { code: 0, out: 'true', err: '' } : { code: 0, out: '', err: '' }; };
    const a = new DiffApp(host(), ['--staged'], git); await wait(a);
    expect(calls[1]).toEqual(['diff', '--no-color', '--no-ext-diff', '--cached']);
    const b = new DiffApp(host(), ['main'], git); await wait(b);
    expect(calls[3]).toEqual(['diff', '--no-color', '--no-ext-diff', 'main']);
    expect(text(b.rows(PALETTES.default!, 60, 5))).toContain('No changes.');
  });
  it('explains when the folder is not a repository', async () => {
    const git: GitRun = async () => ({ code: 128, out: '', err: 'fatal: not a git repository' });
    const app = new DiffApp(host(), [], git);
    await wait(app);
    expect(app.error).toContain('not a git repository');
  });
  it('scrolls, jumps between changes and closes', async () => {
    const a = Array.from({ length: 60 }, (_, i) => `line ${i}`);
    const b = [...a]; b[10] = 'X'; b[40] = 'Y';
    writeFileSync(join(dir, 'a.txt'), a.join('\n'));
    writeFileSync(join(dir, 'b.txt'), b.join('\n'));
    const app = new DiffApp(host(), ['a.txt', 'b.txt']);
    await wait(app);
    app.key({ input: 'f' } as never);
    expect(app.full).toBe(true);
    app.rows(PALETTES.default!, 80, 11);
    app.key({ input: 'n' } as never);
    expect(app.scroll).toBe(10);
    app.key({ input: 'n' } as never);
    expect(app.scroll).toBe(40);
    app.key({ input: 'p' } as never);
    expect(app.scroll).toBe(10);
    app.key({ input: 'G' } as never);
    expect(app.scroll).toBe(50);
    app.mouse(0, 0, 64, false);
    expect(app.scroll).toBe(47);
    expect(app.key({ escape: true } as never)).toBe(true);
  });
});

describe('app words', () => {
  it('opens for diffview and dv', () => {
    expect(parseAppLine('diffview a b')).toEqual({ kind: 'diff', args: ['a', 'b'] });
    expect(parseAppLine('dv --staged')).toEqual({ kind: 'diff', args: ['--staged'] });
    expect(parseAppLine('diffview a | cat')).toBeNull();
  });
});
