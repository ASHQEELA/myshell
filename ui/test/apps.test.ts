import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import type { AppHost } from '../src/apps/base.js';
import { Canvas } from './helpers.js';
import { DrawApp, fromPng, toAnsi, toPng, toSvg, toText } from '../src/apps/draw.js';
import { CodeApp, runnerFor } from '../src/apps/code.js';
import { MailApp, addressOf, replyBody } from '../src/apps/mail.js';
import { HttpApp, formatSize, wrapPieces, METHODS } from '../src/apps/http.js';
import { NotesApp, visibleItems } from '../src/apps/notes.js';
import { CalcApp, CalcError, evaluate, formatNumber } from '../src/apps/calc.js';
import { JsonApp, childPath, findMatches, flatten, describe as jdescribe } from '../src/apps/json.js';
import { DiskApp, human, scanFolder, treeSize } from '../src/apps/disk.js';
import { GitApp, parseDiff, parseStatus, type DiffLine, type Hunk } from '../src/apps/git.js';
import { LiveApp, changedLines, levelOf, parseInterval } from '../src/apps/live.js';
import { Game2048, PlayApp, SnakeGame, loadScores } from '../src/apps/play.js';
import { TimerApp, bigDigits, clock, parseDuration } from '../src/apps/timer.js';
import { PAGES, WelcomeApp, pipRows } from '../src/apps/welcome.js';
import { header } from '../src/components/panes.js';
import { TextBuf } from '../src/apps/textbuf.js';
import { decodePng, crc32 } from '../src/apps/png.js';
import { highlightLine, langOf } from '../src/apps/highlight.js';
import { Controller, parseAppLine } from '../src/controller.js';
import { Store } from '../src/store.js';
import { PALETTES } from '../src/theme.js';
import type { EngineLike } from '../src/engine.js';

const P = PALETTES.default!;
const key = (input = '', more: Record<string, unknown> = {}) => ({ input, ...more });

function host(dir: string, calls: Array<[string, unknown]> = [], answers: Record<string, unknown> = {}): AppHost & { said: string[]; ran: string[]; changes: number } {
  const said: string[] = [];
  const ran: string[] = [];
  const h = {
    said, ran, changes: 0,
    cwd: () => dir,
    say: (t: string) => { said.push(t); },
    changed: () => { h.changes += 1; },
    engine: {
      async call(method: string, params: unknown) {
        calls.push([method, params]);
        const a = answers[method];
        if (a instanceof Error) throw a;
        return (typeof a === 'function' ? (a as (p: unknown) => unknown)(params) : a) as never;
      },
      async run(line: string, onOutput: (t: string) => void) { ran.push(line); onOutput('hello\nworld'); return { status: 0, cwd: dir, branch: '', seconds: 0, theme: 'default', exit: null }; },
      close() {}, onExit() {},
    } as EngineLike,
  };
  return h;
}
const tmp = () => mkdtempSync(join(tmpdir(), 'myshell-app-'));
const flush = () => new Promise((r) => setTimeout(r, 5));

describe('crc and png', () => {
  it('matches the known crc of 123456789', () => expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926));
  it('rejects a file that is not a png', () => expect(() => decodePng(Buffer.from('hello world, not a picture at all......'))).toThrow(/not a PNG/));
});

describe('canvas', () => {
  it('draws a line corner to corner', () => {
    const cv = new Canvas(5, 5);
    cv.line(0, 0, 4, 4, 2);
    expect([0, 1, 2, 3, 4].every((i) => cv.get(i, i) === 2)).toBe(true);
    expect(cv.get(4, 0)).toBe(-1);
  });
  it('draws a hollow and a solid box', () => {
    const cv = new Canvas(5, 5);
    cv.rect(0, 0, 4, 4, 3, false);
    expect(cv.get(2, 2)).toBe(-1);
    expect(cv.get(0, 2)).toBe(3);
    cv.rect(1, 1, 3, 3, 4, true);
    expect(cv.get(2, 2)).toBe(4);
  });
  it('fills only the connected area', () => {
    const cv = new Canvas(5, 3);
    cv.line(2, 0, 2, 2, 1);
    cv.fill(0, 0, 5);
    expect(cv.get(1, 2)).toBe(5);
    expect(cv.get(3, 1)).toBe(-1);
  });
  it('round trips through a png', () => {
    const cv = new Canvas(7, 4);
    cv.line(0, 0, 6, 3, 2);
    cv.set(3, 0, 7);
    const back = fromPng(toPng(cv));
    expect([back.width, back.height]).toEqual([7, 4]);
    expect(back.px).toEqual(cv.px);
  });
  it('writes svg, text and ansi', () => {
    const cv = new Canvas(3, 2);
    cv.set(0, 0, 2); cv.set(1, 0, 2);
    expect(toSvg(cv)).toContain('width="20"');
    expect(toText(cv).startsWith('████')).toBe(true);
    expect(toAnsi(cv)).toContain('48;2;229;57;53');
  });
});

describe('draw program', () => {
  it('draws with the keyboard, undoes, and saves a png that opens again', () => {
    const dir = tmp();
    const h = host(dir);
    const app = new DrawApp(h as AppHost, '', { w: 10, h: 6 }, 40, 12);
    app.key(key('l'));
    app.key(key('', { leftArrow: true }));
    app.key(key(' '));
    app.key(key('', { rightArrow: true }));
    app.key(key('', { rightArrow: true }));
    app.key(key(' '));
    expect(app.cv.px.filter((v) => v !== -1).length).toBeGreaterThan(1);
    app.key(key('u'));
    app.tool = 'pen';
    app.key(key(' '));
    app.key(key('s', { ctrl: true }));
    expect(app.prompt?.kind).toBe('save');
    app.prompt!.buf.set('pic.png');
    app.key(key('', { return: true }));
    expect(existsSync(join(dir, 'pic.png'))).toBe(true);
    const again = new DrawApp(h as AppHost, 'pic.png', undefined, 40, 12);
    expect(again.cv.px).toEqual(app.cv.px);
  });
  it('draws with the mouse including a box with a drag and release', () => {
    const app = new DrawApp(host(tmp()) as AppHost, '', { w: 10, h: 6 }, 40, 12);
    app.key(key('r'));
    app.mouse(2, 2, 0, false);   // pixel 1, 0
    app.mouse(8, 4, 32, false);  // drag to pixel 4, 2
    app.mouse(8, 4, 0, true);
    expect(app.cv.get(1, 0)).toBe(2);
    expect(app.cv.get(4, 2)).toBe(2);
    expect(app.cv.get(2, 1)).toBe(-1);
  });
  it('picks a colour from the bar and a tool from the tool bar', () => {
    const app = new DrawApp(host(tmp()) as AppHost, '', { w: 10, h: 6 }, 40, 12);
    app.mouse(1 + 3 * 5 + 1, 1, 0, false);
    expect(app.color).toBe(5);
    app.mouse(2, 0, 0, false);
    expect(app.tool).toBe('pen');
  });
  it('asks twice before leaving with unsaved work', () => {
    const app = new DrawApp(host(tmp()) as AppHost, '', { w: 10, h: 6 }, 40, 12);
    app.key(key(' '));
    expect(app.key(key('', { escape: true }))).toBe(false);
    expect(app.key(key('', { escape: true }))).toBe(true);
  });
  it('draws rows that fit the area', () => {
    const app = new DrawApp(host(tmp()) as AppHost, '', undefined, 40, 12);
    const rows = app.rows(P, 38, 10);
    expect(rows).toHaveLength(10);
  });
});

describe('text buffer', () => {
  it('inserts text with line breaks and joins lines with backspace', () => {
    const b = new TextBuf('');
    b.insert('ab\ncd');
    expect(b.lines).toEqual(['ab', 'cd']);
    b.home(); b.backspace();
    expect(b.lines).toEqual(['abcd']);
    expect(b.cx).toBe(2);
  });
  it('keeps one line in a field', () => {
    const b = new TextBuf('', false);
    b.insert('a\nb');
    expect(b.lines).toEqual(['a b']);
  });
  it('finds the next match and wraps', () => {
    const b = new TextBuf('one\ntwo\nthree two');
    expect(b.find('two')).toBe(true);
    expect([b.cy, b.cx]).toEqual([1, 0]);
    expect(b.find('two')).toBe(true);
    expect([b.cy, b.cx]).toEqual([2, 6]);
    expect(b.find('two')).toBe(true);
    expect([b.cy, b.cx]).toEqual([1, 0]);
    expect(b.find('nope')).toBe(false);
  });
});

describe('highlighting', () => {
  it('knows languages by name', () => {
    expect(langOf('a/b.py')).toBe('python');
    expect(langOf('x.tsx')).toBe('js');
    expect(langOf('Makefile')).toBe('plain');
  });
  it('marks python keywords, strings, numbers and comments', () => {
    const { pieces } = highlightLine('python', 'def f(x): return "a#b" + 42  # done');
    const kinds = Object.fromEntries(pieces.map((p) => [p.t.trim(), p.k]));
    expect(kinds['def']).toBe('kw');
    expect(kinds['f']).toBe('fn');
    expect(kinds['"a#b"']).toBe('str');
    expect(kinds['42']).toBe('num');
    expect(kinds['# done']).toBe('com');
  });
  it('carries a triple quoted string to the next line', () => {
    const first = highlightLine('python', 'x = """start');
    expect(first.carry).toBe('"""');
    const second = highlightLine('python', 'middle """ + y', first.carry);
    expect(second.carry).toBe('');
    expect(second.pieces[0]).toEqual({ t: 'middle """', k: 'str' });
  });
  it('carries a block comment', () => {
    expect(highlightLine('js', 'a /* open').carry).toBe('/*');
    expect(highlightLine('js', 'close */ b', '/*').carry).toBe('');
  });
});

describe('code program', () => {
  it('types, indents after a colon, saves and undoes', () => {
    const dir = tmp();
    const app = new CodeApp(host(dir) as AppHost, 'a.py');
    for (const ch of 'def f():') app.key(key(ch));
    app.key(key('', { return: true }));
    expect(app.buf.line).toBe('    ');
    for (const ch of 'pass') app.key(key(ch));
    app.key(key('s', { ctrl: true }));
    expect(readFileSync(join(dir, 'a.py'), 'utf8')).toBe('def f():\n    pass\n');
    app.key(key('z', { ctrl: true }));
    expect(app.buf.line).toBe('    pas');
  });
  it('opens a file, finds text, goes to a line and deletes a line', () => {
    const dir = tmp();
    writeFileSync(join(dir, 'n.txt'), 'one\ntwo\nthree\n');
    const app = new CodeApp(host(dir) as AppHost, 'n.txt');
    app.key(key('f', { ctrl: true }));
    app.prompt!.buf.set('three');
    app.key(key('', { return: true }));
    expect(app.buf.cy).toBe(2);
    app.key(key('g', { ctrl: true }));
    app.prompt!.buf.set('1');
    app.key(key('', { return: true }));
    expect(app.buf.cy).toBe(0);
    app.key(key('d', { ctrl: true }));
    expect(app.buf.lines).toEqual(['two', 'three', '']);
  });
  it('runs a saved file through the engine and shows the output', async () => {
    const dir = tmp();
    const h = host(dir);
    const app = new CodeApp(h as AppHost, 'job.py');
    for (const ch of 'print(1)') app.key(key(ch));
    app.key(key('r', { ctrl: true }));
    await flush();
    expect(readFileSync(join(dir, 'job.py'), 'utf8')).toBe('print(1)\n');
    expect(h.ran[0]).toMatch(/^python3? "?.*job\.py"?$/);
    expect(app.out).toEqual(['hello', 'world']);
    expect(app.exit).toBe(0);
    expect(app.rows(P, 60, 20).length).toBe(20);
  });
  it('picks a runner by extension', () => {
    expect(runnerFor('/x/a.py', 'linux')).toBe('python3 /x/a.py');
    expect(runnerFor('C:\\x\\a.py', 'win32')).toContain('python ');
    expect(runnerFor('/x/a.js', 'linux')).toBe('node /x/a.js');
    expect(runnerFor('/x/a.txt', 'linux')).toBeNull();
  });
  it('asks twice before leaving unsaved work', () => {
    const app = new CodeApp(host(tmp()) as AppHost, 'a.py');
    app.key(key('x'));
    expect(app.key(key('', { escape: true }))).toBe(false);
    expect(app.key(key('', { escape: true }))).toBe(true);
  });
  it('places the cursor with a click', () => {
    const dir = tmp();
    writeFileSync(join(dir, 't.txt'), 'hello\nworld\n');
    const app = new CodeApp(host(dir) as AppHost, 't.txt');
    app.rows(P, 40, 10);
    app.mouse(5, 1, 0, false);
    expect([app.buf.cy, app.buf.cx]).toEqual([1, 1]);
  });
});

const CONFIG = { address: 'me@gmail.com', name: 'Me', username: 'me@gmail.com', smtp_host: 'smtp.gmail.com', smtp_port: 465, smtp_security: 'ssl', imap_host: 'imap.gmail.com', imap_port: 993, configured: true, note: '' };
const ITEMS = [{ uid: '9', from: 'Ann', address: 'ann@example.com', subject: 'Plan', date: 'Dec 01 10:00', unread: true }, { uid: '8', from: 'Bo', address: 'bo@example.com', subject: 'Lunch', date: 'Nov 30 09:00', unread: false }];
const MESSAGE = { uid: '9', from: 'Ann <ann@example.com>', to: 'me@gmail.com', cc: '', subject: 'Plan', date: 'Mon, 01 Dec 2025', message_id: '<m1@x>', reply_to: 'Ann <ann@example.com>', body: 'See you at nine.\nBring notes.', attachments: ['plan.pdf'] };

describe('mail program', () => {
  it('loads the inbox, reads a message and replies', async () => {
    const calls: Array<[string, unknown]> = [];
    const h = host(tmp(), calls, { mail_config: CONFIG, mail_inbox: { items: ITEMS, folder: 'INBOX' }, mail_read: MESSAGE, mail_send: { ok: true, to: ['ann@example.com'] } });
    const app = new MailApp(h as AppHost);
    await flush();
    expect(app.items).toHaveLength(2);
    app.key(key('', { return: true }));
    await flush();
    expect(app.msg?.subject).toBe('Plan');
    const shown = app.rows(P, 100, 20).map((r) => r.map((g) => g.t).join('')).join('\n');
    expect(shown).toContain('See you at nine.');
    expect(app.items[0]?.unread).toBe(false);
    app.key(key('', { escape: true }));
    app.key(key('r'));
    expect(app.mode).toBe('compose');
    expect(app.fields[0]?.buf.text()).toBe('ann@example.com');
    expect(app.fields[2]?.buf.text()).toBe('Re: Plan');
    expect(app.body.text()).toContain('> See you at nine.');
    app.body.insert('Yes.');
    app.key(key('s', { ctrl: true }));
    await flush();
    const send = calls.find(([m]) => m === 'mail_send')![1] as Record<string, unknown>;
    expect(send.to).toBe('ann@example.com');
    expect(send.reply_to_id).toBe('<m1@x>');
    expect(app.mode).toBe('inbox');
    expect(app.rows(P, 100, 20).length).toBe(20);
    expect(app.rows(P, 70, 20).length).toBe(20);
  });
  it('opens the account form when nothing is set up and saves it', async () => {
    const calls: Array<[string, unknown]> = [];
    const h = host(tmp(), calls, {
      mail_config: (p: { address?: string }) => ({ ...CONFIG, address: '', configured: false, smtp_host: '', imap_host: '', preset: p.address ? { smtp_host: 'smtp.gmail.com', imap_host: 'imap.gmail.com', smtp_port: 465, imap_port: 993 } : undefined }),
      mail_setup: CONFIG, mail_inbox: { items: [], folder: 'INBOX' },
    });
    const app = new MailApp(h as AppHost);
    await flush();
    expect(app.mode).toBe('setup');
    for (const ch of 'me@gmail.com') app.key(key(ch));
    app.key(key('', { tab: true }));
    await flush();
    expect(app.fields.find((f) => f.key === 'smtp_host')?.buf.text()).toBe('smtp.gmail.com');
    app.key(key('', { tab: true }));
    for (const ch of 'secret') app.key(key(ch));
    app.key(key('s', { ctrl: true }));
    await flush();
    const setup = calls.find(([m]) => m === 'mail_setup')![1] as { values: Record<string, unknown>; password: string; test: boolean };
    expect(setup.password).toBe('secret');
    expect(setup.values.address).toBe('me@gmail.com');
    expect(setup.test).toBe(true);
    expect(app.mode).toBe('inbox');
  });
  it('shows a server error in the status row', async () => {
    const h = host(tmp(), [], { mail_config: CONFIG, mail_inbox: new Error('The server refused the sign in.') });
    const app = new MailApp(h as AppHost);
    await flush();
    expect(app.error).toContain('refused');
    expect(app.rows(P, 80, 10).at(-1)?.[0]?.t).toContain('refused');
  });
  it('refuses to send without an address', async () => {
    const calls: Array<[string, unknown]> = [];
    const app = new MailApp(host(tmp(), calls, { mail_config: CONFIG, mail_inbox: { items: [], folder: 'INBOX' } }) as AppHost);
    await flush();
    app.key(key('c'));
    app.key(key('s', { ctrl: true }));
    await flush();
    expect(app.error).toContain('address');
    expect(calls.some(([m]) => m === 'mail_send')).toBe(false);
  });
  it('helpers', () => {
    expect(addressOf('Ann <ann@example.com>')).toBe('ann@example.com');
    expect(addressOf('ann@example.com')).toBe('ann@example.com');
    expect(replyBody({ ...MESSAGE, body: 'a\nb' } as never)).toBe('\n\nOn Mon, 01 Dec 2025, Ann <ann@example.com> wrote:\n> a\n> b');
  });
});

describe('opening programs from the command line', () => {
  it('reads the command', () => {
    expect(parseAppLine('draw')).toEqual({ kind: 'draw', args: [] });
    expect(parseAppLine('draw "my art.png" 30x20')).toEqual({ kind: 'draw', args: ['my art.png', '30x20'] });
    expect(parseAppLine('code a.py')).toEqual({ kind: 'code', args: ['a.py'] });
    expect(parseAppLine('mail')).toEqual({ kind: 'mail', args: [] });
    expect(parseAppLine('mail send bob@example.com -m hi')).toBeNull();
    expect(parseAppLine('code a.py | cat')).toBeNull();
    expect(parseAppLine('codex')).toBeNull();
  });
  it('opens, routes keys, and closes', async () => {
    const engine = host(tmp()).engine;
    const store = new Store();
    const c = new Controller(store, { engine: { ...engine, call: async (m: string) => (m === 'hello' ? { protocol: 1, version: '1', cwd: tmp(), branch: '', theme: 'default', platform: 'linux', home: '/h', status: 0, history: [] } : m === 'files' ? { cwd: '/', entries: [] } : m === 'procs' ? { procs: [], hasCpu: false, jobs: [] } : m === 'sched' ? { cron: [], at: [], log: [], notices: [] } : {}) as never } as EngineLike, columns: () => 100, rows: () => 30, quit: () => undefined, runInTerminal: async () => 0 });
    await c.init();
    await c.submit('code z.py');
    expect(store.get().app).toBe('code');
    const { handleKey } = await import('../src/keys.js');
    handleKey(c, store.get(), { input: 'x' });
    expect((c.app as CodeApp).buf.text()).toBe('x');
    handleKey(c, store.get(), { input: '', escape: true });
    handleKey(c, store.get(), { input: '', escape: true });
    expect(store.get().app).toBeNull();
    await c.submit('draw');
    expect(store.get().app).toBe('draw');
    await c.mouse(10, 8, 0, false);
    expect((c.app as DrawApp).dirty).toBe(true);
  });
});


const txt = (rows: Array<Array<{ t: string }>>) => rows.map((r) => r.map((g) => g.t).join('')).join('\n');
const REPLY = { status: 200, reason: 'OK', url: 'https://a.test/x', redirected: false, headers: [['Content-Type', 'application/json']], body: '{\n  "name": "ada",\n  "n": 3\n}', json: true, binary: false, size: 28, ms: 12, truncated: false, type: 'application/json', method: 'GET' };

describe('http program', () => {
  it('formats sizes and wraps coloured pieces', () => {
    expect([formatSize(12), formatSize(2048), formatSize(3 * 1024 * 1024)]).toEqual(['12 B', '2.0 KB', '3.0 MB']);
    const rows = wrapPieces([{ t: 'abcdef', k: 'str' }, { t: 'gh', k: 'num' }], 3);
    expect(rows.map((r) => r.map((x) => x.t).join(''))).toEqual(['abc', 'def', 'gh']);
  });
  it('sends the request that is on the screen', async () => {
    const calls: Array<[string, unknown]> = [];
    const h = host(tmp(), calls, { http_saved: { items: [] }, http_send: REPLY });
    const app = new HttpApp(h as AppHost);
    for (const ch of 'a.test/x') app.key(key(ch));
    app.key(key('', { tab: true }));            // headers
    for (const ch of 'X-A: 1') app.key(key(ch));
    app.key(key('', { tab: true }));            // body
    for (const ch of '{"k":1}') app.key(key(ch));
    app.key(key('r', { ctrl: true }));
    await flush();
    expect(calls.find((c) => c[0] === 'http_send')![1]).toEqual({ method: 'GET', url: 'a.test/x', headers: 'X-A: 1', body: '{"k":1}' });
    expect(app.reply?.status).toBe(200);
    const shown = txt(app.rows(P, 80, 30));
    expect(shown).toContain('200 OK');
    expect(shown).toContain('"name"');
    expect(app.rows(P, 80, 30).length).toBe(30);
  });
  it('changes the method with the keys and Enter in the address sends', async () => {
    const calls: Array<[string, unknown]> = [];
    const app = new HttpApp(host(tmp(), calls, { http_saved: { items: [] }, http_send: REPLY }) as AppHost);
    app.key(key('', { tab: true, shift: true }));   // to the method
    expect(app.focus).toBe('method');
    app.key(key('', { rightArrow: true }));
    app.key(key('d'));
    expect(app.method).toBe('DELETE');
    app.key(key('', { tab: true }));
    for (const ch of 'x.test') app.key(key(ch));
    app.key(key('', { return: true }));
    await flush();
    expect((calls.find((c) => c[0] === 'http_send')![1] as { method: string }).method).toBe('DELETE');
    expect(METHODS).toContain('PATCH');
  });
  it('shows a failure in the status row and keeps the request', async () => {
    const app = new HttpApp(host(tmp(), [], { http_saved: { items: [] }, http_send: new Error('The connection was refused.') }) as AppHost);
    for (const ch of 'localhost:1') app.key(key(ch));
    app.key(key('', { return: true }));
    await flush();
    const rows = app.rows(P, 80, 20);
    expect(txt([rows[rows.length - 1]!])).toContain('refused');
    expect(app.url.text()).toBe('localhost:1');
  });
  it('switches to the headers and scrolls a long reply', async () => {
    const long = Array.from({ length: 60 }, (_, i) => `line ${i}`).join('\n');
    const app = new HttpApp(host(tmp(), [], { http_saved: { items: [] }, http_send: { ...REPLY, json: false, type: 'text/plain', body: long } }) as AppHost);
    for (const ch of 'a.test') app.key(key(ch));
    app.key(key('', { return: true }));
    await flush();
    app.rows(P, 80, 24);
    app.mouse(5, 15, 65, false);
    expect(app.scroll).toBe(3);
    app.key(key('', { pageDown: true }));
    app.key(key('h', { ctrl: true }));
    expect(txt(app.rows(P, 80, 24))).toContain('Content-Type');
    expect(app.scroll).toBe(0);
  });
  it('saves and loads a request', async () => {
    const calls: Array<[string, unknown]> = [];
    const saved = [{ name: 'login', method: 'POST', url: 'a.test/login', headers: 'X: 1', body: '{}' }];
    const app = new HttpApp(host(tmp(), calls, { http_saved: { items: saved }, http_save: { items: saved } }) as AppHost);
    await flush();
    for (const ch of 'a.test/login') app.key(key(ch));
    app.key(key('s', { ctrl: true }));
    for (const ch of 'login') app.key(key(ch));
    app.key(key('', { return: true }));
    await flush();
    expect(calls.find((c) => c[0] === 'http_save')![1]).toMatchObject({ name: 'login', request: { url: 'a.test/login' } });
    app.url.set('');
    app.key(key('o', { ctrl: true }));
    await flush();
    expect(txt(app.rows(P, 80, 12))).toContain('login');
    app.key(key('', { return: true }));
    expect([app.method, app.url.text(), app.headers.text(), app.mode]).toEqual(['POST', 'a.test/login', 'X: 1', 'edit']);
  });
  it('leaves with Esc and is opened by its name', () => {
    expect(new HttpApp(host(tmp(), [], { http_saved: { items: [] } }) as AppHost).key(key('', { escape: true }))).toBe(true);
    expect(parseAppLine('http')).toEqual({ kind: 'http', args: [] });
    expect(parseAppLine('http GET example.com')).toBeNull();
  });
});

const NOTE_ITEMS = [
  { id: 1, kind: 'task', title: 'Buy milk', body: '', done: false, created: '2026-12-01 10:00', updated: '2026-12-01 10:00' },
  { id: 2, kind: 'task', title: 'Pay rent', body: 'before the 5th', done: true, created: '2026-12-01 10:00', updated: '2026-12-02 10:00' },
  { id: 3, kind: 'note', title: 'Thesis ideas', body: 'graph encoder ablation', done: false, created: '2026-12-01 10:00', updated: '2026-12-01 10:00' },
];

describe('notes program', () => {
  it('filters, searches and puts finished tasks last', () => {
    const items = NOTE_ITEMS as never;
    expect(visibleItems(items, 'all', '').map((i) => i.id)).toEqual([1, 3, 2]);
    expect(visibleItems(items, 'open', '').map((i) => i.id)).toEqual([1]);
    expect(visibleItems(items, 'done', '').map((i) => i.id)).toEqual([2]);
    expect(visibleItems(items, 'notes', '').map((i) => i.id)).toEqual([3]);
    expect(visibleItems(items, 'all', 'ABLATION').map((i) => i.id)).toEqual([3]);
  });
  it('lists, ticks and deletes after two presses', async () => {
    const calls: Array<[string, unknown]> = [];
    const h = host(tmp(), calls, {
      notes_list: { items: NOTE_ITEMS },
      notes_update: (p: { id: number; fields: { done: boolean } }) => ({ item: { ...NOTE_ITEMS[p.id - 1], ...p.fields } }),
      notes_delete: (p: { id: number }) => ({ items: NOTE_ITEMS.filter((i) => i.id !== p.id) }),
    });
    const app = new NotesApp(h as AppHost);
    await flush();
    const shown = txt(app.rows(P, 100, 20));
    expect(shown).toContain('Buy milk');
    expect(shown).toContain('Open 1');
    app.key(key(' '));
    await flush();
    expect(calls.find((c) => c[0] === 'notes_update')![1]).toEqual({ id: 1, fields: { done: true } });
    app.key(key('d'));
    expect(calls.some((c) => c[0] === 'notes_delete')).toBe(false);
    app.key(key('d'));
    await flush();
    expect(calls.find((c) => c[0] === 'notes_delete')![1]).toEqual({ id: 3 }); // the ticked task moved to the end, so the next item is under the cursor
    expect(app.items.length).toBe(2);
  });
  it('adds a task from the prompt and a note from the editor', async () => {
    const calls: Array<[string, unknown]> = [];
    const h = host(tmp(), calls, {
      notes_list: { items: [] },
      notes_add: (p: { kind: string; title: string; body?: string }) => ({ item: { id: calls.length, kind: p.kind, title: p.title, body: p.body ?? '', done: false, created: 'now', updated: 'now' } }),
    });
    const app = new NotesApp(h as AppHost);
    await flush();
    expect(txt(app.rows(P, 80, 12))).toContain('Press a to add a task');
    app.key(key('a'));
    for (const ch of 'call Bo') app.key(key(ch));
    app.key(key('', { return: true }));
    await flush();
    expect(app.items.map((i) => i.title)).toEqual(['call Bo']);
    app.key(key('n'));
    for (const ch of 'Plan') app.key(key(ch));
    app.key(key('', { return: true }));
    for (const ch of 'step one') app.key(key(ch));
    app.key(key('s', { ctrl: true }));
    await flush();
    const add = calls.filter((c) => c[0] === 'notes_add').map((c) => c[1]);
    expect(add[1]).toEqual({ kind: 'note', title: 'Plan', body: 'step one' });
    expect(app.mode).toBe('list');
    expect(app.current?.title).toBe('Plan');
  });
  it('searches while typing and clears with Esc', async () => {
    const app = new NotesApp(host(tmp(), [], { notes_list: { items: NOTE_ITEMS } }) as AppHost);
    await flush();
    app.key(key('/'));
    for (const ch of 'rent') app.key(key(ch));
    expect(app.visible.map((i) => i.id)).toEqual([2]);
    app.key(key('', { return: true }));
    expect(app.key(key('', { escape: true }))).toBe(false);
    expect(app.visible.length).toBe(3);
    expect(app.key(key('', { escape: true }))).toBe(true);
  });
  it('asks twice before dropping an edit and keeps the screen height', async () => {
    const app = new NotesApp(host(tmp(), [], { notes_list: { items: NOTE_ITEMS } }) as AppHost);
    await flush();
    app.key(key('e'));
    app.key(key('x'));
    expect(app.key(key('', { escape: true }))).toBe(false);
    expect(app.mode).toBe('edit');
    app.key(key('', { escape: true }));
    expect(app.mode).toBe('list');
    for (const w of [40, 60, 120]) expect(app.rows(P, w, 18).length).toBe(18);
    expect(parseAppLine('notes')).toEqual({ kind: 'notes', args: [] });
    expect(parseAppLine('notes add milk')).toBeNull();
  });
});


describe('calculator', () => {
  it('follows the order of sums', () => {
    expect(evaluate('2 + 3 * 4')).toBe(14);
    expect(evaluate('(2 + 3) * 4')).toBe(20);
    expect(evaluate('2 ^ 3 ^ 2')).toBe(512);
    expect(evaluate('-2 ^ 2')).toBe(-4);
    expect(evaluate('2 * -3')).toBe(-6);
    expect(evaluate('7 // 2')).toBe(3);
    expect(evaluate('-7 % 3')).toBe(2);
    expect(evaluate('sqrt(16) + abs(-2)')).toBe(6);
    expect(evaluate('round(3.14159, 2)')).toBe(3.14);
    expect(evaluate('2 pi' .replace(' pi', ' * pi'))).toBeCloseTo(6.28318, 4);
    expect(evaluate('ans * 2', { ans: 21 })).toBe(42);
  });
  it('explains what went wrong', () => {
    for (const [text, word] of [['1 / 0', 'divide'], ['sqrt(-1)', 'no answer'], ['2 +', 'number'], ['(1 + 2', 'bracket'], ['foo(1)', 'function'], ['x + 1', 'know'], ['2 ^ 99999', 'large'], ['', 'sum'], ['1 2', 'expect']] as const) {
      expect(() => evaluate(text), text).toThrow(CalcError);
      try { evaluate(text); } catch (e) { expect((e as Error).message).toContain(word); }
    }
  });
  it('formats numbers like the command does', () => {
    expect([formatNumber(14), formatNumber(0.1 + 0.2), formatNumber(7 / 2), formatNumber(1 / 3)]).toEqual(['14', '0.3', '3.5', '0.333333333333']);
  });
  it('keeps a history, names and the last answer', () => {
    const copied: string[] = [];
    const h = host(tmp()); (h as AppHost).copy = (t) => { copied.push(t); };
    const app = new CalcApp(h as AppHost);
    const type = (t: string) => { for (const ch of t) app.key(key(ch)); app.key(key('', { return: true })); };
    type('x = 12'); type('x * 2'); type('ans + 1'); type('1 / 0'); type('pi = 3');
    expect(app.history.map((e) => e.result ?? e.error)).toEqual(['x = 12', '24', '25', 'You cannot divide by zero', 'pi is taken']);
    app.key(key('y', { ctrl: true }));
    expect(copied).toEqual(['25']);
    app.key(key('', { upArrow: true }));
    expect(app.input.text()).toBe('pi = 3');
    const shown = txt(app.rows(P, 60, 12));
    expect(shown).toContain('= 25');
    expect(shown).toContain('! You cannot divide by zero');
    expect(app.rows(P, 60, 12).length).toBe(12);
    expect(app.key(key('', { escape: true }))).toBe(true);
    expect(parseAppLine('calc')).toEqual({ kind: 'calc', args: [] });
    expect(parseAppLine('calc 2+2')).toBeNull();
  });
});

describe('json program', () => {
  const sample = { name: 'Ada', tags: ['x', 'y'], deep: { 'a b': { n: 1 } }, empty: {}, ok: true, none: null };
  const dirWith = (data: string) => { const d = tmp(); writeFileSync(join(d, 'd.json'), data); return d; };
  it('builds paths that can be pasted into code', () => {
    expect([childPath('$', 'name'), childPath('$', 'a b'), childPath('$.tags', 0)]).toEqual(['$.name', '$["a b"]', '$.tags[0]']);
    expect(jdescribe([1, 2])).toBe('array, 2 items');
    expect(jdescribe({ a: 1 })).toBe('object, 1 key');
  });
  it('opens, expands, searches and copies', () => {
    const copied: string[] = [];
    const h = host(dirWith(JSON.stringify(sample))); (h as AppHost).copy = (t) => { copied.push(t); };
    const app = new JsonApp(h as AppHost, 'd.json');
    expect(app.mode).toBe('tree');
    expect(flatten(app.root!).length).toBe(7);
    app.key(key('', { downArrow: true })); app.key(key('', { downArrow: true }));   // tags
    app.key(key('', { rightArrow: true }));
    expect(app.rowsList.map((n) => n.path)).toContain('$.tags[1]');
    app.key(key('y'));
    expect(copied).toEqual(['$.tags']);
    app.key(key('Y'));
    expect(JSON.parse(copied[1]!)).toEqual(['x', 'y']);
    app.key(key('/'));
    for (const ch of 'n') app.key(key(ch));
    app.key(key('', { return: true }));
    expect(findMatches(app.root!, 'a b').length).toBe(1);
    app.key(key('/')); app.prompt.set('a b'); app.key(key('', { return: true }));
    expect(app.current?.path).toBe('$.deep["a b"]');
    app.key(key('', { rightArrow: true }));
    expect(txt(app.rows(P, 70, 14))).toContain('a b');
    app.key(key('c'));
    expect(app.rowsList.length).toBe(7);   // the top level stays open
    app.key(key('e'));
    expect(app.rowsList.length).toBeGreaterThan(7);
    expect(app.rows(P, 70, 14).length).toBe(14);
  });
  it('says plainly when the file is missing or broken', () => {
    const missing = new JsonApp(host(tmp()) as AppHost, 'none.json');
    expect(missing.error).toContain('no file called none.json');
    expect(missing.mode).toBe('open');
    const bad = new JsonApp(host(dirWith('{"a": ')) as AppHost, 'd.json');
    expect(bad.error).toContain('not valid JSON');
    expect(parseAppLine('json data.json')).toEqual({ kind: 'json', args: ['data.json'] });
  });
  it('asks for a file when none is given', () => {
    const d = dirWith('[1,2,3]');
    const app = new JsonApp(host(d) as AppHost);
    expect(app.mode).toBe('open');
    for (const ch of 'd.json') app.key(key(ch));
    app.key(key('', { return: true }));
    expect(app.mode).toBe('tree');
    expect(app.rowsList.length).toBe(4);
  });
});

describe('games', () => {
  it('snake eats, grows and dies on a wall', () => {
    const g = new SnakeGame(10, 6, () => 0);
    g.food = { x: g.body[0]!.x + 1, y: g.body[0]!.y };
    g.step();
    expect([g.score, g.body.length]).toEqual([1, 4]);
    g.turn('left');      // straight back is ignored
    g.step();
    expect(g.dir).toBe('right');
    g.turn('up'); g.step(); g.step(); g.step(); g.step();
    expect(g.alive).toBe(false);
    expect(g.body.length).toBe(4);
  });
  it('snake dies when it bites itself', () => {
    const g = new SnakeGame(10, 10, () => 0);
    g.body = [{ x: 5, y: 5 }, { x: 5, y: 6 }, { x: 4, y: 6 }, { x: 4, y: 5 }, { x: 4, y: 4 }];
    g.food = { x: 0, y: 0 };
    g.dir = 'up';
    g.turn('left'); g.step();
    expect(g.alive).toBe(false);
  });
  it('2048 slides, merges once and spawns a tile', () => {
    const g = new Game2048(() => 0.99);
    g.board = [[2, 2, 2, 2], [0, 0, 0, 0], [4, 0, 4, 8], [0, 0, 0, 0]];
    g.score = 0;
    expect(g.move('left')).toBe(true);
    expect(g.board[0]).toEqual([4, 4, 0, 0]);
    expect(g.board[2]).toEqual([8, 8, 0, 0]);
    expect(g.score).toBe(4 + 4 + 8);
    expect(g.board.flat().filter(Boolean).length).toBe(5);
    expect(g.move('left')).toBe(true);
  });
  it('2048 ends when nothing can move and the board stays put', () => {
    const g = new Game2048();
    g.board = [[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 8]];
    g.over = !g.canMove();
    expect(g.over).toBe(true);
    expect(g.move('up')).toBe(false);
    const before = JSON.stringify(g.board);
    g.over = false;
    expect(g.move('left')).toBe(false);
    expect(JSON.stringify(g.board)).toBe(before);
  });
  it('plays through the menu, keeps the best score and stops its timer', () => {
    const dir = tmp(); const file = join(dir, 'scores.json');
    const app = new PlayApp(host(dir) as AppHost, '', file, () => 0, false);
    expect(txt(app.rows(P, 80, 12))).toContain('Snake');
    app.key(key('', { downArrow: true })); app.key(key('', { return: true }));
    expect(app.mode).toBe('2048');
    app.g2048!.board = [[2, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    app.key(key('', { leftArrow: true }));
    expect(loadScores(file)[2048]).toBe(4);
    expect(txt(app.rows(P, 80, 24))).toContain('Best 4');
    app.key(key('', { escape: true }));
    expect(app.mode).toBe('menu');
    app.key(key('', { upArrow: true })); app.key(key('', { return: true }));
    app.rows(P, 80, 24);
    const s = app.snake!;
    s.food = { x: 0, y: 0 };
    app.advance(s.delay + 1);
    expect(s.body.length).toBeGreaterThanOrEqual(3);
    app.key(key('p'));
    const x = s.body[0]!.x;
    app.advance(1000);
    expect(s.body[0]!.x).toBe(x);
    expect(app.rows(P, 80, 24).length).toBe(24);
    expect(app.key(key('', { escape: true }))).toBe(false);
    expect(app.key(key('', { escape: true }))).toBe(true);
    app.dispose();
    expect(parseAppLine('play snake')).toEqual({ kind: 'play', args: ['snake'] });
  });
  it('starts a named game directly', () => {
    expect(new PlayApp(host(tmp()) as AppHost, 'snake', join(tmp(), 's.json'), Math.random, false).mode).toBe('snake');
  });
});

describe('timer program', () => {
  it('reads durations', () => {
    expect(['25', '10m', '90s', '1h30m', '1h 5m', '0.5', 'abc', ''].map(parseDuration)).toEqual([1500, 600, 90, 5400, 3900, 30, null, null]);
    expect([clock(65), clock(3725), clock(-3)]).toEqual(['01:05', '1:02:05', '00:00']);
    expect(bigDigits('12:30').length).toBe(5);
  });
  it('counts down, pauses and rings once', () => {
    let t = 1000; let rings = 0;
    const app = new TimerApp(host(tmp()) as AppHost, '10s', () => t, false, () => { rings += 1; });
    expect(app.mode.name).toBe('Countdown');
    expect(app.shown).toBe(10);
    app.key(key(' '));
    t += 4000;
    expect(Math.round(app.shown)).toBe(6);
    app.key(key(' '));
    t += 60000;
    expect(Math.round(app.shown)).toBe(6);
    app.key(key(' '));
    t += 7000;
    app.tick(); app.tick();
    expect([app.done, app.running, rings, app.shown]).toEqual([true, false, 1, 0]);
    expect(txt(app.rows(P, 70, 16))).toContain('over');
    app.key(key(' '));
    expect([app.done, app.shown]).toEqual([false, 10]);
  });
  it('counts focus rounds, changes minutes and runs the stopwatch', () => {
    let t = 0;
    const app = new TimerApp(host(tmp()) as AppHost, '', () => t, false, () => {});
    expect(app.mode.name).toBe('Focus');
    app.key(key('+'));
    expect(app.mode.seconds).toBe(30 * 60);
    app.key(key('-')); app.key(key('-'));
    expect(app.mode.seconds).toBe(20 * 60);
    app.key(key(' ')); t += 20 * 60 * 1000 + 1; app.tick();
    expect(app.sessions).toBe(1);
    app.key(key('', { tab: true })); app.key(key('', { tab: true })); app.key(key('', { tab: true }));
    expect(app.mode.name).toBe('Stopwatch');
    app.key(key(' ')); t += 65000;
    expect(clock(app.shown)).toBe('01:05');
    for (const w of [30, 60, 120]) expect(app.rows(P, w, 14).length).toBe(14);
    expect(parseAppLine('timer 10m')).toEqual({ kind: 'timer', args: ['10m'] });
    expect(app.key(key('', { escape: true }))).toBe(true);
  });
});


function screen(firstRun: boolean, now = new Date(2026, 11, 7, 9, 5)) {
  const calls: string[] = [];
  const engine = host(tmp()).engine;
  const store = new Store();
  const answer = (m: string) => (m === 'hello' ? { protocol: 1, version: '1', cwd: '/w', branch: '', theme: 'default', platform: 'linux', home: '/h', status: 0, history: [], firstRun }
    : m === 'files' ? { cwd: '/', entries: [] } : m === 'procs' ? { procs: [], hasCpu: false, jobs: [] } : m === 'sched' ? { cron: [], at: [], log: [], notices: [] } : {});
  const c = new Controller(store, { engine: { ...engine, call: async (m: string) => { calls.push(m); return answer(m) as never; } } as EngineLike, columns: () => 100, rows: () => 30, quit: () => undefined, runInTerminal: async () => 0, now: () => now });
  return { c, store, calls };
}

describe('welcome tour and clock', () => {
  it('walks through the pages and finishes with the last Enter', () => {
    const said: string[] = [];
    const app = new WelcomeApp({ ...host(tmp()), say: (t: string) => { said.push(t); } } as AppHost);
    expect(txt(app.rows(P, 100, 24))).toContain('Welcome to myshell');
    for (let i = 1; i < PAGES.length; i++) expect(app.key(key('', { return: true }))).toBe(false);
    expect(app.page).toBe(PAGES.length - 1);
    expect(txt(app.rows(P, 100, 24))).toContain('guide quiz');
    app.key(key('', { leftArrow: true }));
    expect(app.page).toBe(PAGES.length - 2);
    app.key(key('2'));
    expect(app.page).toBe(1);
    expect(app.key(key('', { escape: true }))).toBe(true);
    app.page = PAGES.length - 1;
    expect(app.key(key('', { return: true }))).toBe(true);
    expect(said.join(' ')).toContain('guide');
  });
  it('fits narrow and short windows and every page lists its keys', () => {
    const app = new WelcomeApp(host(tmp()) as AppHost);
    for (let i = 0; i < PAGES.length; i++) {
      app.page = i;
      for (const [w, h] of [[40, 12], [64, 20], [120, 30]]) expect(app.rows(P, w!, h!).length).toBe(h);
    }
    expect(PAGES.map((pg) => pg.items.length).every((n) => n > 0)).toBe(true);
    expect(pipRows(P, 'happy').length).toBe(6);
    expect(txt(pipRows(P, 'wow'))).toContain('* *');
  });
  it('opens by itself on the first start, once', async () => {
    const first = screen(true);
    await first.c.init();
    expect(first.store.get().app).toBe('welcome');
    expect(first.calls).toContain('welcome_seen');
    const later = screen(false);
    await later.c.init();
    expect(later.store.get().app).toBeNull();
    expect(later.calls).not.toContain('welcome_seen');
    await later.c.submit('welcome');
    expect(later.store.get().app).toBe('welcome');
    expect(parseAppLine('welcome')).toEqual({ kind: 'welcome', args: [] });
  });
  it('shows the time in the header and moves it on', async () => {
    const t = { now: new Date(2026, 11, 7, 9, 5) };
    const { c, store } = screen(false, t.now);
    const row = () => header(store.get(), P, 100).map((g) => g.t).join('');
    expect(row()).not.toMatch(/\d\d:\d\d/);
    await c.init();
    expect(row()).toContain('09:05');
    expect(row().length).toBe(100);
    t.now.setMinutes(6);
    c.tickClock();
    expect(row()).toContain('09:06');
  });
});

describe('disk program', () => {
  const tree = () => {
    const d = tmp();
    mkdirSync(join(d, 'big', 'inner'), { recursive: true });
    writeFileSync(join(d, 'big', 'inner', 'a.bin'), Buffer.alloc(300_000));
    mkdirSync(join(d, 'small'));
    writeFileSync(join(d, 'small', 'b.txt'), 'hi');
    writeFileSync(join(d, 'note.txt'), 'x'.repeat(50));
    return d;
  };
  const settle = async (app: DiskApp) => { for (let i = 0; i < 2000 && app.scanning; i++) await flush(); };
  it('formats sizes', () => expect([human(512), human(2048), human(5 * 1024 ** 3)]).toEqual(['512B', '2.0K', '5.0G']));
  it('counts a folder and everything in it', async () => {
    const d = tree();
    expect(await treeSize(join(d, 'big'), new Set())).toBeGreaterThanOrEqual(300_000);
    const out = await scanFolder(d, () => {});
    expect(out.find((e) => e.name === 'big')!.size).toBeGreaterThan(out.find((e) => e.name === 'small')!.size);
    expect(out.every((e) => !e.pending)).toBe(true);
  });
  it('lists biggest first, opens folders and goes up', async () => {
    const d = tree();
    const app = new DiskApp(host(d) as AppHost);
    await settle(app);
    expect(app.shown.map((e) => e.name)[0]).toBe('big');
    expect(app.sel).toBe(0); // the cursor stays on top while folder sizes arrive in a changing order
    app.key(key('', { return: true }));
    await settle(app);
    expect(app.dir).toBe(join(d, 'big'));
    expect(app.shown.map((e) => e.name)).toEqual(['inner']);
    app.key(key('', { leftArrow: true }));
    await settle(app);
    expect(app.dir).toBe(d);
    expect(app.shown[app.sel]!.name).toBe('big');
  });
  it('sorts by name with folders first', async () => {
    const d = tree();
    const app = new DiskApp(host(d) as AppHost);
    await settle(app);
    app.key(key('s'));
    expect(app.shown.map((e) => e.name)).toEqual(['big', 'small', 'note.txt']);
  });
  it('asks before it deletes, and keeps the file on n', async () => {
    const d = tree();
    const h = host(d);
    const app = new DiskApp(h as AppHost);
    await settle(app);
    const at = app.shown.findIndex((e) => e.name === 'note.txt');
    app.sel = at;
    app.key(key('d'));
    expect(app.confirm?.name).toBe('note.txt');
    app.key(key('n'));
    expect(existsSync(join(d, 'note.txt'))).toBe(true);
    app.key(key('d')); app.key(key('y'));
    await new Promise((r) => setTimeout(r, 20));
    await settle(app);
    expect(existsSync(join(d, 'note.txt'))).toBe(false);
    expect(app.shown.some((e) => e.name === 'note.txt')).toBe(false);
    expect(h.said.some((t) => /Deleted note.txt/.test(t))).toBe(true);
  });
  it('shows a message for a folder that is gone and draws rows that fit', async () => {
    const app = new DiskApp(host(tmp()) as AppHost, 'nope');
    await settle(app);
    expect(app.error).toMatch(/gone/);
    const d = tree();
    const ok = new DiskApp(host(d) as AppHost);
    await settle(ok);
    const rows = ok.rows(P, 80, 12);
    expect(rows.length).toBe(12);
  });
  it('is opened by the disk word', () => {
    expect(parseAppLine('disk')).toEqual({ kind: 'disk', args: [] });
    expect(parseAppLine('disk ~/projects')).toEqual({ kind: 'disk', args: ['~/projects'] });
    expect(parseAppLine('disk | cat')).toBeNull();
  });
});

describe('watch and tail viewer', () => {
  it('opens for watch and tail -f only', () => {
    expect(parseAppLine('watch -n 5 ls')).toEqual({ kind: 'live', args: ['watch', '-n', '5', 'ls'] });
    expect(parseAppLine('watch date')).toEqual({ kind: 'live', args: ['watch', 'date'] });
    expect(parseAppLine('tail -f app.log')).toEqual({ kind: 'live', args: ['tail', 'app.log'] });
    expect(parseAppLine('tail -n 5 app.log')).toBeNull();
    expect(parseAppLine('tail -f a.log | grep x')).toBeNull();
    expect(parseAppLine('watch')).toBeNull();
  });
  it('reads the interval and marks levels and changed lines', () => {
    expect(parseInterval(['-n', '5', 'ls', '-l'])).toEqual({ secs: 5, rest: ['ls', '-l'] });
    expect(parseInterval(['ls', '-n', '5'])).toEqual({ secs: 2, rest: ['ls', '-n', '5'] });
    expect([levelOf('2024 ERROR boom'), levelOf('warning: x'), levelOf('INFO ok'), levelOf('plain')]).toEqual(['error', 'warn', 'info', null]);
    expect(changedLines(['a', 'b'], ['a', 'c', 'd'])).toEqual([false, true, true]);
  });
  it('follows a file: old lines, new lines, truncation and replacement', async () => {
    const d = tmp();
    const f = join(d, 'app.log');
    writeFileSync(f, 'one\ntwo ERROR bad\n');
    const app = new LiveApp(host(d) as AppHost, 'tail', 'app.log');
    expect(app.lines).toEqual(['one', 'two ERROR bad']);
    appendFileSync(f, 'three\npart');
    await app.tick();
    expect(app.lines.slice(-1)).toEqual(['three']);
    appendFileSync(f, 'ial\n');
    await app.tick();
    expect(app.lines.slice(-1)).toEqual(['partial']);
    writeFileSync(f, 'x\n');
    await app.tick();
    expect(app.lines.slice(-2)).toEqual(['--- file truncated ---', 'x']);
    renameSync(f, join(d, 'app.log.1'));
    writeFileSync(f, 'fresh line here\n');
    await app.tick();
    expect(app.lines.slice(-2)).toEqual(['--- file replaced ---', 'fresh line here']);
    app.dispose();
  });
  it('waits for a file that does not exist yet', async () => {
    const d = tmp();
    const app = new LiveApp(host(d) as AppHost, 'tail', 'later.log');
    expect(app.error).toMatch(/Waiting/);
    writeFileSync(join(d, 'later.log'), 'hello\n');
    await app.tick();
    expect(app.lines).toEqual(['hello']);
    expect(app.error).toBe('');
    app.dispose();
  });
  it('filters, scrolls, pauses and draws rows that fit', async () => {
    const d = tmp();
    writeFileSync(join(d, 'l.log'), Array.from({ length: 50 }, (_, i) => (i % 10 === 0 ? `ERROR n${i}` : `ok ${i}`)).join('\n') + '\n');
    const app = new LiveApp(host(d) as AppHost, 'tail', 'l.log');
    expect(app.rows(P, 60, 12).length).toBe(12);
    app.key(key('/')); for (const ch of 'error') app.key(key(ch)); app.key(key('', { return: true }));
    expect(app.visible.length).toBe(5);
    app.key(key('', { escape: true }));
    expect(app.filter).toBe('');
    app.key(key('', { upArrow: true }));
    expect(app.offset).toBe(1);
    app.key(key('', { end: true }));
    expect(app.offset).toBe(0);
    app.key(key(' '));
    expect(app.paused).toBe(true);
    appendFileSync(join(d, 'l.log'), 'late\n');
    await app.tick();
    expect(app.lines.includes('late')).toBe(false);
    app.key(key(' '));
    await flush();
    expect(app.lines.includes('late')).toBe(true);
    expect(app.key(key('', { escape: true }))).toBe(true);
  });
  it('runs a command again and marks the lines that changed', async () => {
    const d = tmp();
    let n = 0;
    const h = host(d, [], {});
    (h.engine as { run: unknown }).run = async (line: string, onOutput: (t: string) => void) => { h.ran.push(line); n += 1; onOutput(`same\ncount ${n}\n`); return { status: 0, cwd: d, branch: '', seconds: 0, theme: 'default', exit: null }; };
    const app = new LiveApp(h as AppHost, 'watch', 'echo hi', 1);
    await flush(); await flush();
    expect(app.lines).toEqual(['same', 'count 1']);
    expect(app.changed).toEqual([false, false]);
    await app.tick();
    expect(app.lines).toEqual(['same', 'count 2']);
    expect(app.changed).toEqual([false, true]);
    app.key(key('+'));
    expect(app.secs).toBe(0.5);
    app.key(key('-')); app.key(key('-'));
    expect(app.secs).toBe(2);
    expect(h.ran.every((c) => c === 'echo hi')).toBe(true);
    app.dispose();
  });
});

describe('git program', () => {
  const sh = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8' });
  const repo = () => {
    const d = tmp();
    sh(d, 'init', '-q', '-b', 'main');
    sh(d, 'config', 'user.email', 'a@b.c'); sh(d, 'config', 'user.name', 'Ada');
    writeFileSync(join(d, 'a.txt'), Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n') + '\n');
    sh(d, 'add', '-A'); sh(d, 'commit', '-qm', 'first');
    return d;
  };
  const settle = async (app: GitApp) => { await new Promise((r) => setTimeout(r, 20)); for (let i = 0; i < 600 && app.working; i++) await new Promise((r) => setTimeout(r, 25)); };
  const hasGit = (() => { try { execFileSync('git', ['--version']); return true; } catch { return false; } })();
  const run = hasGit ? it : it.skip;

  it('reads status output', () => {
    const st = parseStatus('## main...origin/main [ahead 2, behind 1]\0 M a.txt\0A  b.txt\0R  new.txt\0old.txt\0?? c.txt\0');
    expect([st.branch, st.upstream, st.ahead, st.behind]).toEqual(['main', 'origin/main', 2, 1]);
    expect(st.files.map((f) => f.path)).toEqual(['a.txt', 'b.txt', 'new.txt', 'c.txt']);
    expect(parseStatus('## No commits yet on main\0').branch).toBe('main');
  });
  it('splits a diff into hunks that apply alone', () => {
    const text = 'diff --git a/f b/f\nindex 1..2 100644\n--- a/f\n+++ b/f\n@@ -1,2 +1,2 @@\n-a\n+b\n c\n@@ -10,1 +10,2 @@\n x\n+y\n';
    const lines: DiffLine[] = []; const hunks: Hunk[] = [];
    parseDiff(text, false, lines, hunks);
    expect(hunks.length).toBe(2);
    expect(hunks[1]!.patch).toBe('diff --git a/f b/f\nindex 1..2 100644\n--- a/f\n+++ b/f\n@@ -10,1 +10,2 @@\n x\n+y\n');
    expect(lines.filter((l) => l.kind === 'add').length).toBe(2);
  });
  run('stages one hunk and commits', async () => {
    const d = repo();
    const f = join(d, 'a.txt');
    const text = readFileSync(f, 'utf8').split('\n');
    text[1] = 'changed two'; text[27] = 'changed twenty-eight';
    writeFileSync(f, text.join('\n'));
    const h = host(d);
    const app = new GitApp(h as AppHost);
    await settle(app);
    expect(app.status.branch).toBe('main');
    expect(app.status.files.map((x) => x.path)).toEqual(['a.txt']);
    expect(app.hunks.length).toBe(2);
    app.key(key('', { rightArrow: true }));
    expect(app.inDiff).toBe(true);
    app.key(key('', { downArrow: true }));
    expect(app.hunkSel).toBe(1);
    app.key(key(' '));
    await settle(app);
    expect(sh(d, 'diff', '--cached')).toContain('changed twenty-eight');
    expect(sh(d, 'diff', '--cached')).not.toContain('changed two\n');
    expect(app.hunks.some((x) => x.staged)).toBe(true);
    app.key(key(' ')); // the selection stays on a hunk. unstage whatever is selected if it is staged
    await settle(app);
    app.key(key('', { escape: true }));
    expect(app.inDiff).toBe(false);
    app.key(key('a')); await settle(app);
    app.key(key('c'));
    expect(app.prompt?.label).toBe('Commit message');
    for (const ch of 'second one') app.key(key(ch));
    app.key(key('', { return: true }));
    await settle(app);
    expect(sh(d, 'log', '--format=%s', '-n', '1').trim()).toBe('second one');
    expect(app.commits[0]!.subject).toBe('second one');
    expect(app.status.files.length).toBe(0);
  });
  run('stages, unstages and discards a file, and warns when nothing is staged', async () => {
    const d = repo();
    writeFileSync(join(d, 'new.txt'), 'hello\n');
    writeFileSync(join(d, 'a.txt'), 'x\n');
    const h = host(d);
    const app = new GitApp(h as AppHost);
    await settle(app);
    expect(app.status.files.length).toBe(2);
    app.key(key('c'));
    expect(h.said.some((t) => /Nothing is staged/.test(t))).toBe(true);
    const at = app.status.files.findIndex((f) => f.path === 'new.txt');
    app.sel.status = at; await app.loadDetail();
    expect(app.untrackedDiff).toBe(true);
    app.key(key(' ')); await settle(app);
    expect(sh(d, 'status', '--porcelain')).toContain('A  new.txt');
    app.key(key(' ')); await settle(app);
    expect(sh(d, 'status', '--porcelain')).toContain('?? new.txt');
    app.sel.status = app.status.files.findIndex((f) => f.path === 'a.txt');
    app.key(key('x'));
    expect(app.confirm?.text).toMatch(/a.txt/);
    app.key(key('n'));
    expect(readFileSync(join(d, 'a.txt'), 'utf8')).toBe('x\n');
    app.key(key('x')); app.key(key('y')); await settle(app);
    expect(readFileSync(join(d, 'a.txt'), 'utf8')).toContain('line 1');
  });
  run('shows the log and switches branches', async () => {
    const d = repo();
    sh(d, 'branch', 'feature');
    const app = new GitApp(host(d) as AppHost);
    await settle(app);
    app.key(key('2')); await settle(app);
    expect(app.tab).toBe('log');
    expect(app.commits.length).toBe(1);
    expect(app.diff.some((l) => l.text.includes('line 1'))).toBe(true);
    app.key(key('3')); await settle(app);
    expect(app.branches.map((b) => b.name).sort()).toEqual(['feature', 'main']);
    app.sel.branches = app.branches.findIndex((b) => b.name === 'feature');
    app.key(key('', { return: true })); await settle(app);
    expect(sh(d, 'branch', '--show-current').trim()).toBe('feature');
    app.key(key('n'));
    for (const ch of 'topic') app.key(key(ch));
    app.key(key('', { return: true })); await settle(app);
    expect(sh(d, 'branch', '--show-current').trim()).toBe('topic');
    const rows = app.rows(P, 100, 16);
    expect(rows.length).toBe(16);
  });
  run('says so when the folder is not a repository, and opens by word', async () => {
    const app = new GitApp(host(tmp()) as AppHost);
    await settle(app);
    expect(app.isRepo).toBe(false);
    expect(app.key(key('', { escape: true }))).toBe(true);
    expect(parseAppLine('git')).toEqual({ kind: 'git', args: [] });
    expect(parseAppLine('gitui')).toEqual({ kind: 'git', args: [] });
    expect(parseAppLine('git status')).toBeNull();
  });
});
