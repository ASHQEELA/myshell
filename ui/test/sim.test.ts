import { describe, expect, it } from 'vitest';
import { Cli } from '../src/sim/cli.js';
import { EXAMPLES } from '../src/sim/examples.js';
import { Sim } from '../src/sim/engine.js';
import { fmtIp, isUsableHost, lenToMask, maskLen, parseAddrMask, parseIp } from '../src/sim/net.js';

const ex = (id: string) => (EXAMPLES.find((e) => e.id === id) as (typeof EXAMPLES)[number]).build();
const run = (s: Sim, name: string, ...lines: string[]) => {
  const c = new Cli(s, (s.byName(name) as { id: string }).id);
  const out: string[] = [];
  for (const l of lines) out.push(...c.exec(l).lines);
  return out;
};

describe('ip helpers', () => {
  it('parses and formats', () => {
    expect(parseIp('192.168.1.1')).toBe(3232235777);
    expect(fmtIp(3232235777)).toBe('192.168.1.1');
    expect([parseIp('256.1.1.1'), parseIp('1.2.3'), parseIp('a.b.c.d')]).toEqual([null, null, null]);
  });
  it('checks masks and hosts', () => {
    expect(maskLen(parseIp('255.255.255.0') as number)).toBe(24);
    expect(maskLen(parseIp('255.0.255.0') as number)).toBe(-1);
    expect(lenToMask(0)).toBe(0);
    expect(parseAddrMask('10.0.0.1/8')).toEqual({ ip: 167772161, mask: parseIp('255.0.0.0') });
    expect(typeof parseAddrMask('10.0.0.1')).toBe('string');
    expect(isUsableHost(parseIp('10.0.0.0') as number, lenToMask(24))).toBe(false);
    expect(isUsableHost(parseIp('10.0.0.255') as number, lenToMask(24))).toBe(false);
    expect(isUsableHost(parseIp('10.0.0.5') as number, lenToMask(24))).toBe(true);
  });
});

describe('simulator', () => {
  it('pings across a switch. The first echo waits for ARP', () => {
    const s = ex('basic');
    const r = s.ping(s.byName('PC0')!.id, parseIp('192.168.1.11')!);
    expect(r.marks).toBe('.!!!');
    expect(s.events.some((e) => e.text.includes('ARP who has'))).toBe(true);
    const sw = s.byName('Switch0')!;
    expect(sw.macTable.length).toBe(2);
  });
  it('routes between two networks', () => {
    const s = ex('router');
    expect(s.ping(s.byName('PC0')!.id, parseIp('10.0.0.10')!).marks).toBe('..!!');
    expect(s.ping(s.byName('PC0')!.id, parseIp('10.0.0.10')!).marks).toBe('!!!!');
  });
  it('says unreachable without a gateway', () => {
    const s = ex('router');
    s.byName('PC0')!.gateway = 0;
    expect(s.ping(s.byName('PC0')!.id, parseIp('10.0.0.10')!).marks).toBe('UUUU');
  });
  it('traces the route hop by hop', () => {
    const s = ex('router');
    const hops = s.trace(s.byName('PC0')!.id, parseIp('10.0.0.10')!);
    expect(hops.map((h) => h.probes.find((p) => p.from !== null)?.from)).toEqual([parseIp('192.168.1.1'), parseIp('10.0.0.10')]);
    expect(hops[hops.length - 1]!.reached).toBe(true);
  });
  it('needs static routes between routers, and works after adding them', () => {
    const s = ex('static');
    const pc0 = s.byName('PC0')!.id;
    expect(s.ping(pc0, parseIp('10.2.2.10')!).marks).toBe('.UUU');
    run(s, 'Router0', 'enable', 'conf t', 'ip route 10.2.2.0 255.255.255.0 172.16.0.2', 'end');
    run(s, 'Router1', 'enable', 'conf t', 'ip route 192.168.1.0 255.255.255.0 172.16.0.1', 'end');
    const r = s.ping(pc0, parseIp('10.2.2.10')!, 6);
    expect(r.marks.endsWith('!!!')).toBe(true);
    expect(r.replies[0]!.ttl).toBe(126);
  });
  it('keeps VLANs apart', () => {
    const s = ex('vlan');
    const pc0 = s.byName('PC0')!.id;
    expect(s.ping(pc0, parseIp('192.168.1.12')!).marks).toBe('.!!!');
    run(s, 'Switch0', 'enable', 'conf t', 'int fa0/3', 'switchport access vlan 20', 'int fa0/4', 'sw acc vlan 20', 'end');
    expect(s.ping(pc0, parseIp('192.168.1.12')!).marks).toBe('....');
    expect(s.ping(pc0, parseIp('192.168.1.11')!).marks).toBe('.!!!');
    expect(run(s, 'Switch0', 'show vlan brief').join('\n')).toMatch(/20\s+VLAN0020\s+active\s+Fa0\/3, Fa0\/4/);
  });
  it('drops traffic when a port is shut down', () => {
    const s = ex('basic');
    run(s, 'Switch0', 'en', 'conf t', 'int fa0/2', 'shutdown');
    expect(s.ping(s.byName('PC0')!.id, parseIp('192.168.1.11')!).marks).toBe('....');
    expect(s.events.some((e) => /link is down/.test(e.text))).toBe(true);
  });
  it('stops a switching loop instead of hanging', () => {
    const s = new Sim();
    const a = s.addDevice('switch', 0, 0), b = s.addDevice('switch', 1, 0), c = s.addDevice('switch', 2, 0);
    s.connect(a.id, b.id); s.connect(b.id, c.id); s.connect(c.id, a.id);
    const p = s.addDevice('pc', 0, 1), q = s.addDevice('pc', 2, 1);
    s.connect(p.id, a.id); s.connect(q.id, c.id);
    p.ifaces[0]!.ip = parseIp('10.0.0.1')!; p.ifaces[0]!.mask = lenToMask(24);
    q.ifaces[0]!.ip = parseIp('10.0.0.2')!; q.ifaces[0]!.mask = lenToMask(24);
    s.ping(p.id, parseIp('10.0.0.2')!, 1);
    expect(s.events.some((e) => /switching loop/.test(e.text))).toBe(true);
  });
  it('links, refuses bad links and removes devices', () => {
    const s = new Sim();
    const a = s.addDevice('pc', 0, 0), b = s.addDevice('pc', 1, 0), sw = s.addDevice('switch', 2, 0);
    expect(typeof s.connect(a.id, b.id)).toBe('string');
    expect(s.connect(a.id, sw.id)).toEqual(['FastEthernet0', 'FastEthernet0/1']);
    expect(typeof s.connect(a.id, sw.id)).toBe('string'); // the PC has one port
    s.removeDevice(sw.id);
    expect(a.ifaces[0]!.peer).toBeNull();
    expect(s.rename(a.id, 'x y')).not.toBe('');
    expect(s.rename(a.id, 'Alpha')).toBe('');
    expect(s.addDevice('pc', 0, 1).name).toBe('PC2');
  });
  it('saves and loads a topology', () => {
    const s = ex('router');
    s.ping(s.byName('PC0')!.id, parseIp('10.0.0.10')!);
    const t = Sim.fromJSON(JSON.parse(JSON.stringify(s.toJSON())));
    expect(t.devices.length).toBe(s.devices.length);
    expect(t.ping(t.byName('PC0')!.id, parseIp('10.0.0.10')!).marks).toBe('..!!');
    expect(t.addDevice('pc', 0, 3).name).toBe('PC2');
    expect(() => Sim.fromJSON({})).toThrow();
  });
});

describe('cli', () => {
  it('configures a router with Cisco style commands and abbreviations', () => {
    const s = new Sim();
    const r = s.addDevice('router', 0, 0);
    const sw = s.addDevice('switch', 1, 0);
    s.connect(r.id, sw.id);
    const c = new Cli(s, r.id);
    expect(c.prompt()).toBe('Router0>');
    c.exec('en'); expect(c.prompt()).toBe('Router0#');
    c.exec('conf t'); c.exec('hostname R1'); expect(c.prompt()).toBe('R1(config)#');
    c.exec('int gi0/0'); expect(c.prompt()).toBe('R1(config-if)#');
    expect(c.exec('ip add 192.168.1.1 255.255.255.0').lines).toEqual([]);
    const up = c.exec('no shut').lines;
    expect(up[0]).toMatch(/changed state to up/);
    c.exec('end');
    expect(c.prompt()).toBe('R1#');
    const brief = c.exec('sh ip int br').lines.join('\n');
    expect(brief).toMatch(/GigabitEthernet0\/0\s+192\.168\.1\.1\s+YES manual up\s+up/);
    expect(brief).toMatch(/GigabitEthernet0\/1\s+unassigned\s+YES unset\s+administratively down/);
    expect(c.exec('show ip route').lines.join('\n')).toContain('C    192.168.1.0/24 is directly connected, GigabitEthernet0/0');
    expect(c.exec('show running-config').lines.join('\n')).toContain(' ip address 192.168.1.1 255.255.255.0');
  });
  it('reports bad input the way IOS does', () => {
    const s = new Sim();
    const c = new Cli(s, s.addDevice('router', 0, 0).id);
    expect(c.exec('banana').lines[0]).toMatch(/Invalid input/);
    expect(c.exec('show ip').lines[0]).toBe('% Incomplete command.');
    c.exec('en'); c.exec('conf t'); c.exec('int gi0/0');
    expect(c.exec('ip address 10.0.0.1 255.0.255.0').lines[0]).toMatch(/valid subnet mask/);
    expect(c.exec('ip address 10.0.0.0 255.255.255.0').lines[0]).toMatch(/Bad mask/);
    expect(c.exec('int gi9/9').lines[0]).toMatch(/Invalid interface/);
    c.exec('ip address 10.0.0.1 255.255.255.0'); c.exec('int gi0/1');
    c.exec('no shutdown');
    expect(c.exec('ip address 10.0.0.2 255.255.255.0').lines[0]).toMatch(/overlaps with GigabitEthernet0\/0/);
  });
  it('shows help and completes words', () => {
    const s = new Sim();
    const c = new Cli(s, s.addDevice('router', 0, 0).id);
    expect(c.exec('?').lines.join('\n')).toMatch(/enable/);
    c.exec('en');
    expect(c.exec('show ?').lines.map((l) => l.trim().split(' ')[0])).toContain('running-config');
    expect(c.complete('conf')).toBe('configure ');
    expect(c.complete('show ip r')).toBe('show ip route ');
    expect(c.complete('c')).toBe('c');
    expect(c.exec('exit').close).toBe(true);
  });
  it('runs PC commands', () => {
    const s = ex('basic');
    const out = run(s, 'PC0', 'ipconfig', 'ping PC1', 'arp -a', 'ip 192.168.1.50/24 192.168.1.1', 'ipconfig');
    const text = out.join('\n');
    expect(text).toContain('IPv4 Address....................: 192.168.1.10');
    expect(text).toContain('Request timed out.');
    expect(text).toContain('Packets: Sent = 4, Received = 3, Lost = 1 (25% loss)');
    expect(text).toContain('192.168.1.11');
    expect(text).toContain('Set PC0: 192.168.1.50 255.255.255.0 gateway 192.168.1.1');
    expect(run(s, 'PC0', 'ping nobody')[0]).toMatch(/could not find host/);
    expect(run(s, 'PC0', 'ip 300.1.1.1/24')[0]).toMatch(/not a valid IPv4/);
  });
  it('runs router ping and traceroute in IOS style', () => {
    const s = ex('router');
    run(s, 'Router0', 'enable');
    const text = run(s, 'Router0', 'ping 10.0.0.10', 'ping 10.0.0.10', 'traceroute 192.168.1.10').join('\n');
    expect(text).toMatch(/Sending 5, 100-byte ICMP Echos to 10\.0\.0\.10/);
    expect(text).toMatch(/\.!!!!/);
    expect(text).toMatch(/!!!!!/);
    expect(text).toMatch(/Success rate is 100 percent \(5\/5\)/);
    expect(text).toContain('192.168.1.10');
  });
  it('puts a router port into a vlan only on switches, and creates the vlan', () => {
    const s = new Sim();
    const sw = s.addDevice('switch', 0, 0);
    const c = new Cli(s, sw.id);
    c.exec('en'); c.exec('conf t'); c.exec('int fa0/1');
    expect(c.exec('switchport access vlan 30').lines[0]).toMatch(/Creating vlan 30/);
    expect(c.exec('ip address 1.1.1.1 255.255.255.0').lines[0]).toMatch(/Invalid input/);
    c.exec('exit'); c.exec('vlan 30'); c.exec('name Sales');
    expect(sw.vlans[30]).toBe('Sales');
    expect(c.prompt()).toBe('Switch0(config-vlan)#');
  });
});
