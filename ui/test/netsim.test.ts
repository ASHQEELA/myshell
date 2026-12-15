import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NetSimApp, captureLines, icon } from '../src/sim/app.js';
import type { AppHost } from '../src/apps/base.js';
import { PALETTES } from '../src/theme.js';

const P = PALETTES.default!;
const k = (input = '', more: Record<string, unknown> = {}) => ({ input, ...more }) as never;
const text = (app: NetSimApp, w = 100, h = 30) => app.rows(P, w, h).map((r) => r.map((g) => g.t).join('')).join('\n');

let home = '';
let old: Record<string, string | undefined> = {};
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'sim-'));
  old = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home; process.env.USERPROFILE = home;
});
afterEach(() => {
  process.env.HOME = old.HOME; if (old.USERPROFILE === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = old.USERPROFILE;
  rmSync(home, { recursive: true, force: true });
});
const mk = () => new NetSimApp({ cwd: () => home, say() {}, changed() {}, engine: {} } as unknown as AppHost);
const type = (app: NetSimApp, s: string) => { for (const c of s) app.key(k(c)); };

describe('network simulator app', () => {
  it('starts with the basic lab and draws it at the right height', () => {
    const app = mk();
    expect(app.sim.devices.length).toBe(3);
    expect(app.rows(P, 100, 30).length).toBe(30);
    expect(text(app)).toContain('PC1');
  });

  it('adds a device, links two devices and pings', () => {
    const app = mk();
    app.loadExample('basic', false);
    app.key(k('', { downArrow: true })); app.key(k('', { downArrow: true })); app.key(k('', { downArrow: true }));
    const n = app.sim.devices.length;
    app.cursor = { x: 5, y: 2 };
    app.key(k('a')); app.key(k('p'));
    expect(app.sim.devices.length).toBe(n + 1);
    const created = app.sim.devices[n]!;
    app.cursor = { x: 5, y: 2 };
    app.key(k('l'));
    const sw = app.sim.devices.find((d) => d.kind === 'switch')!;
    app.cursor = { x: sw.x, y: sw.y };
    app.key(k('', { return: true }));
    expect(created.ifaces[0]!.peer).toBeTruthy();
  });

  it('opens a device window, runs a command and returns to the map', () => {
    const app = mk();
    const d = app.sim.devices.find((x) => x.kind === 'pc')!;
    app.cursor = { x: d.x, y: d.y };
    app.key(k('', { return: true }));
    expect(app.session).toBeTruthy();
    type(app, 'ipconfig');
    app.key(k('', { return: true }));
    expect(text(app)).toContain('IPv4');
    app.key(k('', { escape: true }));
    expect(app.session).toBeNull();
  });

  it('pings between devices and steps through the packets', () => {
    const app = mk();
    const pcs = app.sim.devices.filter((x) => x.kind === 'pc');
    app.cursor = { x: pcs[0]!.x, y: pcs[0]!.y };
    app.key(k('p'));
    app.cursor = { x: pcs[1]!.x, y: pcs[1]!.y };
    app.key(k('', { return: true }));
    expect(app.msg.text).toContain('!');
    app.key(k('e'));
    expect(app.step).toBe(0);
    expect(text(app)).toContain('Packet 1 of');
    app.key(k('', { rightArrow: true }));
    expect(app.step).toBe(1);
    app.key(k('', { escape: true }));
    expect(app.step).toBe(-1);
  });

  it('loads a lab, shows the goal and saves and reloads a map', () => {
    const app = mk();
    app.loadExample('static');
    expect(app.popup).toBeTruthy();
    expect(text(app)).toContain('Esc closes');
    app.key(k('', { escape: true }));
    expect(app.popup).toBeNull();
    app.key(k('w')); type(app, 'mine'); app.key(k('', { return: true }));
    app.loadExample('basic', false);
    expect(app.load('mine')).toBe(true);
    expect(app.sim.devices.length).toBe(4);
    expect(app.lab.length).toBeGreaterThan(0);
    const again = mk();
    expect(again.sim.devices.length).toBe(3);
  });

  it('deletes a device after confirmation and leaves with Escape', () => {
    const app = mk();
    const n = app.sim.devices.length;
    const d = app.sim.devices[0]!;
    app.cursor = { x: d.x, y: d.y };
    app.key(k('x')); app.key(k('y'));
    expect(app.sim.devices.length).toBe(n - 1);
    expect(app.key(k('', { escape: true }))).toBe(true);
  });

  it('draws each kind of device with its own icon', () => {
    const app = mk();
    app.loadExample('dhcpserver', false);
    const t = text(app, 100, 34);
    expect(t).toContain('[=======]'); // the server rack
    expect(t).toContain('╔══'); // the switch
    expect(t).toContain('┬┬'); // the PC stand
    app.loadExample('router', false);
    expect(text(app, 100, 34)).toContain('←──┼──→');
    const r = app.sim.devices.find((d) => d.kind === 'router')!;
    r.pools = [{ name: 'x', net: 1, mask: 1, gateway: 0, dns: 0 }];
    r.ifaces[0]!.aclIn = '100';
    expect(icon(r)[3]).toContain('DHCP ACL');
    for (const d of app.sim.devices) for (const row of icon(d)) expect([...row].length).toBe(12);
  });

  it('adds a server with v', () => {
    const app = mk();
    app.cursor = { x: 5, y: 2 };
    app.key(k('a')); app.key(k('v'));
    expect(app.sim.devices.at(-1)?.kind).toBe('server');
    expect(app.sim.devices.at(-1)?.name).toBe('Server0');
  });
});

describe('exporting, importing and the packet list', () => {
  it('exports a map to a file and imports it again', () => {
    const app = mk();
    app.loadExample('router', false);
    const count = app.sim.devices.length;
    app.exportTo('lab.netsim.json');
    expect(existsSync(join(home, 'lab.netsim.json'))).toBe(true);
    const other = mk();
    other.loadExample('basic', false);
    other.importFrom('lab.netsim.json');
    expect(other.sim.devices.length).toBe(count);
    expect(other.msg.text).toContain(`Imported ${count} devices`);
    expect(other.name).toBe('lab');
  });
  it('does not overwrite a file and explains a bad one', () => {
    const app = mk();
    app.exportTo('a.json');
    app.exportTo('a.json');
    expect(app.msg.text).toContain('already exists');
    writeFileSync(join(home, 'bad.json'), '{nope');
    app.importFrom('bad.json');
    expect(app.msg.text).toContain('Could not import');
    app.importFrom('missing.json');
    expect(app.msg.text).toContain('no such file');
    writeFileSync(join(home, 'empty.json'), JSON.stringify({ devices: [] }));
    app.importFrom('empty.json');
    expect(app.msg.text).toContain('no devices');
  });
  it('asks for the file names from the map keys', () => {
    const app = mk();
    app.key(k('f'));
    expect(app.prompt?.label).toBe('Export to file');
    app.key(k('', { escape: true }));
    app.key(k('i'));
    expect(app.prompt?.label).toBe('Import from file');
  });
  it('lists every frame of the last ping and scrolls the list', () => {
    const app = mk();
    expect(captureLines(app.sim)[0]).toContain('No packets yet');
    const pcs = app.sim.devices.filter((d) => d.kind === 'pc');
    const dst = pcs[1]!.ifaces.find((i) => i.ip)!;
    app.sim.ping(pcs[0]!.id, dst.ip, 2);
    const lines = captureLines(app.sim);
    expect(lines.length).toBeGreaterThan(4);
    expect(lines.some((l) => /ICMP echo request/.test(l))).toBe(true);
    expect(lines.some((l) => /ARP/.test(l))).toBe(true);
    expect(lines[0]).toMatch(/^[\s\u00a0]*1  \S+ > \S+  /);
    app.key(k('t'));
    expect(app.popup?.title).toBe('Packets');
    app.popup!.lines = Array.from({ length: 60 }, (_, i) => `line ${i}`);
    app.key(k(' '));
    expect(app.popup!.scroll).toBe(8);
    expect(text(app, 100, 20)).toContain('↑↓ scroll');
    app.key(k('', { escape: true }));
    expect(app.popup).toBeNull();
  });
});
