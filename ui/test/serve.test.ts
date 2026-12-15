import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { resolveSafe, parseRange, indexPage, startServer, type Running, type RequestLog } from '../src/serve/server.js';
import { parseServeArgs } from '../src/apps/serveapp.js';

const get = (port: number, path: string, method = 'GET', headers: Record<string, string> = {}): Promise<{ status: number; body: string; headers: Record<string, unknown> }> =>
  new Promise((ok, fail) => {
    const r = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      let body = ''; res.on('data', (d) => (body += d)); res.on('end', () => ok({ status: res.statusCode ?? 0, body, headers: res.headers }));
    });
    r.on('error', fail); r.end();
  });

describe('resolveSafe', () => {
  const root = mkdtempSync(join(tmpdir(), 'ms-root-'));
  it('stays inside root', () => {
    expect(resolveSafe(root, '/a.txt')).toBe(join(root, 'a.txt'));
    expect(resolveSafe(root, '/../etc/passwd')).toBeNull();
    expect(resolveSafe(root, '/%2e%2e/x')).toBeNull();
    expect(resolveSafe(root, '/a%00b')).toBeNull();
    expect(resolveSafe(root, '/%zz')).toBeNull();
  });
  it('hides dotfiles unless asked', () => {
    expect(resolveSafe(root, '/.env')).toBeNull();
    expect(resolveSafe(root, '/.env', true)).toBe(join(root, '.env'));
  });
});

describe('parseRange', () => {
  it('parses ranges', () => {
    expect(parseRange(undefined, 100)).toBeNull();
    expect(parseRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 });
    expect(parseRange('bytes=90-', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=200-300', 100)).toBe('bad');
  });
});

describe('indexPage', () => {
  it('escapes names', () => {
    const html = indexPage('/', [{ name: '<b>x</b>', dir: false, size: 1, mtime: new Date() }]);
    expect(html).not.toContain('<b>x</b>');
    expect(html).toContain('&lt;b&gt;');
  });
});

describe('parseServeArgs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ms-args-'));
  it('reads options', () => {
    const r = parseServeArgs(['-p', '9000', '--lan', '--hidden'], dir);
    expect(r.error).toBe('');
    expect(r.opts).toMatchObject({ port: 9000, lan: true, hidden: true, root: dir });
  });
  it('rejects bad input', () => {
    expect(parseServeArgs(['-p', 'abc'], dir).error).not.toBe('');
    expect(parseServeArgs(['--nope'], dir).error).not.toBe('');
    expect(parseServeArgs(['missing-folder'], dir).error).not.toBe('');
  });
});

describe('server', () => {
  let run: Running | null = null;
  const dir = mkdtempSync(join(tmpdir(), 'ms-srv-'));
  writeFileSync(join(dir, 'hello.txt'), '0123456789');
  writeFileSync(join(dir, '.secret'), 'no');
  mkdirSync(join(dir, 'sub'));
  mkdirSync(join(dir, 'site'));
  writeFileSync(join(dir, 'site', 'index.html'), '<h1>home</h1>');
  afterEach(async () => { await run?.close(); run = null; });
  afterAll();
  function afterAll() { /* temp folders are small, left to the OS */ void rmSync; }

  it('serves files, listings, ranges, errors and logs', async () => {
    const log: RequestLog[] = [];
    run = await startServer({ root: dir, port: 18700, lan: false, hidden: false }, (r) => log.push(r));
    const p = run.port;
    expect((await get(p, '/hello.txt')).body).toBe('0123456789');
    const list = await get(p, '/');
    expect(list.body).toContain('hello.txt');
    expect(list.body).not.toContain('.secret');
    expect((await get(p, '/.secret')).status).toBe(404);
    expect((await get(p, '/nope')).status).toBe(404);
    expect((await get(p, '/hello.txt', 'POST')).status).toBe(405);
    const part = await get(p, '/hello.txt', 'GET', { Range: 'bytes=2-4' });
    expect(part.status).toBe(206);
    expect(part.body).toBe('234');
    expect((await get(p, '/hello.txt', 'GET', { Range: 'bytes=50-60' })).status).toBe(416);
    expect((await get(p, '/sub')).status).toBe(301);
    expect((await get(p, '/site/')).body).toContain('home');
    expect((await get(p, '/%2e%2e/%2e%2e/etc/passwd')).status).toBe(404);
    expect(log.length).toBeGreaterThanOrEqual(9);
    expect(log[0]).toMatchObject({ method: 'GET', status: 200, url: '/hello.txt' });
  });

  it('moves to the next port when taken', async () => {
    run = await startServer({ root: dir, port: 18720, lan: false, hidden: false }, () => {});
    const second = await startServer({ root: dir, port: run.port, lan: false, hidden: false }, () => {});
    expect(second.port).toBeGreaterThan(run.port);
    await second.close();
  });
});
