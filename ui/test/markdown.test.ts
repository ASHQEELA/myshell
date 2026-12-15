import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { inline, renderMarkdown, wrapChars } from '../src/apps/mdrender.js';
import { CodeApp } from '../src/apps/code.js';
import { PALETTES } from '../src/theme.js';
import type { AppHost } from '../src/apps/base.js';

const p = PALETTES.default!;
const plain = (rows: Array<Array<{ t: string }>>): string[] => rows.map((r) => r.map((g) => g.t).join(''));
const md = (src: string, w = 40): string[] => plain(renderMarkdown(src.split('\n'), p, w).rows);

describe('inline markdown', () => {
  const text = (s: string): string => inline(s, p, p.panelBg).map((c) => c.ch).join('');
  it('drops the marks and keeps the words', () => {
    expect(text('a **bold** and *soft* and `code`')).toBe('a bold and soft and code');
    expect(text('~~gone~~')).toBe('gone');
  });
  it('shows links and images in words', () => {
    expect(text('see [docs](http://x.io/a)')).toBe('see docs (http://x.io/a)');
    expect(text('![logo](a.png)')).toBe('[image: logo]');
  });
  it('leaves snake_case and unmatched marks alone', () => {
    expect(text('my_var_name and 2 * 3')).toBe('my_var_name and 2 * 3');
  });
  it('styles bold and code', () => {
    const c = inline('**b** `c`', p, p.panelBg);
    expect(c[0]!.st.b).toBe(true);
    expect(c.at(-1)!.st.bg).toBe(p.selectBg);
  });
  it('removes the backslash from escapes', () => {
    expect(text('1 \\* 2')).toBe('1 * 2');
  });
});

describe('wrapChars', () => {
  it('breaks at spaces', () => {
    const lines = wrapChars(inline('one two three four', p, p.panelBg), 9).map((l) => l.map((c) => c.ch).join(''));
    expect(lines).toEqual(['one two', 'three', 'four']);
  });
  it('cuts a word longer than the line', () => {
    const lines = wrapChars(inline('abcdefghij', p, p.panelBg), 4).map((l) => l.map((c) => c.ch).join(''));
    expect(lines).toEqual(['abcd', 'efgh', 'ij']);
  });
});

describe('renderMarkdown', () => {
  it('draws headings with a rule', () => {
    const r = md('# Title\n\ntext');
    expect(r[0]).toBe('Title');
    expect(r[1]).toBe('═════');
    expect(r).toContain('text');
  });
  it('draws lists, numbers and tasks', () => {
    const r = md('- one\n  - nested\n1. first\n- [x] done\n- [ ] todo');
    expect(r).toEqual(['• one', '  ◦ nested', '1. first', '• ☑ done', '• ☐ todo']);
  });
  it('wraps a list item under its text', () => {
    const r = md('- aaaa bbbb cccc dddd', 14);
    expect(r).toEqual(['• aaaa bbbb', '  cccc dddd']);
  });
  it('draws quotes, rules and code blocks', () => {
    const r = md('> wise words\n\n---\n\n```py\nprint(1)\n```');
    expect(r[0]).toBe('│ wise words');
    expect(r[2]).toBe('─'.repeat(40));
    expect(r.some((l) => l.includes(' py '))).toBe(true);
    expect(r.some((l) => l.includes('print(1)'))).toBe(true);
    expect(r.join('\n')).not.toContain('```');
  });
  it('draws a table with aligned columns', () => {
    const r = md('| Name | Qty |\n|---|---:|\n| apple | 3 |\n| fig | 12 |');
    expect(r[0]).toBe('Name  │ Qty');
    expect(r[1]).toBe('──────┼────');
    expect(r[2]).toBe('apple │ 3  ');
    expect(r[3]).toBe('fig   │ 12 ');
  });
  it('joins paragraph lines and splits on a blank line', () => {
    expect(md('one\ntwo\n\nthree')).toEqual(['one two', '', 'three']);
  });
  it('maps each source line to a rendered row', () => {
    const { lineRow } = renderMarkdown('# A\n\npara\nmore\n\n- x'.split('\n'), p, 30);
    expect(lineRow[0]).toBe(0);
    expect(lineRow[2]).toBe(lineRow[3]);
    expect(lineRow[5]).toBeGreaterThan(lineRow[2]!);
    expect(lineRow).toHaveLength(6);
  });
  it('copes with an empty file and an open fence', () => {
    expect(md('')).toEqual([]);
    expect(md('```\ncode')).toEqual(['  code'.replace('  ', ' ') + ' ']);
  });
});

let dir = '';
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'mmd-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const host = (): AppHost => ({ engine: {} as never, cwd: () => dir, say: () => undefined, changed: () => undefined });

describe('the preview in the code editor', () => {
  it('toggles with Ctrl+P on a markdown file and draws two panes', () => {
    writeFileSync(join(dir, 'a.md'), '# Hello\n\nsome **bold** text\n');
    const app = new CodeApp(host(), 'a.md');
    app.key({ input: 'p', ctrl: true } as never);
    expect(app.preview).toBe(true);
    const shown = plain(app.rows(p, 80, 10));
    expect(shown[0]).toContain('# Hello');
    expect(shown[0]).toContain('│');
    expect(shown[0]!.split('│')[1]).toContain('Hello');
    expect(shown.join('\n')).toContain('some bold text');
    app.key({ input: 'p', ctrl: true } as never);
    expect(app.preview).toBe(false);
  });
  it('refuses on other files', () => {
    writeFileSync(join(dir, 'a.py'), 'x = 1\n');
    const app = new CodeApp(host(), 'a.py');
    app.key({ input: 'p', ctrl: true } as never);
    expect(app.preview).toBe(false);
  });
  it('follows edits', () => {
    writeFileSync(join(dir, 'a.md'), 'plain\n');
    const app = new CodeApp(host(), 'a.md');
    app.key({ input: 'p', ctrl: true } as never);
    app.key({ input: '!' } as never);
    expect(plain(app.rows(p, 80, 6)).join('\n')).toContain('!plain');
  });
});
