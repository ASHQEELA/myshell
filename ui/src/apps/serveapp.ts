import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import { fitRow, truncate, type Row, type Seg } from '../text.js';
import { humanSize, lanAddresses, startServer, type RequestLog, type Running, type ServeOptions } from '../serve/server.js';
import { errorText, resolvePath, type App, type AppHost } from './base.js';
import { existsSync, statSync } from 'node:fs';

type Starter = typeof startServer;

/** `serve [FOLDER] [-p PORT] [--lan] [--hidden]`. Words that are not options name the folder. */
export function parseServeArgs(args: string[], cwd: string): { opts: ServeOptions; error: string } {
  const opts: ServeOptions = { root: cwd, port: 8000, lan: false, hidden: false };
  let folder = '';
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    if (a === '--lan') opts.lan = true;
    else if (a === '--hidden') opts.hidden = true;
    else if (a === '-p' || a === '--port') {
      const n = Number(args[++i]);
      if (!Number.isInteger(n) || n < 1 || n > 65535) return { opts, error: 'The port must be a number from 1 to 65535.' };
      opts.port = n;
    } else if (/^-p\d+$/.test(a)) opts.port = Number(a.slice(2));
    else if (a.startsWith('-')) return { opts, error: `Unknown option ${a}. Use -p PORT, --lan or --hidden.` };
    else if (folder) return { opts, error: 'Give one folder to share.' };
    else folder = a;
  }
  if (opts.port < 1 || opts.port > 65535) return { opts, error: 'The port must be a number from 1 to 65535.' };
  if (folder) opts.root = resolvePath(cwd, folder);
  if (!existsSync(opts.root) || !statSync(opts.root).isDirectory()) return { opts, error: `${folder || opts.root} is not a folder.` };
  return { opts, error: '' };
}

const pad2 = (n: number): string => String(n).padStart(2, '0');
const clock = (d: Date): string => `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;

/** Shares a folder over HTTP and shows each request as it arrives. */
export class ServeApp implements App {
  kind = 'serve' as const;
  opts: ServeOptions;
  running: Running | null = null;
  error = '';
  log: RequestLog[] = [];
  count = 0;
  sent = 0;
  scroll = 0;
  private starting = true;
  private view = 10;

  constructor(private host: AppHost, args: string[], private start: Starter = startServer) {
    const parsed = parseServeArgs(args, host.cwd());
    this.opts = parsed.opts;
    this.error = parsed.error;
    if (this.error) this.starting = false; else void this.boot();
  }

  private async boot(): Promise<void> {
    this.starting = true;
    try {
      this.running = await this.start(this.opts, (r) => {
        this.count++; this.sent += r.bytes;
        this.log.push(r);
        if (this.log.length > 500) this.log.shift();
        this.host.changed();
      });
      this.error = '';
    } catch (e) { this.error = errorText(e); this.running = null; }
    this.starting = false;
    this.host.changed();
  }

  /** The address other programs on this computer use. */
  url(): string { return `http://localhost:${this.running?.port ?? this.opts.port}/`; }
  lanUrls(): string[] { return this.opts.lan && this.running ? lanAddresses().map((a) => `http://${a}:${this.running!.port}/`) : []; }

  title(): string { return 'Serve'; }
  hint(): string { return this.running ? `port ${this.running.port}` : this.starting ? 'starting' : 'stopped'; }
  keys(): Array<[string, string]> {
    return [['↑↓', 'scroll'], ['c', 'copy address'], ['l', this.opts.lan ? 'local only' : 'share on network'], ['h', this.opts.hidden ? 'hide dotfiles' : 'show dotfiles'], ['x', 'clear'], ['Esc', 'stop']];
  }

  private async restart(): Promise<void> {
    const old = this.running;
    this.running = null;
    this.host.changed();
    await old?.close();
    await this.boot();
  }

  key(ev: KeyEvent): boolean {
    const { input } = ev;
    if (ev.escape || input === 'q') return true;
    if (ev.upArrow || input === 'k') this.scroll += 1;
    else if (ev.downArrow || input === 'j') this.scroll = Math.max(0, this.scroll - 1);
    else if (ev.pageUp) this.scroll += this.view - 1;
    else if (ev.pageDown) this.scroll = Math.max(0, this.scroll - this.view + 1);
    else if (input === 'g') this.scroll = 0;
    else if (input === 'x') { this.log = []; this.count = 0; this.sent = 0; this.scroll = 0; }
    else if (input === 'c') { this.host.copy?.(this.lanUrls()[0] ?? this.url()); this.host.say('Address copied.', 'ok'); }
    else if (input === 'l' && !this.starting) { this.opts.lan = !this.opts.lan; void this.restart(); }
    else if (input === 'h') this.opts.hidden = !this.opts.hidden; // the server reads this object on every request
    return false;
  }

  mouse(_x: number, _y: number, button: number, release: boolean): void {
    if (release) return;
    if (button === 64) this.scroll += 3; else if (button === 65) this.scroll = Math.max(0, this.scroll - 3);
  }

  dispose(): void { void this.running?.close(); this.running = null; }

  rows(p: Palette, width: number, height: number): Row[] {
    const fill: Seg = { t: ' ', bg: p.panelBg };
    const line = (segs: Seg[]): Row => fitRow(segs, width, fill);
    const out: Row[] = [];
    if (this.error) {
      out.push(line([{ t: ' ' + this.error, c: p.error, bg: p.panelBg }]));
      out.push(line([{ t: ' Press Esc to leave.', c: p.muted, bg: p.panelBg }]));
      return out;
    }
    out.push(line([{ t: ' Sharing ', c: p.muted, bg: p.panelBg }, { t: this.opts.root, c: p.text, bg: p.panelBg, b: true }]));
    out.push(line([{ t: ' Local    ', c: p.muted, bg: p.panelBg }, { t: this.starting ? 'starting...' : this.url(), c: p.accent, bg: p.panelBg, u: !this.starting }]));
    if (this.opts.lan) {
      const urls = this.lanUrls();
      out.push(line([{ t: ' Network  ', c: p.muted, bg: p.panelBg }, { t: urls.length ? urls.join('   ') : this.starting ? 'starting...' : 'no network address found', c: p.accent, bg: p.panelBg }]));
      out.push(line([{ t: ' Anyone on your network can read this folder.', c: p.warn, bg: p.panelBg }]));
    } else out.push(line([{ t: ' Network  ', c: p.muted, bg: p.panelBg }, { t: 'off. Only this computer reaches it. Press l to share on your network.', c: p.muted, bg: p.panelBg }]));
    out.push(line([{ t: ` ${this.count} request${this.count === 1 ? '' : 's'}  ·  ${humanSize(this.sent)} sent  ·  dotfiles ${this.opts.hidden ? 'shown' : 'hidden'}`, c: p.muted, bg: p.panelBg }]));
    out.push(line([{ t: '─'.repeat(width), c: p.border, bg: p.panelBg }]));
    const room = Math.max(1, height - out.length);
    this.view = room;
    const maxScroll = Math.max(0, this.log.length - room);
    this.scroll = Math.min(this.scroll, maxScroll);
    const end = this.log.length - this.scroll;
    const shown = this.log.slice(Math.max(0, end - room), end);
    if (!shown.length) out.push(line([{ t: ' Waiting for requests. Open the address in a browser.', c: p.muted, bg: p.panelBg }]));
    for (const r of shown) {
      const tone = r.status >= 500 ? p.error : r.status >= 400 ? p.warn : r.status >= 300 ? p.info : p.success;
      const head = ` ${clock(r.time)}  ${r.method.padEnd(4)} `;
      const mid = `${r.status}  ${humanSize(r.bytes).padStart(7)}  ${String(r.ms).padStart(4)}ms  ${r.from.padEnd(15)}  `;
      out.push(line([
        { t: head, c: p.muted, bg: p.panelBg },
        { t: String(r.status), c: tone, bg: p.panelBg, b: true },
        { t: mid.slice(String(r.status).length), c: p.muted, bg: p.panelBg },
        { t: truncate(decodeSafe(r.url), Math.max(8, width - head.length - mid.length)), c: p.text, bg: p.panelBg },
      ]));
    }
    return out;
  }
}

function decodeSafe(s: string): string { try { return decodeURIComponent(s); } catch { return s; } }
