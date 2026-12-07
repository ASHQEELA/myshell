import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AppHost } from '../src/apps/base.js';
import { Canvas } from './helpers.js';
import { DrawApp, fromPng, toAnsi, toPng, toSvg, toText } from '../src/apps/draw.js';
import { CodeApp, runnerFor } from '../src/apps/code.js';
import { MailApp, addressOf, replyBody } from '../src/apps/mail.js';
import { HttpApp, formatSize, wrapPieces, METHODS } from '../src/apps/http.js';
import { NotesApp, visibleItems } from '../src/apps/notes.js';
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
