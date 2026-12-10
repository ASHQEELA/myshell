import { execFile } from 'node:child_process';
import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import { fitRow, truncate, type Row, type Seg } from '../text.js';
import type { App, AppHost } from './base.js';

export interface DockerResult { code: number; out: string; err: string }
export type DockerExec = (args: string[]) => Promise<DockerResult>;

export function runDocker(args: string[]): Promise<DockerResult> {
  return new Promise((resolve) => {
    execFile('docker', args, { maxBuffer: 20 * 1024 * 1024, encoding: 'utf8', timeout: 60000 }, (error, stdout, stderr) => {
      const code = error ? (typeof (error as { code?: unknown }).code === 'number' ? (error as { code: number }).code : 1) : 0;
      const missing = error && (error as { code?: unknown }).code === 'ENOENT';
      resolve({ code, out: stdout ?? '', err: missing ? 'Docker is not installed or not on your PATH.' : (stderr ?? '') });
    });
  });
}

export interface Container { id: string; name: string; image: string; status: string; state: string; ports: string }
export interface Image { id: string; name: string; size: string; created: string }

const lines = (raw: string): Array<Record<string, string>> => raw.split('\n').filter((l) => l.trim().startsWith('{')).flatMap((l) => { try { return [JSON.parse(l) as Record<string, string>]; } catch { return []; } });

export function parseContainers(raw: string): Container[] {
  return lines(raw).map((o) => ({ id: o.ID ?? '', name: o.Names ?? '', image: o.Image ?? '', status: o.Status ?? '', state: (o.State ?? '').toLowerCase(), ports: o.Ports ?? '' }));
}

export function parseImages(raw: string): Image[] {
  return lines(raw).map((o) => ({ id: o.ID ?? '', name: `${o.Repository ?? ''}:${o.Tag ?? ''}`.replace(/:<none>$/, ''), size: o.Size ?? '', created: o.CreatedSince ?? '' }));
}

/** The reason Docker could not answer, as one plain line. */
export function dockerProblem(err: string): string {
  if (/not installed/.test(err)) return err.trim();
  if (/permission denied/i.test(err)) return 'No permission to use Docker. Add your user to the docker group or run it with sudo.';
  if (/cannot connect|is the docker daemon running|error during connect/i.test(err)) return 'Docker is not running. Start Docker Desktop or the docker service.';
  return err.trim().split('\n')[0] || 'Docker failed.';
}

type Tab = 'containers' | 'images';

export class DockerApp implements App {
  kind = 'docker' as const;
  tab: Tab = 'containers';
  containers: Container[] = [];
  images: Image[] = [];
  sel = { containers: 0, images: 0 };
  error = '';
  loaded = false;
  logs: { title: string; lines: string[]; scroll: number } | null = null;
  confirm: { text: string; run: () => void } | null = null;
  busy = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private logTarget = '';
  private lastClick = -1;

  constructor(private host: AppHost, private exec: DockerExec = runDocker, poll = 3000) {
    void this.refresh();
    if (poll > 0) { this.timer = setInterval(() => { if (!this.busy) void this.refresh(); }, poll); this.timer.unref?.(); }
  }

  dispose(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }

  title(): string { return 'Docker'; }
  hint(): string { return this.error ? 'not available' : `${this.containers.filter((c) => c.state === 'running').length} running, ${this.containers.length} containers`; }
  keys(): Array<[string, string]> {
    if (this.confirm) return [['y', 'yes'], ['n', 'no']];
    if (this.logs) return [['↑↓', 'scroll'], ['End', 'newest'], ['Esc', 'back']];
    if (this.tab === 'images') return [['Tab', 'containers'], ['↑↓', 'move'], ['d', 'remove'], ['r', 'refresh'], ['Esc', 'leave']];
    return [['Tab', 'images'], ['↑↓', 'move'], ['s', 'start'], ['x', 'stop'], ['t', 'restart'], ['Enter', 'logs'], ['d', 'remove'], ['r', 'refresh'], ['Esc', 'leave']];
  }

  async refresh(): Promise<void> {
    const c = await this.exec(['ps', '-a', '--format', '{{json .}}']);
    if (c.code !== 0) { this.error = dockerProblem(c.err); this.loaded = true; this.host.changed(); return; }
    this.error = '';
    this.containers = parseContainers(c.out);
    const i = await this.exec(['images', '--format', '{{json .}}']);
    this.images = i.code === 0 ? parseImages(i.out) : [];
    this.sel.containers = Math.max(0, Math.min(this.sel.containers, this.containers.length - 1));
    this.sel.images = Math.max(0, Math.min(this.sel.images, this.images.length - 1));
    this.loaded = true;
    if (this.logs) await this.loadLogs();
    this.host.changed();
  }

  private async loadLogs(): Promise<void> {
    const r = await this.exec(['logs', '--tail', '300', this.logTarget]);
    if (!this.logs) return;
    const follow = this.logs.scroll === 0;
    const text = (r.out + r.err).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r/g, '');
    this.logs.lines = text.split('\n');
    if (follow) this.logs.scroll = 0;
  }

  private current(): Container | undefined { return this.containers[this.sel.containers]; }

  private async act(args: string[], done: string): Promise<void> {
    this.busy = true; this.host.say('Working...');
    const r = await this.exec(args);
    this.busy = false;
    this.host.say(r.code === 0 ? done : dockerProblem(r.err), r.code === 0 ? 'ok' : 'bad');
    await this.refresh();
  }

  key(ev: KeyEvent): boolean {
    const { input } = ev;
    if (this.confirm) {
      const c = this.confirm; this.confirm = null;
      if (input === 'y' || input === 'Y') c.run();
      return false;
    }
    if (this.logs) {
      const l = this.logs;
      if (ev.escape || input === 'q') { this.logs = null; return false; }
      if (ev.upArrow) l.scroll += 1; else if (ev.downArrow) l.scroll = Math.max(0, l.scroll - 1);
      else if (ev.pageUp) l.scroll += 15; else if (ev.pageDown) l.scroll = Math.max(0, l.scroll - 15);
      else if (ev.end) l.scroll = 0; else if (ev.home) l.scroll = Math.max(0, l.lines.length - 1);
      return false;
    }
    if (ev.escape) return true;
    if (ev.tab || input === '1' || input === '2') { this.tab = input === '2' ? 'images' : input === '1' ? 'containers' : this.tab === 'containers' ? 'images' : 'containers'; return false; }
    const list = this.tab === 'containers' ? this.containers : this.images;
    const s = this.sel;
    if (ev.upArrow) s[this.tab] = Math.max(0, s[this.tab] - 1);
    else if (ev.downArrow) s[this.tab] = Math.min(list.length - 1, s[this.tab] + 1);
    else if (input === 'r') void this.refresh();
    else if (this.tab === 'images') {
      const im = this.images[s.images];
      if (input === 'd' && im) this.confirm = { text: `Remove image ${im.name}? y or n`, run: () => void this.act(['rmi', im.id], `Removed ${im.name}.`) };
    } else {
      const c = this.current();
      if (!c) return false;
      if (input === 's') void this.act(['start', c.id], `Started ${c.name}.`);
      else if (input === 'x') void this.act(['stop', c.id], `Stopped ${c.name}.`);
      else if (input === 't') void this.act(['restart', c.id], `Restarted ${c.name}.`);
      else if (input === 'd') this.confirm = { text: `Remove container ${c.name}${c.state === 'running' ? ' (it is running)' : ''}? y or n`, run: () => void this.act(['rm', '-f', c.id], `Removed ${c.name}.`) };
      else if (ev.return || input === 'l') { this.logTarget = c.id; this.logs = { title: c.name, lines: ['Loading...'], scroll: 0 }; void this.loadLogs().then(() => this.host.changed()); }
    }
    return false;
  }

  mouse(_x: number, y: number, button: number, release: boolean): void {
    if (release || button !== 0 || this.logs || this.confirm) return;
    if (y === 1) { this.tab = this.tab === 'containers' ? 'images' : 'containers'; return; }
    const i = y - 3;
    const list = this.tab === 'containers' ? this.containers : this.images;
    if (i < 0 || i >= list.length) return;
    this.sel[this.tab] = i;
    const same = this.lastClick === i; this.lastClick = i;
    if (same && this.tab === 'containers') this.key({ input: '', return: true } as KeyEvent);
  }

  rows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    if (this.logs) return this.logRows(p, width, height);
    const out: Row[] = [];
    const tab = (name: string, on: boolean): Seg => ({ t: ` ${name} `, c: on ? p.onAccent : p.muted, bg: on ? p.accent : bg, b: on });
    out.push([tab('Containers', this.tab === 'containers'), { t: ' ', c: p.text, bg }, tab('Images', this.tab === 'images'), { t: `   ${this.confirm ? '' : this.error ? '' : this.loaded ? '' : 'Loading...'}`, c: p.muted, bg }]);
    if (this.error) {
      out.push([]); out.push([{ t: ' ' + this.error, c: p.error, bg }]);
    } else if (this.tab === 'containers') {
      const nw = Math.min(26, Math.max(8, ...this.containers.map((c) => c.name.length)) + 1);
      const iw = Math.min(30, Math.max(8, ...this.containers.map((c) => c.image.length)) + 2);
      out.push([{ t: ' ' + 'NAME'.padEnd(nw + 2) + 'IMAGE'.padEnd(iw + 1) + 'STATUS'.padEnd(24) + 'PORTS', c: p.muted, bg, b: true }]);
      const room = Math.max(1, height - 4);
      const top = Math.max(0, Math.min(this.sel.containers - Math.floor(room / 2), this.containers.length - room));
      for (let i = top; i < Math.min(this.containers.length, top + room); i++) {
        const c = this.containers[i] as Container;
        const on = i === this.sel.containers;
        const back = on ? p.accent : bg;
        const dot = c.state === 'running' ? p.success : c.state === 'exited' || c.state === 'dead' ? p.error : p.warn;
        out.push(fitRow([
          { t: ' ● ', c: on ? p.onAccent : dot, bg: back },
          { t: truncate(c.name, nw).padEnd(nw), c: on ? p.onAccent : p.text, bg: back, b: true },
          { t: ' ' + truncate(c.image, iw).padEnd(iw), c: on ? p.onAccent : p.info, bg: back },
          { t: truncate(c.status, 23).padEnd(24), c: on ? p.onAccent : p.text, bg: back },
          { t: c.ports, c: on ? p.onAccent : p.muted, bg: back },
        ], width, { t: '', bg: back }));
      }
      if (!this.containers.length && this.loaded) out.push([{ t: ' No containers. Start one with: docker run ...', c: p.muted, bg }]);
    } else {
      out.push([{ t: ' ' + 'IMAGE'.padEnd(46) + 'SIZE'.padEnd(12) + 'CREATED', c: p.muted, bg, b: true }]);
      const room = Math.max(1, height - 4);
      const top = Math.max(0, Math.min(this.sel.images - Math.floor(room / 2), this.images.length - room));
      for (let i = top; i < Math.min(this.images.length, top + room); i++) {
        const im = this.images[i] as Image;
        const on = i === this.sel.images;
        const back = on ? p.accent : bg;
        out.push(fitRow([{ t: ' ' + truncate(im.name, 44).padEnd(46), c: on ? p.onAccent : p.text, bg: back, b: true }, { t: im.size.padEnd(12), c: on ? p.onAccent : p.info, bg: back }, { t: im.created, c: on ? p.onAccent : p.muted, bg: back }], width, { t: '', bg: back }));
      }
      if (!this.images.length && this.loaded) out.push([{ t: ' No images.', c: p.muted, bg }]);
    }
    while (out.length < height - 1) out.push([]);
    out.length = height - 1;
    out.push(fitRow([{ t: ' ' + (this.confirm?.text ?? ''), c: p.warn, bg, b: true }], width, { t: '', bg }));
    return out;
  }

  private logRows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const l = this.logs as NonNullable<DockerApp['logs']>;
    const room = Math.max(1, height - 1);
    const all = l.lines[l.lines.length - 1] === '' ? l.lines.slice(0, -1) : l.lines;
    const end = Math.max(0, all.length - l.scroll);
    const out: Row[] = [[{ t: ` Logs of ${l.title}`, c: p.accent, bg, b: true }, { t: l.scroll ? `  ${l.scroll} lines up. End goes to the newest.` : '  newest', c: p.muted, bg }]];
    for (const line of all.slice(Math.max(0, end - room + 1), end)) out.push(fitRow([{ t: ' ' + line, c: /error|fatal|panic|exception/i.test(line) ? p.error : /warn/i.test(line) ? p.warn : p.text, bg }], width, { t: '', bg }));
    while (out.length < height) out.push([]);
    return out.slice(0, height);
  }
}
