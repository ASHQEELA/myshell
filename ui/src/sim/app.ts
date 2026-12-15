import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import { fitRow, truncate, type Row, type Seg } from '../text.js';
import { Cli } from './cli.js';
import { Sim, isHost, shortIface, type Device, type SimEvent } from './engine.js';
import { EXAMPLES } from './examples.js';
import { fmtIp, maskLen } from './net.js';
import { errorText, resolvePath, type App, type AppHost } from '../apps/base.js';

const CW = 16; // a grid cell is 16 columns wide and 5 rows high
const CH = 6;
const BOX = 12;

interface Cell { ch: string; c: string; bg?: string; b?: boolean }
type Tone = 'ok' | 'bad' | 'warn' | 'muted';

interface Session { cli: Cli; lines: string[]; input: string; hist: string[]; hpos: number; scroll: number }
type Pending = { kind: 'add' } | { kind: 'link' | 'unlink' | 'ping'; from: string } | { kind: 'move'; id: string } | { kind: 'delete'; id: string } | { kind: 'new' } | null;

export const simDir = (): string => join(process.env.HOME || process.env.USERPROFILE || homedir(), '.myshell', 'sim');

export class NetSimApp implements App {
  kind = 'sim' as const;
  sim: Sim = new Sim();
  name = 'last';
  lab: string[] = [];
  cursor = { x: 0, y: 0 };
  cam = { x: 0, y: 0 };
  pending: Pending = null;
  prompt: { label: string; value: string; run: (v: string) => void } | null = null;
  menu: { title: string; items: Array<{ label: string; run: () => void }>; sel: number } | null = null;
  popup: { title: string; lines: string[]; scroll?: number } | null = null;
  msg: { text: string; tone: Tone } = { text: '', tone: 'muted' };
  step = -1; // the event being shown. -1 when not stepping
  session: Session | null = null;
  private sessions = new Map<string, Session>();
  private cols = 6;
  private rowsN = 3;
  private lastClick = '';

  constructor(private host: AppHost) {
    if (!this.load('last')) this.loadExample('basic', false);
    if (!this.sim.devices.length) this.loadExample('basic', false);
  }

  title(): string { return 'Network simulator'; }
  hint(): string { return `${this.sim.devices.length} devices`; }

  keys(): Array<[string, string]> {
    if (this.session) return [['Enter', 'run'], ['Tab', 'complete'], ['?', 'help'], ['↑↓', 'history'], ['Esc', 'back to map']];
    if (this.prompt) return [['Enter', 'ok'], ['Esc', 'cancel']];
    if (this.menu) return [['↑↓', 'pick'], ['Enter', 'open'], ['Esc', 'cancel']];
    if (this.popup) return [['↑↓', 'scroll'], ['Esc', 'close']];
    if (this.step >= 0) return [['← →', 'step'], ['Esc', 'stop stepping']];
    if (this.pending) return [['Enter', 'choose here'], ['Esc', 'cancel']];
    return [['arrows', 'move'], ['a', 'add'], ['Enter', 'open'], ['l', 'link'], ['p', 'ping'], ['e', 'step'], ['t', 'packet list'], ['f', 'export'], ['i', 'import'], ['m', 'move'], ['x', 'delete'], ['o', 'labs'], ['g', 'goal'], ['?', 'help'], ['Esc', 'leave']];
  }

  // ---- saving
  private file(name: string): string { return join(simDir(), `${name.replace(/[^A-Za-z0-9_-]/g, '_')}.json`); }

  save(name = this.name): boolean {
    try {
      mkdirSync(simDir(), { recursive: true });
      writeFileSync(this.file(name), JSON.stringify({ lab: this.lab, ...(this.sim.toJSON() as object) }), 'utf8');
      return true;
    } catch { return false; }
  }

  load(name: string): boolean {
    try {
      const f = this.file(name);
      if (!existsSync(f)) return false;
      const data = JSON.parse(readFileSync(f, 'utf8')) as { lab?: string[] };
      this.sim = Sim.fromJSON(data);
      this.lab = Array.isArray(data.lab) ? data.lab : [];
      this.afterLoad(name);
      return true;
    } catch (e) { this.say(`Could not open ${name}: ${errorText(e)}`, 'bad'); return false; }
  }

  /** Write the map to a file you can share. An existing file is never overwritten. */
  exportTo(path: string): void {
    const v = path.trim();
    if (!v) { this.say('Type a file name.', 'warn'); return; }
    const full = resolvePath(this.host.cwd(), v);
    if (existsSync(full)) { this.say(`${v} already exists. Pick another name.`, 'bad'); return; }
    try {
      writeFileSync(full, JSON.stringify({ lab: this.lab, ...(this.sim.toJSON() as object) }, null, 2), 'utf8');
      this.say(`Exported to ${v}.`, 'ok');
    } catch (e) { this.say(`Could not export: ${errorText(e)}`, 'bad'); }
  }

  /** Open a map from a file made by export. The map you had is saved first as the last one. */
  importFrom(path: string): void {
    const v = path.trim();
    if (!v) { this.say('Type a file name.', 'warn'); return; }
    const full = resolvePath(this.host.cwd(), v);
    if (!existsSync(full)) { this.say(`${v}: no such file.`, 'bad'); return; }
    try {
      const data = JSON.parse(readFileSync(full, 'utf8')) as { lab?: unknown };
      const sim = Sim.fromJSON(data);
      if (!sim.devices.length) throw new Error('the file has no devices');
      this.save();
      this.sim = sim;
      this.lab = Array.isArray(data.lab) ? data.lab.filter((x): x is string => typeof x === 'string') : [];
      this.afterLoad(basename(v).replace(/\.netsim\.json$|\.json$/i, '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 30) || 'imported');
      this.save();
      this.say(`Imported ${sim.devices.length} devices from ${v}.`, 'ok');
    } catch (e) { this.say(`Could not import ${v}: ${errorText(e)}`, 'bad'); }
  }

  private afterLoad(name: string): void {
    this.name = name; this.sessions.clear(); this.session = null; this.step = -1; this.pending = null;
    const d = this.sim.devices[0];
    this.cursor = d ? { x: d.x, y: d.y } : { x: 0, y: 0 };
    this.cam = { x: 0, y: 0 };
  }

  loadExample(id: string, announce = true): void {
    const ex = EXAMPLES.find((e) => e.id === id);
    if (!ex) return;
    this.sim = ex.build();
    this.lab = ex.goal;
    this.afterLoad('last');
    this.save();
    if (announce) this.popup = { title: ex.title, lines: ex.goal };
    this.say(`${ex.title}. Press g to read the goal again.`, 'ok');
  }

  private changed(): void { this.save(); this.host.changed(); }
  private say(text: string, tone: Tone = 'muted'): void { this.msg = { text, tone }; }

  private at(x: number, y: number): Device | undefined { return this.sim.devices.find((d) => d.x === x && d.y === y); }
  private current(): Device | undefined { return this.at(this.cursor.x, this.cursor.y); }

  // ---- keys
  key(ev: KeyEvent): boolean {
    if (this.session) return this.cliKey(ev);
    if (this.prompt) { this.promptKey(ev); return false; }
    if (this.menu) { this.menuKey(ev); return false; }
    if (this.popup) {
      if (ev.escape || ev.return || ev.input === 'q') this.popup = null;
      else if (ev.upArrow || ev.input === 'k') this.popup.scroll = Math.max(0, (this.popup.scroll ?? 0) - 1);
      else if (ev.downArrow || ev.input === 'j') this.popup.scroll = (this.popup.scroll ?? 0) + 1;
      else if (ev.pageUp) this.popup.scroll = Math.max(0, (this.popup.scroll ?? 0) - 8);
      else if (ev.pageDown || ev.input === ' ') this.popup.scroll = (this.popup.scroll ?? 0) + 8;
      return false;
    }
    if (this.step >= 0) { this.stepKey(ev); return false; }
    return this.mapKey(ev);
  }

  private promptKey(ev: KeyEvent): void {
    const p = this.prompt as NonNullable<NetSimApp['prompt']>;
    if (ev.escape) this.prompt = null;
    else if (ev.return) { this.prompt = null; p.run(p.value.trim()); }
    else if (ev.backspace || ev.delete) p.value = p.value.slice(0, -1);
    else if (ev.input && !ev.ctrl && !ev.meta) p.value += ev.input;
  }

  private menuKey(ev: KeyEvent): void {
    const m = this.menu as NonNullable<NetSimApp['menu']>;
    if (ev.escape) this.menu = null;
    else if (ev.upArrow) m.sel = Math.max(0, m.sel - 1);
    else if (ev.downArrow) m.sel = Math.min(m.items.length - 1, m.sel + 1);
    else if (ev.return) { this.menu = null; m.items[m.sel]?.run(); }
  }

  private stepKey(ev: KeyEvent): void {
    const n = this.sim.events.length;
    if (ev.escape || ev.input === 'e' || ev.input === 'q') this.step = -1;
    else if (ev.rightArrow || ev.downArrow || ev.input === 'n' || ev.input === ' ') this.step = Math.min(n - 1, this.step + 1);
    else if (ev.leftArrow || ev.upArrow || ev.input === 'b') this.step = Math.max(0, this.step - 1);
    else if (ev.home) this.step = 0;
    else if (ev.end) this.step = n - 1;
  }

  private move(dx: number, dy: number): void {
    const p = this.pending;
    const nx = Math.max(0, this.cursor.x + dx), ny = Math.max(0, this.cursor.y + dy);
    if (p?.kind === 'move') {
      if (this.at(nx, ny) && this.at(nx, ny)?.id !== p.id) { this.say('That cell is taken.', 'warn'); return; }
      const d = this.sim.dev(p.id);
      if (d) { d.x = nx; d.y = ny; }
    }
    this.cursor = { x: nx, y: ny };
    this.keepVisible();
  }

  private keepVisible(): void {
    if (this.cursor.x < this.cam.x) this.cam.x = this.cursor.x;
    if (this.cursor.x >= this.cam.x + this.cols) this.cam.x = this.cursor.x - this.cols + 1;
    if (this.cursor.y < this.cam.y) this.cam.y = this.cursor.y;
    if (this.cursor.y >= this.cam.y + this.rowsN) this.cam.y = this.cursor.y - this.rowsN + 1;
  }

  private mapKey(ev: KeyEvent): boolean {
    const { input } = ev;
    const p = this.pending;
    if (ev.escape) { if (p) { this.pending = null; this.say('Cancelled.'); return false; } return true; }
    if (ev.upArrow) this.move(0, -1);
    else if (ev.downArrow) this.move(0, 1);
    else if (ev.leftArrow) this.move(-1, 0);
    else if (ev.rightArrow) this.move(1, 0);
    else if (p?.kind === 'add') this.addKey(input);
    else if (p?.kind === 'delete') { this.pending = null; if (input === 'y' || input === 'Y') this.deleteDevice(p.id); else this.say('Kept it.'); }
    else if (p?.kind === 'new') { this.pending = null; if (input === 'y' || input === 'Y') { this.sim = new Sim(); this.lab = []; this.afterLoad('last'); this.changed(); this.say('Empty map. Press a to add devices.', 'ok'); } else this.say('Kept your map.'); }
    else if (ev.return || input === 'l' && p && p.kind === 'link' || (input === 'u' && p?.kind === 'unlink')) this.confirmHere(ev);
    else if (p?.kind === 'move') { if (input === 'm') { this.pending = null; this.changed(); this.say('Placed.', 'ok'); } }
    else this.plainKey(ev);
    return false;
  }

  private confirmHere(ev: KeyEvent): void {
    const p = this.pending;
    const d = this.current();
    if (!p) { if (d) this.openCli(d); else this.startAdd(); return; }
    if (p.kind === 'move') { this.pending = null; this.changed(); this.say('Placed.', 'ok'); return; }
    if (!d) { this.say('Move to a device first.', 'warn'); return; }
    void ev;
    if (p.kind === 'link' || p.kind === 'unlink' || p.kind === 'ping') {
      this.pending = null;
      if (p.kind === 'link') this.doLink(p.from, d.id);
      else if (p.kind === 'unlink') this.doUnlink(p.from, d.id);
      else this.doPing(p.from, d.id);
    }
  }

  private plainKey(ev: KeyEvent): void {
    const { input } = ev;
    const d = this.current();
    if (input === 'a') this.startAdd();
    else if (input === 'l' || input === 'u' || input === 'p') {
      if (!d) { this.say('Move onto a device first.', 'warn'); return; }
      this.pending = { kind: input === 'l' ? 'link' : input === 'u' ? 'unlink' : 'ping', from: d.id };
      this.say(`${input === 'l' ? 'Link' : input === 'u' ? 'Unlink' : 'Ping'} from ${d.name}. Move to the other device and press Enter.`, 'warn');
    } else if (input === 'm') { if (d) { this.pending = { kind: 'move', id: d.id }; this.say(`Moving ${d.name}. Use the arrows, then Enter.`, 'warn'); } else this.say('Move onto a device first.', 'warn'); }
    else if (input === 'x' || ev.delete) { if (d) { this.pending = { kind: 'delete', id: d.id }; this.say(`Delete ${d.name} and its links? y or n`, 'warn'); } }
    else if (input === 'r') { if (d) this.prompt = { label: `New name for ${d.name}`, value: '', run: (v) => { const e = this.sim.rename(d.id, v); if (e) this.say(e, 'bad'); else { this.say(`Renamed to ${v}.`, 'ok'); this.changed(); } } }; }
    else if (input === 'e') { if (this.sim.events.length) { this.step = 0; } else this.say('No packets yet. Run a ping from a PC or router first.', 'warn'); }
    else if (input === 'c') { this.sim.events = []; this.say('Packet log cleared.'); }
    else if (input === 't') this.popup = { title: 'Packets', lines: captureLines(this.sim), scroll: 0 };
    else if (input === 'f') this.prompt = { label: 'Export to file', value: `${this.name}.netsim.json`, run: (v) => this.exportTo(v) };
    else if (input === 'i') this.prompt = { label: 'Import from file', value: '', run: (v) => this.importFrom(v) };
    else if (input === 'g') this.popup = { title: 'Goal', lines: this.lab.length ? this.lab : ['No lab is loaded. Press o to open one.'] };
    else if (input === '?') this.popup = { title: 'Network simulator', lines: HELP };
    else if (input === 'o') this.openMenu();
    else if (input === 'w') this.prompt = { label: 'Save as', value: '', run: (v) => { if (!/^[A-Za-z0-9_-]{1,30}$/.test(v)) { this.say('Use letters, digits, dashes and underscores.', 'bad'); return; } this.name = v; this.say(this.save(v) ? `Saved as ${v}. Press o to open it later.` : 'Could not save.', this.save(v) ? 'ok' : 'bad'); } };
    else if (input === 'n') { this.pending = { kind: 'new' }; this.say('Start an empty map? y or n', 'warn'); }
    else if (ev.return) { if (d) this.openCli(d); else this.startAdd(); }
  }

  private startAdd(): void {
    if (this.current()) { this.say('That cell is taken. Move to an empty one.', 'warn'); return; }
    this.pending = { kind: 'add' };
    this.say('Add: p PC, s switch, r router, v server. Esc cancels.', 'warn');
  }

  private addKey(input: string): void {
    const kind = input === 'p' ? 'pc' : input === 's' ? 'switch' : input === 'r' ? 'router' : input === 'v' ? 'server' : null;
    if (!kind) return;
    this.pending = null;
    if (this.current()) { this.say('That cell is taken.', 'warn'); return; }
    const d = this.sim.addDevice(kind, this.cursor.x, this.cursor.y);
    this.say(`Added ${d.name}. Press Enter to open it, l to link it.`, 'ok');
    this.changed();
  }

  private doLink(a: string, b: string): void {
    const r = this.sim.connect(a, b);
    if (typeof r === 'string') { this.say(r, 'bad'); return; }
    this.say(`Linked ${this.sim.dev(a)?.name} ${shortIface(r[0])} to ${this.sim.dev(b)?.name} ${shortIface(r[1])}.`, 'ok');
    this.changed();
  }

  private doUnlink(a: string, b: string): void {
    const n = this.sim.disconnect(a, b);
    this.say(n ? `Removed ${n} link${n > 1 ? 's' : ''}.` : 'Those two are not linked.', n ? 'ok' : 'warn');
    if (n) this.changed();
  }

  private doPing(a: string, b: string): void {
    const src = this.sim.dev(a) as Device, dst = this.sim.dev(b) as Device;
    const target = dst.ifaces.find((i) => i.ip);
    if (src.kind === 'switch') { this.say('A switch has no address to ping from. Pick a PC, server or router.', 'warn'); return; }
    if (!target) { this.say(`${dst.name} has no IP address yet.`, 'warn'); return; }
    const r = this.sim.ping(a, target.ip, 4);
    this.say(`${src.name} to ${dst.name} (${fmtIp(target.ip)}): ${r.marks}  ${r.received} of ${r.sent} replied. Press e to step through the packets.`, r.received ? 'ok' : 'bad');
    this.host.changed();
  }

  private deleteDevice(id: string): void {
    const d = this.sim.dev(id);
    if (!d) return;
    this.sim.removeDevice(id);
    this.sessions.delete(id);
    this.say(`Deleted ${d.name}.`, 'ok');
    this.changed();
  }

  private openMenu(): void {
    const items: Array<{ label: string; run: () => void }> = EXAMPLES.map((e) => ({ label: `Lab: ${e.title}`, run: () => { this.loadExample(e.id); this.host.changed(); } }));
    try {
      for (const f of readdirSync(simDir()).filter((x) => x.endsWith('.json') && x !== 'last.json').sort()) { const n = f.slice(0, -5); items.push({ label: `Saved: ${n}`, run: () => { if (this.load(n)) this.say(`Opened ${n}.`, 'ok'); this.host.changed(); } }); }
    } catch { /* no saved maps yet */ }
    this.menu = { title: 'Open a lab or a saved map', items, sel: 0 };
  }

  // ---- the device window
  private openCli(d: Device): void {
    let s = this.sessions.get(d.id);
    if (!s) { const cli = new Cli(this.sim, d.id); s = { cli, lines: cli.banner(), input: '', hist: [], hpos: 0, scroll: 0 }; this.sessions.set(d.id, s); }
    this.session = s;
  }

  private cliKey(ev: KeyEvent): boolean {
    const s = this.session as Session;
    const { input } = ev;
    if (ev.escape) { this.session = null; this.host.changed(); return false; }
    if (ev.return) {
      const line = s.input;
      s.lines.push(`${s.cli.prompt()} ${line}`);
      if (line.trim()) { s.hist.push(line); }
      s.hpos = s.hist.length; s.input = ''; s.scroll = 0;
      const res = s.cli.exec(line);
      s.lines.push(...res.lines);
      this.changed();
      if (res.close) { this.session = null; this.sessions.delete(s.cli.devId); }
      return false;
    }
    if (ev.backspace || ev.delete) s.input = s.input.slice(0, -1);
    else if (ev.tab) s.input = s.cli.complete(s.input);
    else if (ev.upArrow) { if (s.hpos > 0) { s.hpos--; s.input = s.hist[s.hpos] ?? ''; } }
    else if (ev.downArrow) { if (s.hpos < s.hist.length) { s.hpos++; s.input = s.hist[s.hpos] ?? ''; } }
    else if (ev.pageUp) s.scroll += 8;
    else if (ev.pageDown) s.scroll = Math.max(0, s.scroll - 8);
    else if (ev.ctrl && input === 'l') s.lines = [];
    else if (input === '?' && s.cli.mode !== 'pc') { s.lines.push(`${s.cli.prompt()} ${s.input}?`, ...s.cli.exec(s.input + '?').lines); }
    else if (input && !ev.ctrl && !ev.meta) s.input += input;
    this.host.changed();
    return false;
  }

  // ---- mouse
  mouse(x: number, y: number, button: number, release: boolean): void {
    if (this.session || this.prompt || this.menu || this.popup) return;
    if (release || button !== 0 || y < 1) return;
    const gx = this.cam.x + Math.floor(x / CW), gy = this.cam.y + Math.floor((y - 1) / CH);
    if (gy - this.cam.y >= this.rowsN) return;
    const key = `${gx},${gy}`;
    if (this.pending?.kind === 'move') { this.cursor = { x: gx, y: gy }; return; }
    const same = this.lastClick === key;
    this.cursor = { x: gx, y: gy };
    this.lastClick = key;
    const d = this.current();
    if (same && d && !this.pending && this.step < 0) this.openCli(d);
  }

  // ---- drawing
  rows(p: Palette, width: number, height: number): Row[] {
    if (this.session) return this.cliRows(p, width, height);
    const bg = p.panelBg;
    const events = this.step >= 0;
    const foot = events ? 9 : 3;
    const ch = Math.max(CH, height - foot);
    this.cols = Math.max(2, Math.floor(width / CW));
    this.rowsN = Math.max(1, Math.floor(ch / CH));
    this.keepVisible();
    const cur = events ? this.sim.events[this.step] : undefined;
    const grid: Cell[][] = Array.from({ length: ch }, () => Array.from({ length: width }, () => ({ ch: ' ', c: p.text })));
    const put = (x: number, y: number, c: string, color: string, b = false, back?: string): void => { const row = grid[y]; if (row && x >= 0 && x < width) row[x] = { ch: c, c: color, b, bg: back }; };
    const text = (x: number, y: number, s: string, color: string, b = false, back?: string): void => { let i = 0; for (const c of s) put(x + i++, y, c, color, b, back); };
    const pos = (d: Device): { x: number; y: number } => ({ x: (d.x - this.cam.x) * CW + 2, y: (d.y - this.cam.y) * CH });
    const onScreen = (d: Device): boolean => d.x >= this.cam.x && d.x < this.cam.x + this.cols && d.y >= this.cam.y && d.y < this.cam.y + this.rowsN;

    // links first, so boxes cover their ends
    const seen = new Set<string>();
    for (const a of this.sim.devices) for (const i of a.ifaces) {
      if (!i.peer) continue;
      const b = this.sim.dev(i.peer.dev) as Device;
      const k = [a.id, b.id].sort().join('|') + i.name + i.peer.iface;
      if (seen.has(k) || (!onScreen(a) && !onScreen(b))) continue;
      seen.add(k);
      seen.add([a.id, b.id].sort().join('|') + i.peer.iface + i.name);
      const up = this.sim.linkUp(i);
      const hot = !!cur?.from && !!cur.to && ((cur.from.dev === a.id && cur.to.dev === b.id) || (cur.from.dev === b.id && cur.to.dev === a.id));
      const color = hot ? p.warn : up ? p.success : p.error;
      const path = linkPath(pos(a), pos(b));
      path.cells.forEach((c, n) => {
        const old = grid[c.y]?.[c.x];
        const cross = old && old.ch !== ' ' && old.ch !== c.ch && '─│'.includes(old.ch) && '─│'.includes(c.ch);
        put(c.x, c.y, cross ? '┼' : c.ch, color, hot);
        void n;
      });
      if (hot && path.cells.length) { const m = path.cells[Math.floor(path.cells.length / 2)] as { x: number; y: number }; put(m.x, m.y, '●', p.warn, true); }
    }

    for (const d of this.sim.devices) {
      if (!onScreen(d)) continue;
      const { x, y } = pos(d);
      const here = d.x === this.cursor.x && d.y === this.cursor.y;
      const involved = cur && (cur.dev === d.id || cur.from?.dev === d.id || cur.to?.dev === d.id);
      const border = involved ? p.warn : here ? p.accent : this.pending && 'from' in this.pending && this.pending.from === d.id ? p.success : p.border;
      const back = here ? p.selectBg : bg;
      const art = icon(d);
      const glyph = d.kind === 'pc' ? p.text : d.kind === 'switch' ? p.info : d.kind === 'server' ? p.success : p.warn;
      art.forEach((line, r) => {
        let k = 0;
        for (const ch of line) {
          const frame = '╭╮╰╯─│┌┐└┘├┤╔╗╚╝═║┬';
          const inName = r === 1 && k >= 2 && k < 11;
          put(x + k, y + r, ch, inName ? p.text : frame.includes(ch) ? border : glyph, inName ? here : false, inName ? back : undefined);
          k++;
        }
      });
      const first = d.ifaces.find((i) => i.ip);
      const label = d.kind === 'switch' ? `${Object.keys(d.vlans).length} vlan${Object.keys(d.vlans).length > 1 ? 's' : ''}` : first ? `${fmtIp(first.ip)}/${maskLen(first.mask)}` : 'no address';
      text(x - 1, y + 4, label.slice(0, CW - 1), p.muted);
    }

    // the cursor on an empty cell
    if (!this.current()) {
      const x = (this.cursor.x - this.cam.x) * CW + 2, y = (this.cursor.y - this.cam.y) * CH;
      if (this.cursor.x >= this.cam.x && this.cursor.y >= this.cam.y && y + 2 < ch) { text(x, y + 1, '[', p.accent, true); text(x + BOX / 2 - 1, y + 1, this.pending?.kind === 'add' ? '+' : '·', p.accent, true); text(x + BOX - 1, y + 1, ']', p.accent, true); }
    }

    if (!this.sim.devices.length) text(3, 1, 'Empty map. Press a to add a PC, switch or router.', p.muted);
    if (this.popup) this.drawPopup(grid, width, ch, p, put, text);
    if (this.menu) this.drawMenu(grid, width, ch, p, put, text);

    const out: Row[] = [];
    out.push([{ t: ` ${this.lab.length ? 'Lab' : 'Map'}: ${this.name === 'last' ? 'current' : this.name}`, c: p.accent, bg, b: true }, { t: `   ${this.sim.devices.length} devices, ${this.linkCount()} links`, c: p.muted, bg }]);
    for (const row of grid) out.push(compose(row, bg));
    out.push(fitRow(this.detailRow(p, bg), width, { t: '', bg }));
    if (events) for (const r of this.eventRows(p, width, bg)) out.push(r);
    out.push(this.statusRow(p, width, bg));
    return out.slice(0, height);
  }

  private linkCount(): number { let n = 0; for (const d of this.sim.devices) for (const i of d.ifaces) if (i.peer) n++; return n / 2; }

  private detailRow(p: Palette, bg: string): Row {
    const d = this.current();
    if (!d) return [{ t: ' Empty cell. Press a to add a device here.', c: p.muted, bg }];
    const segs: Seg[] = [{ t: ` ${d.name}`, c: p.accent, bg, b: true }, { t: `  ${d.kind}  `, c: p.muted, bg }];
    for (const i of d.ifaces.filter((x) => x.peer || x.ip).slice(0, 5)) {
      const up = this.sim.linkUp(i);
      segs.push({ t: `${shortIface(i.name)}`, c: up ? p.success : p.error, bg }, { t: `${i.ip ? ' ' + fmtIp(i.ip) : ''}${d.kind === 'switch' && i.vlan !== 1 ? ' v' + i.vlan : ''}  `, c: p.muted, bg });
    }
    if (isHost(d.kind) && d.gateway) segs.push({ t: `gw ${fmtIp(d.gateway)}`, c: p.muted, bg });
    return segs;
  }

  private eventRows(p: Palette, width: number, bg: string): Row[] {
    const evs = this.sim.events;
    const out: Row[] = [[{ t: ` Packet ${this.step + 1} of ${evs.length}`, c: p.accent, bg, b: true }, { t: '   left and right step, Esc stops', c: p.muted, bg }]];
    const start = Math.max(0, Math.min(this.step - 1, evs.length - 4));
    for (let i = start; i < Math.min(evs.length, start + 4); i++) {
      const e = evs[i] as SimEvent;
      const on = i === this.step;
      out.push(fitRow([{ t: on ? ' > ' : '   ', c: p.accent, bg: on ? p.selectBg : bg, b: true }, { t: `${String(e.n).padStart(2)} `, c: p.muted, bg: on ? p.selectBg : bg }, { t: e.text, c: e.kind === 'drop' ? p.error : e.kind === 'info' ? p.muted : p.text, bg: on ? p.selectBg : bg, b: on }], width, { t: '', bg: on ? p.selectBg : bg }));
    }
    while (out.length < 6) out.push([]);
    return out;
  }

  private statusRow(p: Palette, width: number, bg: string): Row {
    if (this.prompt) return [{ t: ` ${this.prompt.label}: ${this.prompt.value}▏`, c: p.accent, bg, b: true }];
    const c = this.msg.tone === 'ok' ? p.success : this.msg.tone === 'bad' ? p.error : this.msg.tone === 'warn' ? p.warn : p.muted;
    return [{ t: ' ' + truncate(this.msg.text || 'Press ? for help, o to open a lab.', Math.max(10, width - 2)), c, bg }];
  }

  private drawPopup(grid: Cell[][], width: number, ch: number, p: Palette, put: (x: number, y: number, c: string, color: string, b?: boolean, back?: string) => void, text: (x: number, y: number, s: string, color: string, b?: boolean, back?: string) => void): void {
    const pop = this.popup as NonNullable<NetSimApp['popup']>;
    const inner = Math.min(width - 6, Math.max(30, ...pop.lines.map((l) => l.length + 2), pop.title.length + 4));
    const all = pop.lines.flatMap((l) => wrap(l, inner - 2));
    const h = Math.min(ch, all.length + 4);
    const room = h - 3;
    pop.scroll = Math.max(0, Math.min(pop.scroll ?? 0, Math.max(0, all.length - room)));
    const lines = all.slice(pop.scroll);
    const more = all.length > room;
    const x0 = Math.max(0, Math.floor((width - inner - 2) / 2)), y0 = Math.max(0, Math.floor((ch - h) / 2));
    for (let y = 0; y < h; y++) for (let x = 0; x < inner + 2; x++) put(x0 + x, y0 + y, ' ', p.text, false, p.selectBg);
    text(x0, y0, '┌' + '─'.repeat(inner) + '┐', p.accent, false, p.selectBg);
    text(x0 + 2, y0, ` ${pop.title} `, p.accent, true, p.selectBg);
    for (let i = 0; i < h - 3; i++) { put(x0, y0 + 1 + i, '│', p.accent, false, p.selectBg); put(x0 + inner + 1, y0 + 1 + i, '│', p.accent, false, p.selectBg); text(x0 + 2, y0 + 1 + i, lines[i] ?? '', p.text, false, p.selectBg); }
    text(x0, y0 + h - 2, '└' + '─'.repeat(inner) + '┘', p.accent, false, p.selectBg);
    text(x0 + 2, y0 + h - 2, more ? ` ↑↓ scroll  ${Math.min(all.length, pop.scroll + room)}/${all.length}  Esc closes ` : ' Esc closes ', p.muted, false, p.selectBg);
    void grid;
  }

  private drawMenu(grid: Cell[][], width: number, ch: number, p: Palette, put: (x: number, y: number, c: string, color: string, b?: boolean, back?: string) => void, text: (x: number, y: number, s: string, color: string, b?: boolean, back?: string) => void): void {
    const m = this.menu as NonNullable<NetSimApp['menu']>;
    const inner = Math.min(width - 6, Math.max(34, ...m.items.map((i) => i.label.length + 4), m.title.length + 4));
    const h = Math.min(ch, m.items.length + 3);
    const x0 = Math.max(0, Math.floor((width - inner - 2) / 2)), y0 = Math.max(0, Math.floor((ch - h) / 2));
    for (let y = 0; y < h; y++) for (let x = 0; x < inner + 2; x++) put(x0 + x, y0 + y, ' ', p.text, false, p.panelBg);
    text(x0, y0, '┌' + '─'.repeat(inner) + '┐', p.accent, false, p.panelBg);
    text(x0 + 2, y0, ` ${m.title} `, p.accent, true, p.panelBg);
    const room = h - 2;
    const top = Math.max(0, Math.min(m.sel - room + 1, m.items.length - room));
    for (let i = 0; i < room; i++) {
      const it = m.items[top + i];
      put(x0, y0 + 1 + i, '│', p.accent, false, p.panelBg); put(x0 + inner + 1, y0 + 1 + i, '│', p.accent, false, p.panelBg);
      if (it) text(x0 + 1, y0 + 1 + i, (' ' + it.label).padEnd(inner).slice(0, inner), top + i === m.sel ? p.onAccent : p.text, top + i === m.sel, top + i === m.sel ? p.accent : p.panelBg);
    }
    text(x0, y0 + h - 1, '└' + '─'.repeat(inner) + '┘', p.accent, false, p.panelBg);
    void grid;
  }

  private cliRows(p: Palette, width: number, height: number): Row[] {
    const s = this.session as Session;
    const bg = p.panelBg;
    const d = s.cli.dev;
    const room = Math.max(1, height - 2);
    const all = [...s.lines];
    const end = Math.max(0, all.length - s.scroll);
    const view = all.slice(Math.max(0, end - room + 1), end);
    const rows: Row[] = [[{ t: ` ${d.name}`, c: p.accent, bg, b: true }, { t: `  ${isHost(d.kind) ? 'Command prompt' : 'Command line'}   Esc goes back to the map`, c: p.muted, bg }]];
    for (const l of view) {
      const c = l.startsWith('%LINK') || l.startsWith('%LINEPROTO') ? p.warn : l.startsWith('% ') ? p.error : /^[^\s]+[>#)]/.test(l) || l.startsWith('C:\\>') ? p.accent : p.text;
      rows.push(fitRow([{ t: ' ' + l, c, bg }], width, { t: '', bg }));
    }
    while (rows.length < height - 1) rows.push([]);
    rows.length = height - 1;
    rows.push([{ t: ` ${s.cli.prompt()} `, c: p.accent, bg, b: true }, { t: s.input, c: p.text, bg }, { t: '▏', c: p.accent, bg }]);
    return rows;
  }
}

/** Four rows of twelve cells. A monitor for a PC, a rack for a server, a flat box with ports for a switch and a box with crossing arrows for a router. */
export function icon(d: Device): string[] {
  const n = d.name.slice(0, 9).padEnd(9);
  const name = `│ ${n}│`;
  if (d.kind === 'pc') return ['╭──────────╮', name, '╰────┬┬────╯', '   ━━━━━━   '];
  if (d.kind === 'switch') return ['╔══════════╗', `║ ${n}║`, '║ • • • • •║', '╚══════════╝'];
  if (d.kind === 'server') {
    const bay = (d.pools ?? []).length ? '[ DHCP  ]' : '[=======]';
    return ['┌──────────┐', name, '├[=======]•┤', `└${bay}•┘`];
  }
  const flags = [(d.pools ?? []).length ? 'DHCP' : '', d.ifaces.some((i) => i.aclIn || i.aclOut) ? 'ACL' : ''].filter(Boolean).join(' ');
  const base = flags ? `╰${(' ' + flags + ' ').padEnd(10, '─')}╯` : '╰──────────╯';
  return ['╭──────────╮', name, '│ ←──┼──→  │', base];
}

const HELP = [
  'Build a network on the map, then open a device to configure it.',
  '',
  'Map keys',
  'a add device (p PC, s switch, r router, v server)   Enter open device   l link   u unlink',
  'p ping from a device to another   m move   x delete   r rename',
  'e step through the packets of the last ping or traceroute   t list them all',
  'f export the map to a file   i import a map from a file',
  'o open a lab or a saved map   w save   n new empty map   g goal',
  '',
  'In a device window',
  'Routers and switches use Cisco commands: enable, configure terminal,',
  'interface gi0/0, ip address, no shutdown, ip route, vlan, show ... and ?',
  'PCs use: ip 10.0.0.2/24 10.0.0.1, ipconfig, ping, tracert, arp -a.',
];

function wrap(s: string, w: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of s.split(' ')) {
    if (line && (line + ' ' + word).length > w) { out.push(line); line = word; } else line = line ? line + ' ' + word : word;
  }
  out.push(line);
  return out;
}

function compose(cells: Cell[], bg: string): Row {
  const row: Row = [];
  for (const c of cells) {
    const back = c.bg ?? bg;
    const last = row[row.length - 1];
    if (last && last.c === c.c && last.bg === back && !!last.b === !!c.b) last.t += c.ch;
    else row.push({ t: c.ch, c: c.c, bg: back, b: c.b });
  }
  return row;
}

/** The cells of a link between two boxes. Boxes on one row join side to side. Others join down from the upper box, along the row above the lower box, then down into it. */
export function linkPath(a: { x: number; y: number }, b: { x: number; y: number }): { cells: Array<{ x: number; y: number; ch: string }> } {
  const cells: Array<{ x: number; y: number; ch: string }> = [];
  const mid = Math.floor(BOX / 2);
  if (a.y === b.y) {
    const [l, r] = a.x < b.x ? [a, b] : [b, a];
    for (let x = l.x + BOX; x < r.x; x++) cells.push({ x, y: l.y + 1, ch: '─' });
    return { cells };
  }
  const [u, l] = a.y < b.y ? [a, b] : [b, a];
  const ux = u.x + mid, lx = l.x + mid;
  const bus = l.y - 1;
  const top = u.y + 5;
  if (ux === lx) {
    for (let y = top; y <= bus; y++) cells.push({ x: ux, y, ch: '│' });
    return { cells };
  }
  for (let y = top; y < bus; y++) cells.push({ x: ux, y, ch: '│' });
  const right = lx > ux;
  cells.push({ x: ux, y: bus, ch: right ? '└' : '┘' });
  const [x0, x1] = right ? [ux + 1, lx - 1] : [lx + 1, ux - 1];
  for (let x = x0; x <= x1; x++) cells.push({ x, y: bus, ch: '─' });
  cells.push({ x: lx, y: bus, ch: right ? '┐' : '┌' });
  return { cells };
}

/** One line for every frame of the last run: who sent it to whom, and what it was. */
export function captureLines(sim: Sim): string[] {
  const sends = sim.events.filter((e) => e.kind === 'send' || e.kind === 'drop');
  if (!sends.length) return ['No packets yet. Run a ping or a traceroute first.'];
  const nameOf = (id: string): string => sim.dev(id)?.name ?? '?';
  const pad = String(sends.length).length;
  return sends.map((e, i) => {
    const num = String(i + 1).padStart(pad, '\u00a0'); // a plain space would be dropped when the popup wraps text
    if (e.kind === 'drop') return `${num}  x  ${e.text}`;
    const what = e.text.includes(': ') ? e.text.slice(e.text.indexOf(': ') + 2) : e.text;
    return `${num}  ${nameOf(e.from?.dev ?? e.dev)} > ${nameOf(e.to?.dev ?? e.dev)}  ${what}`;
  });
}
