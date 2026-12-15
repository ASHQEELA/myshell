import { createReadStream, statSync, readdirSync, type Stats } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';

export interface ServeOptions {
  root: string;
  port: number;
  /** Listen on every network address, not only this computer. */
  lan: boolean;
  /** Show and serve files that start with a dot. */
  hidden: boolean;
}

export interface RequestLog { time: Date; method: string; url: string; status: number; bytes: number; ms: number; from: string }

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.pdf': 'application/pdf', '.zip': 'application/zip', '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
};

export const mimeOf = (path: string): string => MIME[extname(path).toLowerCase()] ?? 'application/octet-stream';

/**
 * Turn the path of a request into a path inside root. Returns null when the request tries to leave root,
 * reaches a hidden file (unless allowed) or holds a bad escape.
 */
export function resolveSafe(root: string, urlPath: string, hidden = false): string | null {
  let decoded: string;
  try { decoded = decodeURIComponent(urlPath.split('?')[0]!.split('#')[0]!); } catch { return null; }
  if (decoded.includes('\0')) return null;
  const parts = decoded.split(/[\\/]+/).filter((p) => p !== '' && p !== '.');
  if (parts.includes('..')) return null;
  if (!hidden && parts.some((p) => p.startsWith('.'))) return null;
  const base = resolve(root);
  const full = resolve(base, ...parts);
  if (full !== base && !full.startsWith(base.endsWith(sep) ? base : base + sep)) return null;
  return full;
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export function humanSize(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

/** The folder page: folders first, then files, each with size and date. */
export function indexPage(urlPath: string, entries: Array<{ name: string; dir: boolean; size: number; mtime: Date }>): string {
  const shown = urlPath.endsWith('/') ? urlPath : urlPath + '/';
  const rows = [...entries].sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)).map((e) => {
    const href = encodeURIComponent(e.name) + (e.dir ? '/' : '');
    return `<tr><td><a href="${esc(href)}">${esc(e.name)}${e.dir ? '/' : ''}</a></td><td class="n">${e.dir ? '' : humanSize(e.size)}</td><td class="n">${e.mtime.toISOString().slice(0, 16).replace('T', ' ')}</td></tr>`;
  });
  const up = shown === '/' ? '' : '<tr><td><a href="../">../</a></td><td></td><td></td></tr>';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Index of ${esc(shown)}</title>
<style>:root{color-scheme:light dark;--bg:#fff;--fg:#1d2330;--mut:#667;--line:#dde;--ac:#2456d8}@media(prefers-color-scheme:dark){:root{--bg:#10141c;--fg:#dfe5f2;--mut:#8b93a7;--line:#252c3b;--ac:#7aa2ff}}
body{margin:0;padding:24px 16px;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif}main{max-width:760px;margin:0 auto}h1{font-size:18px;margin:0 0 16px;word-break:break-all}
table{width:100%;border-collapse:collapse}td{padding:7px 8px;border-bottom:1px solid var(--line)}td.n{text-align:right;color:var(--mut);white-space:nowrap;font-variant-numeric:tabular-nums}a{color:var(--ac);text-decoration:none;word-break:break-all}a:hover{text-decoration:underline}
p{color:var(--mut);font-size:13px;margin-top:16px}</style></head><body><main><h1>Index of ${esc(shown)}</h1><table>${up}${rows.join('')}</table><p>${entries.length} item${entries.length === 1 ? '' : 's'}. Shared with myshell.</p></main></body></html>`;
}

/** The addresses other devices on the network use to reach this computer. */
export function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}

const text = (res: ServerResponse, status: number, body: string, headers: Record<string, string> = {}): number => {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': Buffer.byteLength(body), ...headers });
  res.end(body);
  return Buffer.byteLength(body);
};

/** Parse a Range header for a file of `size` bytes. Only one range is served. */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | 'bad' | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return null;
  let start: number, end: number;
  if (m[1] === '' && m[2] === '') return 'bad';
  if (m[1] === '') { const n = Number(m[2]); start = Math.max(0, size - n); end = size - 1; }
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (start > end || start >= size) return 'bad';
  return { start, end };
}

export function handle(opts: ServeOptions, req: IncomingMessage, res: ServerResponse): Promise<number> {
  return new Promise((done) => {
    const method = req.method ?? 'GET';
    const finish = (n: number): void => done(n);
    if (method !== 'GET' && method !== 'HEAD') { finish(text(res, 405, 'Only GET and HEAD work here.\n', { Allow: 'GET, HEAD' })); return; }
    const url = req.url ?? '/';
    const full = resolveSafe(opts.root, url, opts.hidden);
    if (!full) { finish(text(res, 404, 'Not found.\n')); return; }
    let st: Stats;
    try { st = statSync(full); } catch { finish(text(res, 404, 'Not found.\n')); return; }
    const path = url.split('?')[0] as string;
    if (st.isDirectory()) {
      if (!path.endsWith('/')) { res.writeHead(301, { Location: path + '/' + (url.includes('?') ? '?' + url.split('?')[1] : '') }); res.end(); finish(0); return; }
      try {
        const index = join(full, 'index.html');
        if (statSync(index).isFile()) { sendFile(index, statSync(index), method, req, res, finish); return; }
      } catch { /* no index.html, list the folder */ }
      let names: string[];
      try { names = readdirSync(full); } catch { finish(text(res, 403, 'Cannot read this folder.\n')); return; }
      const entries = names.filter((n) => opts.hidden || !n.startsWith('.')).flatMap((name) => {
        try { const s = statSync(join(full, name)); return [{ name, dir: s.isDirectory(), size: s.size, mtime: s.mtime }]; } catch { return []; }
      });
      const body = indexPage(decodeURIComponent(path), entries);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
      res.end(method === 'HEAD' ? undefined : body);
      finish(method === 'HEAD' ? 0 : Buffer.byteLength(body));
      return;
    }
    if (!st.isFile()) { finish(text(res, 404, 'Not found.\n')); return; }
    sendFile(full, st, method, req, res, finish);
  });
}

function sendFile(file: string, st: Stats, method: string, req: IncomingMessage, res: ServerResponse, finish: (n: number) => void): void {
  const range = parseRange(req.headers.range, st.size);
  const base = { 'Content-Type': mimeOf(file), 'Accept-Ranges': 'bytes', 'Last-Modified': st.mtime.toUTCString(), 'Cache-Control': 'no-store' };
  if (range === 'bad') { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); res.end(); finish(0); return; }
  const [start, end] = range ? [range.start, range.end] : [0, st.size - 1];
  const length = st.size === 0 ? 0 : end - start + 1;
  res.writeHead(range ? 206 : 200, { ...base, 'Content-Length': length, ...(range ? { 'Content-Range': `bytes ${start}-${end}/${st.size}` } : {}) });
  if (method === 'HEAD' || length === 0) { res.end(); finish(0); return; }
  let sent = 0;
  const stream = createReadStream(file, { start, end });
  stream.on('data', (c) => { sent += c.length; });
  stream.on('error', () => { res.destroy(); finish(sent); });
  res.on('close', () => { stream.destroy(); finish(sent); });
  stream.pipe(res);
}

export interface Running { server: Server; port: number; close: () => Promise<void> }

/** Start listening. When the port is taken, the next ones are tried. */
export async function startServer(opts: ServeOptions, onRequest: (r: RequestLog) => void): Promise<Running> {
  const server = createServer((req, res) => {
    const t0 = Date.now();
    void handle(opts, req, res).then((bytes) => onRequest({ time: new Date(), method: req.method ?? 'GET', url: req.url ?? '/', status: res.statusCode, bytes, ms: Date.now() - t0, from: (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '') }));
  });
  const host = opts.lan ? '0.0.0.0' : '127.0.0.1';
  let last: unknown = null;
  for (let port = opts.port; port < opts.port + 20; port++) {
    try {
      await new Promise<void>((ok, fail) => { server.once('error', fail); server.listen(port, host, () => { server.off('error', fail); ok(); }); });
      const actual = (server.address() as AddressInfo).port;
      return { server, port: actual, close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections?.(); }) };
    } catch (e) {
      last = e;
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') break;
    }
  }
  throw new Error(`Could not listen on port ${opts.port}: ${(last as Error)?.message ?? 'unknown error'}`);
}
