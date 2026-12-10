import { fmtIp, maskLen, netOf } from './net.js';

export type Kind = 'pc' | 'switch' | 'router' | 'server';
export const isHost = (k: Kind): boolean => k === 'pc' || k === 'server';
export const BCAST = 'ffff.ffff.ffff';

export interface Iface {
  name: string;
  mac: string;
  ip: number; // 0 when none
  mask: number;
  shut: boolean;
  vlan: number; // access VLAN. Used on switches
  desc: string;
  peer: { dev: string; iface: string } | null;
  aclIn?: string; // name of the access list checked on arrival
  aclOut?: string; // name of the access list checked on departure
  dhcp?: boolean; // a PC address that came from DHCP
}
export interface AclSpec { ip: number; wild: number }
export interface AclRule { action: 'permit' | 'deny'; proto: 'ip' | 'icmp'; src: AclSpec; dst: AclSpec; hits: number }
export interface Acl { kind: 'standard' | 'extended'; rules: AclRule[] }
export interface DhcpPool { name: string; net: number; mask: number; gateway: number; dns: number }
export interface Lease { mac: string; ip: number; pool: string }
export interface Route { net: number; mask: number; via: number }
export interface Device {
  id: string;
  kind: Kind;
  name: string;
  x: number;
  y: number;
  ifaces: Iface[];
  gateway: number;
  routes: Route[];
  vlans: Record<number, string>;
  arp: Record<string, { mac: string; iface: string }>;
  macTable: Array<{ mac: string; vlan: number; iface: string }>;
  acls?: Record<string, Acl>;
  pools?: DhcpPool[];
  excluded?: Array<{ from: number; to: number }>;
  leases?: Lease[];
}

export interface Frame {
  src: string;
  dst: string;
  vlan: number;
  arp?: { op: 'request' | 'reply'; sha: string; spa: number; tha: string; tpa: number };
  dhcp?: { op: 'discover' | 'offer'; mac: string; ip?: number; mask?: number; gw?: number };
  ip?: { src: number; dst: number; ttl: number; icmp: { type: 'echo' | 'reply' | 'ttl' | 'unreach'; id: number; seq: number } };
}

export interface SimEvent {
  n: number;
  dev: string;
  text: string;
  kind: 'send' | 'drop' | 'info';
  from?: { dev: string; iface: string };
  to?: { dev: string; iface: string };
}

export interface Probe { id: number; seq: number; src: string; result: null | { type: 'reply' | 'ttl' | 'unreach'; from: number; ttl: number } }
export interface PingResult { marks: string; sent: number; received: number; replies: Array<{ from: number; ttl: number; ms: number }>; unreach: number[] }
export interface TraceHop { n: number; probes: Array<{ from: number | null; ms: number }>; reached: boolean }

const MAX_FRAMES = 2500;

export function portNames(kind: Kind): string[] {
  if (kind === 'pc' || kind === 'server') return ['FastEthernet0'];
  if (kind === 'router') return ['GigabitEthernet0/0', 'GigabitEthernet0/1', 'GigabitEthernet0/2', 'GigabitEthernet0/3'];
  return [...Array.from({ length: 8 }, (_, i) => `FastEthernet0/${i + 1}`), 'GigabitEthernet0/1', 'GigabitEthernet0/2'];
}

/** The short name Cisco shows, such as Gi0/0. */
export function shortIface(name: string): string {
  return name.replace('GigabitEthernet', 'Gi').replace('FastEthernet', 'Fa');
}

export class Sim {
  devices: Device[] = [];
  events: SimEvent[] = [];
  private macCounter = 1;
  private queue: Array<{ dev: string; iface: string; frame: Frame }> = [];
  private probe: Probe | null = null;
  private frames = 0;
  private storm = false;
  private nextId = 1;
  private nameCount: Record<Kind, number> = { pc: 0, switch: 0, router: 0, server: 0 };

  // ---- building
  dev(id: string): Device | undefined { return this.devices.find((d) => d.id === id); }
  byName(name: string): Device | undefined { return this.devices.find((d) => d.name.toLowerCase() === name.toLowerCase()); }

  private newMac(): string {
    const n = this.macCounter++;
    const hex = (0x000100000000 + n).toString(16).padStart(12, '0');
    return `${hex.slice(0, 4)}.${hex.slice(4, 8)}.${hex.slice(8, 12)}`;
  }

  addDevice(kind: Kind, x: number, y: number, name?: string): Device {
    const label = kind === 'pc' ? 'PC' : kind === 'switch' ? 'Switch' : kind === 'server' ? 'Server' : 'Router';
    let nm = name;
    if (!nm) { do { nm = `${label}${this.nameCount[kind]++}`; } while (this.byName(nm)); }
    const d: Device = {
      id: `d${this.nextId++}`, kind, name: nm, x, y, gateway: 0, routes: [], vlans: kind === 'switch' ? { 1: 'default' } : {}, arp: {}, macTable: [], acls: {}, pools: [], excluded: [], leases: [],
      ifaces: portNames(kind).map((p) => ({ name: p, mac: this.newMac(), ip: 0, mask: 0, shut: kind === 'router', vlan: 1, desc: '', peer: null })),
    };
    this.devices.push(d);
    return d;
  }

  removeDevice(id: string): void {
    const d = this.dev(id);
    if (!d) return;
    for (const i of d.ifaces) if (i.peer) this.unlinkIface(d, i);
    this.devices = this.devices.filter((x) => x.id !== id);
  }

  private unlinkIface(d: Device, i: Iface): void {
    if (!i.peer) return;
    const o = this.dev(i.peer.dev);
    const oi = o?.ifaces.find((x) => x.name === i.peer?.iface);
    if (oi) oi.peer = null;
    i.peer = null;
    d.arp = {};
  }

  freeIface(d: Device): Iface | undefined { return d.ifaces.find((i) => !i.peer); }

  /** Links two devices on their first free ports. Returns the port names or a message. */
  connect(aId: string, bId: string): [string, string] | string {
    const a = this.dev(aId), b = this.dev(bId);
    if (!a || !b) return 'Pick two devices.';
    if (a === b) return 'A device cannot link to itself.';
    if (isHost(a.kind) && isHost(b.kind)) return 'Link a PC or server to a switch or router. Two hosts need a crossover cable, which this lite version skips.';
    const ia = this.freeIface(a), ib = this.freeIface(b);
    if (!ia) return `${a.name} has no free port.`;
    if (!ib) return `${b.name} has no free port.`;
    ia.peer = { dev: b.id, iface: ib.name };
    ib.peer = { dev: a.id, iface: ia.name };
    return [ia.name, ib.name];
  }

  disconnect(aId: string, bId: string): number {
    const a = this.dev(aId);
    if (!a) return 0;
    let n = 0;
    for (const i of a.ifaces) if (i.peer?.dev === bId) { this.unlinkIface(a, i); n++; }
    return n;
  }

  rename(id: string, name: string): string {
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,14}$/.test(name)) return 'A name starts with a letter and uses letters, digits, dashes and underscores (15 at most).';
    const other = this.byName(name);
    if (other && other.id !== id) return `${name} is already used.`;
    const d = this.dev(id);
    if (d) d.name = name;
    return '';
  }

  linkUp(i: Iface): boolean {
    if (i.shut || !i.peer) return false;
    const o = this.dev(i.peer.dev);
    const oi = o?.ifaces.find((x) => x.name === i.peer?.iface);
    return !!oi && !oi.shut;
  }

  // ---- events
  private log(dev: Device, text: string, kind: SimEvent['kind'], from?: SimEvent['from'], to?: SimEvent['to']): void {
    this.events.push({ n: this.events.length + 1, dev: dev.id, text, kind, from, to });
  }

  private describe(f: Frame): string {
    if (f.dhcp) return f.dhcp.op === 'discover' ? 'DHCP discover (broadcast)' : `DHCP offer ${fmtIp(f.dhcp.ip ?? 0)}`;
    if (f.arp) return f.arp.op === 'request' ? `ARP who has ${fmtIp(f.arp.tpa)}? Tell ${fmtIp(f.arp.spa)}` : `ARP ${fmtIp(f.arp.spa)} is at ${f.arp.sha}`;
    const ip = f.ip;
    if (!ip) return 'frame';
    const t = ip.icmp.type === 'echo' ? 'ICMP echo request' : ip.icmp.type === 'reply' ? 'ICMP echo reply' : ip.icmp.type === 'ttl' ? 'ICMP time exceeded' : 'ICMP destination unreachable';
    return `${t} ${fmtIp(ip.src)} to ${fmtIp(ip.dst)} ttl ${ip.ttl}`;
  }

  // ---- sending
  private transmit(d: Device, i: Iface, f: Frame): void {
    if (!i.peer) { this.log(d, `${d.name} ${shortIface(i.name)}: no cable. Frame dropped.`, 'drop'); return; }
    if (!this.linkUp(i)) { this.log(d, `${d.name} ${shortIface(i.name)}: link is down. Frame dropped.`, 'drop'); return; }
    const o = this.dev(i.peer.dev) as Device;
    this.log(d, `${d.name} ${shortIface(i.name)} to ${o.name} ${shortIface(i.peer.iface)}: ${this.describe(f)}`, 'send', { dev: d.id, iface: i.name }, { dev: o.id, iface: i.peer.iface });
    this.queue.push({ dev: o.id, iface: i.peer.iface, frame: { ...f, vlan: f.vlan } });
  }

  private ownIps(d: Device): number[] { return d.ifaces.filter((i) => i.ip && !i.shut).map((i) => i.ip); }

  /** Picks the port and next hop for a destination. */
  route(d: Device, dst: number): { iface: Iface; next: number; srcIp: number } | null {
    let best: { iface: Iface; next: number; len: number } | null = null;
    for (const i of d.ifaces) {
      if (!i.ip || i.shut || !this.linkUp(i)) continue;
      if (netOf(dst, i.mask) === netOf(i.ip, i.mask)) {
        const len = maskLen(i.mask);
        if (!best || len > best.len) best = { iface: i, next: dst, len };
      }
    }
    const statics: Route[] = [...d.routes];
    if (isHost(d.kind) && d.gateway) statics.push({ net: 0, mask: 0, via: d.gateway });
    for (const r of statics) {
      if (netOf(dst, r.mask) !== r.net) continue;
      const len = maskLen(r.mask);
      if (best && len <= best.len) continue;
      const out = d.ifaces.find((i) => i.ip && !i.shut && this.linkUp(i) && netOf(r.via, i.mask) === netOf(i.ip, i.mask));
      if (out) best = { iface: out, next: r.via, len };
    }
    return best ? { iface: best.iface, next: best.next, srcIp: best.iface.ip } : null;
  }

  /** Sends an IP packet from a device. Returns false when no route exists. */
  private sendIp(d: Device, ip: NonNullable<Frame['ip']>, ingress?: Iface): boolean {
    const r = this.route(d, ip.dst);
    if (!r) return false;
    if (ip.src === 0) ip.src = r.srcIp;
    const hit = d.arp[fmtIp(r.next)];
    if (!hit) {
      this.log(d, `${d.name}: no ARP entry for ${fmtIp(r.next)}. Sending an ARP request. This packet is dropped.`, 'info');
      this.transmit(d, r.iface, { src: r.iface.mac, dst: BCAST, vlan: 1, arp: { op: 'request', sha: r.iface.mac, spa: r.iface.ip, tha: '0000.0000.0000', tpa: r.next } });
      return true;
    }
    this.transmit(d, r.iface, { src: r.iface.mac, dst: hit.mac, vlan: 1, ip });
    void ingress;
    return true;
  }

  private ttlOf(d: Device): number { return isHost(d.kind) ? 128 : 255; }

  // ---- receiving
  private process(): void {
    while (this.queue.length) {
      if (++this.frames > MAX_FRAMES) {
        if (!this.storm) {
          this.storm = true;
          const first = this.devices[0];
          if (first) this.log(first, 'Too many frames. A switching loop is likely. This lite simulator has no spanning tree, so remove the loop.', 'drop');
        }
        this.queue = [];
        return;
      }
      const item = this.queue.shift() as { dev: string; iface: string; frame: Frame };
      const d = this.dev(item.dev);
      const i = d?.ifaces.find((x) => x.name === item.iface);
      if (!d || !i) continue;
      if (i.shut) { this.log(d, `${d.name} ${shortIface(i.name)} is shut down. Frame dropped.`, 'drop'); continue; }
      if (d.kind === 'switch') this.switchRx(d, i, item.frame);
      else this.hostRx(d, i, item.frame);
    }
  }

  private switchRx(d: Device, i: Iface, f: Frame): void {
    const vlan = i.vlan;
    if (f.src !== BCAST) {
      const old = d.macTable.find((m) => m.mac === f.src && m.vlan === vlan);
      if (old) old.iface = i.name; else d.macTable.push({ mac: f.src, vlan, iface: i.name });
    }
    const known = f.dst !== BCAST ? d.macTable.find((m) => m.mac === f.dst && m.vlan === vlan) : undefined;
    const tagged = { ...f, vlan };
    if (known) {
      if (known.iface === i.name) { this.log(d, `${d.name}: ${f.dst} is on the port it came from. Dropped.`, 'drop'); return; }
      const out = d.ifaces.find((x) => x.name === known.iface);
      if (out) this.transmit(d, out, tagged);
      return;
    }
    this.log(d, `${d.name}: ${f.dst === BCAST ? 'broadcast' : 'unknown destination'}. Flooding VLAN ${vlan}.`, 'info');
    for (const out of d.ifaces) {
      if (out === i || out.vlan !== vlan || !out.peer) continue;
      if (this.linkUp(out)) this.transmit(d, out, tagged);
      else this.log(d, `${d.name} ${shortIface(out.name)}: link is down. Not sent.`, 'drop');
    }
  }

  private hostRx(d: Device, i: Iface, f: Frame): void {
    if (f.dst !== i.mac && f.dst !== BCAST) return; // not for this port
    if (f.dhcp) { this.dhcpRx(d, i, f); return; }
    if (!i.ip) return;
    if (f.arp) {
      const a = f.arp;
      if (a.op === 'request') {
        if (a.tpa !== i.ip) return;
        d.arp[fmtIp(a.spa)] = { mac: a.sha, iface: i.name };
        this.log(d, `${d.name}: ARP request is for me. Replying.`, 'info');
        this.transmit(d, i, { src: i.mac, dst: a.sha, vlan: 1, arp: { op: 'reply', sha: i.mac, spa: i.ip, tha: a.sha, tpa: a.spa } });
      } else {
        d.arp[fmtIp(a.spa)] = { mac: a.sha, iface: i.name };
        this.log(d, `${d.name}: learned ${fmtIp(a.spa)} is at ${a.sha}.`, 'info');
      }
      return;
    }
    const ip = f.ip;
    if (!ip) return;
    if (d.kind === 'router' && i.aclIn && !this.aclAllows(d, i.aclIn, ip)) {
      this.log(d, `${d.name}: access list ${i.aclIn} denied ${fmtIp(ip.src)} to ${fmtIp(ip.dst)} on ${shortIface(i.name)} (in).`, 'drop');
      this.prohibit(d, i, ip);
      return;
    }
    if (this.ownIps(d).includes(ip.dst)) {
      const c = ip.icmp;
      if (c.type === 'echo') {
        this.log(d, `${d.name}: echo request arrived. Sending a reply.`, 'info');
        this.sendIp(d, { src: ip.dst, dst: ip.src, ttl: this.ttlOf(d), icmp: { type: 'reply', id: c.id, seq: c.seq } });
      } else if (this.probe && this.probe.src === d.id && c.id === this.probe.id && c.seq === this.probe.seq) {
        this.probe.result = { type: c.type === 'reply' ? 'reply' : c.type, from: ip.src, ttl: ip.ttl };
        this.log(d, `${d.name}: ${c.type === 'reply' ? 'echo reply received' : c.type === 'ttl' ? 'time exceeded received' : 'destination unreachable received'} from ${fmtIp(ip.src)}.`, 'info');
      }
      return;
    }
    if (d.kind !== 'router') { this.log(d, `${d.name}: packet for ${fmtIp(ip.dst)} is not for this PC. Dropped.`, 'drop'); return; }
    if (ip.ttl <= 1) {
      this.log(d, `${d.name}: TTL ran out. Sending time exceeded to ${fmtIp(ip.src)}.`, 'drop');
      this.sendIp(d, { src: i.ip, dst: ip.src, ttl: 255, icmp: { type: 'ttl', id: ip.icmp.id, seq: ip.icmp.seq } });
      return;
    }
    const r = this.route(d, ip.dst);
    if (!r) {
      this.log(d, `${d.name}: no route to ${fmtIp(ip.dst)}. Sending destination unreachable.`, 'drop');
      this.sendIp(d, { src: i.ip, dst: ip.src, ttl: 255, icmp: { type: 'unreach', id: ip.icmp.id, seq: ip.icmp.seq } });
      return;
    }
    if (r.iface.aclOut && !this.aclAllows(d, r.iface.aclOut, ip)) {
      this.log(d, `${d.name}: access list ${r.iface.aclOut} denied ${fmtIp(ip.src)} to ${fmtIp(ip.dst)} on ${shortIface(r.iface.name)} (out).`, 'drop');
      this.prohibit(d, i, ip);
      return;
    }
    this.log(d, `${d.name}: routing to ${fmtIp(ip.dst)} through ${shortIface(r.iface.name)}.`, 'info');
    this.sendIp(d, { ...ip, ttl: ip.ttl - 1, icmp: { ...ip.icmp } });
  }

  // ---- access lists
  aclAllows(d: Device, name: string, ip: NonNullable<Frame['ip']>): boolean {
    const acl = d.acls?.[name];
    if (!acl) return true; // IOS lets everything through when the list does not exist
    const hit = (spec: AclSpec, addr: number): boolean => (((addr ^ spec.ip) & ~spec.wild) >>> 0) === 0;
    for (const r of acl.rules) {
      if (r.proto === 'icmp' && !ip.icmp) continue;
      if (hit(r.src, ip.src) && hit(r.dst, ip.dst)) { r.hits++; return r.action === 'permit'; }
    }
    return false; // the implicit deny at the end of every list
  }

  /** IOS answers a denied echo with "administratively prohibited", so the sender sees U. */
  private prohibit(d: Device, i: Iface, ip: NonNullable<Frame['ip']>): void {
    if (ip.icmp.type !== 'echo') return;
    this.sendIp(d, { src: i.ip, dst: ip.src, ttl: 255, icmp: { type: 'unreach', id: ip.icmp.id, seq: ip.icmp.seq } });
  }

  // ---- DHCP
  private dhcpRx(d: Device, i: Iface, f: Frame): void {
    const m = f.dhcp as NonNullable<Frame['dhcp']>;
    if ((d.kind === 'router' || d.kind === 'server') && m.op === 'discover') {
      if (!i.ip || i.shut) return;
      const pool = (d.pools ?? []).find((p) => p.net !== 0 && netOf(i.ip, p.mask) === p.net);
      if (!pool) { this.log(d, `${d.name}: DHCP request on ${shortIface(i.name)}, but no pool matches this network.`, 'drop'); return; }
      d.leases ??= [];
      let lease = d.leases.find((l) => l.mac === m.mac && l.pool === pool.name);
      if (!lease) {
        const last = (pool.net | ~pool.mask) >>> 0;
        const taken = new Set([...d.leases.map((l) => l.ip), ...d.ifaces.map((x) => x.ip)]);
        let pick = 0;
        for (let a = pool.net + 1; a < last; a++) {
          if (taken.has(a) || (d.excluded ?? []).some((e) => a >= e.from && a <= e.to)) continue;
          pick = a; break;
        }
        if (!pick) { this.log(d, `${d.name}: pool ${pool.name} has no free address. Request dropped.`, 'drop'); return; }
        lease = { mac: m.mac, ip: pick, pool: pool.name };
        d.leases.push(lease);
      }
      this.log(d, `${d.name}: DHCP discover from ${m.mac}. Offering ${fmtIp(lease.ip)} from pool ${pool.name}.`, 'info');
      this.transmit(d, i, { src: i.mac, dst: m.mac, vlan: 1, dhcp: { op: 'offer', mac: m.mac, ip: lease.ip, mask: pool.mask, gw: pool.gateway } });
    } else if (d.kind === 'pc' && m.op === 'offer' && m.mac === i.mac) {
      i.ip = m.ip ?? 0; i.mask = m.mask ?? 0; d.gateway = m.gw ?? 0; i.dhcp = true; d.arp = {};
      this.log(d, `${d.name}: DHCP offer accepted. Address ${fmtIp(i.ip)}, gateway ${m.gw ? fmtIp(m.gw) : 'none'}.`, 'info');
    }
  }

  /** A PC asks for an address. Returns the address it ended up with, or 0. */
  dhcpRequest(pcId: string): number {
    const d = this.dev(pcId) as Device;
    const i = d.ifaces[0] as Iface;
    this.events = [];
    i.ip = 0; i.mask = 0; d.gateway = 0; i.dhcp = false; d.arp = {};
    this.frames = 0; this.storm = false;
    this.log(d, `${d.name}: asking for an address with DHCP.`, 'info');
    this.transmit(d, i, { src: i.mac, dst: BCAST, vlan: 1, dhcp: { op: 'discover', mac: i.mac } });
    this.process();
    return i.ip;
  }

  // ---- tools
  private one(src: Device, dst: number, id: number, seq: number, ttl: number): Probe {
    this.probe = { id, seq, src: src.id, result: null };
    this.frames = 0;
    this.storm = false;
    const ok = this.sendIp(src, { src: 0, dst, ttl, icmp: { type: 'echo', id, seq } });
    if (!ok) {
      this.log(src, `${src.name}: no route to ${fmtIp(dst)}.`, 'drop');
      this.probe.result = { type: 'unreach', from: isHost(src.kind) ? (src.ifaces[0]?.ip ?? 0) : 0, ttl: 0 };
    }
    this.process();
    const p = this.probe;
    this.probe = null;
    return p;
  }

  ping(srcId: string, dst: number, count = 4): PingResult {
    const src = this.dev(srcId) as Device;
    this.events = [];
    const out: PingResult = { marks: '', sent: 0, received: 0, replies: [], unreach: [] };
    for (let seq = 1; seq <= count; seq++) {
      const before = this.events.filter((e) => e.kind === 'send').length;
      const p = this.one(src, dst, 1, seq, this.ttlOf(src));
      const hops = this.events.filter((e) => e.kind === 'send').length - before;
      out.sent++;
      if (p.result?.type === 'reply') { out.marks += '!'; out.received++; out.replies.push({ from: p.result.from, ttl: p.result.ttl, ms: Math.max(1, Math.floor(hops / 2)) }); }
      else if (p.result?.type === 'unreach') { out.marks += 'U'; out.unreach.push(p.result.from); }
      else out.marks += '.';
    }
    return out;
  }

  trace(srcId: string, dst: number, maxHops = 12): TraceHop[] {
    const src = this.dev(srcId) as Device;
    this.events = [];
    const hops: TraceHop[] = [];
    for (let ttl = 1; ttl <= maxHops; ttl++) {
      const hop: TraceHop = { n: ttl, probes: [], reached: false };
      for (let k = 0; k < 3; k++) {
        const before = this.events.filter((e) => e.kind === 'send').length;
        const p = this.one(src, dst, 2, ttl * 10 + k, ttl);
        const ms = Math.max(1, Math.floor((this.events.filter((e) => e.kind === 'send').length - before) / 2));
        if (p.result && p.result.type !== 'unreach') { hop.probes.push({ from: p.result.from, ms }); if (p.result.type === 'reply') hop.reached = true; }
        else hop.probes.push({ from: null, ms: 0 });
      }
      hops.push(hop);
      if (hop.reached) break;
      if (hop.probes.every((x) => x.from === null) && ttl > 1 && hops[ttl - 2]?.probes.every((x) => x.from === null)) break;
    }
    return hops;
  }

  // ---- saving
  toJSON(): unknown { return { version: 1, macCounter: this.macCounter, nextId: this.nextId, nameCount: this.nameCount, devices: this.devices }; }

  static fromJSON(data: unknown): Sim {
    const s = new Sim();
    const o = data as { macCounter?: number; nextId?: number; nameCount?: Record<Kind, number>; devices?: Device[] };
    if (!o || !Array.isArray(o.devices)) throw new Error('This is not a saved topology.');
    s.devices = o.devices.map((d) => ({ ...d, arp: {}, macTable: [], acls: d.acls ?? {}, pools: d.pools ?? [], excluded: d.excluded ?? [], leases: [] }));
    s.macCounter = o.macCounter ?? 1000;
    s.nextId = o.nextId ?? s.devices.length + 1;
    if (o.nameCount) s.nameCount = { ...s.nameCount, ...o.nameCount };
    return s;
  }

  clearTables(): void { for (const d of this.devices) { d.arp = {}; d.macTable = []; } }
}
