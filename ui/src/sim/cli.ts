import { isHost, shortIface, type AclRule, type AclSpec, type Device, type DhcpPool, type Iface, type Sim } from './engine.js';
import { fmtIp, isUsableHost, maskLen, netOf, parseAddrMask, parseIp } from './net.js';

export type Mode = 'user' | 'priv' | 'config' | 'if' | 'vlan' | 'pc' | 'dhcp' | 'acl';

interface Cmd {
  pat: string[]; // a word, <arg> for one word, <*> for the rest of the line
  modes: Mode[];
  kinds?: Array<'switch' | 'router' | 'pc' | 'server'>;
  help: string;
  run: (a: string[], c: Cli) => string[] | void;
}

export interface CliResult { lines: string[]; close?: boolean }

const IOS_MODES: Mode[] = ['user', 'priv'];

/** Cisco-style command line for one device. */
export class Cli {
  mode: Mode;
  iface: Iface | null = null;
  vlan = 0;
  pool: DhcpPool | null = null;
  aclName = '';
  private notice: string[] = [];

  constructor(readonly sim: Sim, readonly devId: string) {
    this.mode = isHost(this.dev.kind) ? 'pc' : 'user';
  }

  get dev(): Device { return this.sim.dev(this.devId) as Device; }

  prompt(): string {
    const n = this.dev.name;
    switch (this.mode) {
      case 'pc': return 'C:\\>';
      case 'user': return `${n}>`;
      case 'priv': return `${n}#`;
      case 'config': return `${n}(config)#`;
      case 'if': return `${n}(config-if)#`;
      case 'dhcp': return `${n}(dhcp-config)#`;
      case 'acl': return `${n}(config-${this.dev.acls?.[this.aclName]?.kind === 'standard' ? 'std' : 'ext'}-nacl)#`;
      default: return `${n}(config-vlan)#`;
    }
  }

  banner(): string[] {
    if (this.mode === 'pc') return [`${this.dev.name} ${this.dev.kind === 'server' ? 'server console' : 'command prompt'}. Type help to see the commands.`, ''];
    return [`${this.dev.name}. Type ? for the commands. Use enable, then configure terminal.`, ''];
  }

  // ---- matching
  private commands(): Cmd[] { return COMMANDS.filter((c) => c.modes.includes(this.mode) && (!c.kinds || c.kinds.includes(this.dev.kind))); }

  private static kw(t: string, w: string): boolean { return t.length > 0 && w.startsWith(t); }

  private matchCmd(cmd: Cmd, toks: string[]): { args: string[]; exact: boolean } | null {
    const args: string[] = [];
    let exact = true;
    for (let i = 0; i < cmd.pat.length; i++) {
      const p = cmd.pat[i] as string;
      const t = toks[i];
      if (t === undefined) return null;
      if (p === '<*>') { args.push(toks.slice(i).join(' ')); return { args, exact }; }
      if (p.startsWith('<')) { args.push(t); continue; }
      if (!Cli.kw(t.toLowerCase(), p)) return null;
      if (t.toLowerCase() !== p) exact = false;
    }
    return toks.length === cmd.pat.length ? { args, exact } : null;
  }

  /** What could come next after these words. */
  private next(toks: string[]): Array<{ word: string; help: string }> {
    const out = new Map<string, string>();
    for (const c of this.commands()) {
      let ok = true;
      for (let i = 0; i < toks.length; i++) {
        const p = c.pat[i];
        if (p === undefined) { ok = false; break; }
        if (p === '<*>' || p.startsWith('<')) continue;
        if (!Cli.kw((toks[i] as string).toLowerCase(), p)) { ok = false; break; }
      }
      const p = c.pat[toks.length];
      if (ok && p !== undefined && !out.has(p)) out.set(p, c.pat.length === toks.length + 1 ? c.help : '');
    }
    return [...out].map(([word, help]) => ({ word, help }));
  }

  /** The line after Tab. Completes a word when only one choice fits. */
  complete(line: string): string {
    if (/\s$/.test(line) || !line.trim()) return line;
    const toks = line.trim().split(/\s+/);
    const last = (toks.pop() as string).toLowerCase();
    const hits = this.next(toks).map((n) => n.word).filter((w) => !w.startsWith('<') && w.startsWith(last));
    return hits.length === 1 ? [...toks, hits[0]].join(' ') + ' ' : line;
  }

  exec(line: string): CliResult {
    this.notice = [];
    const text = line.trim();
    if (!text) return { lines: [] };
    if (text.endsWith('?')) {
      const toks = text.slice(0, -1).trim().split(/\s+/).filter(Boolean);
      const opts = this.next(toks);
      if (!opts.length) return { lines: ['% No more choices.'] };
      return { lines: opts.sort((a, b) => a.word.localeCompare(b.word)).map((o) => `  ${o.word.padEnd(16)} ${o.help}`.trimEnd()) };
    }
    const toks = text.split(/\s+/);
    const cands = this.commands().map((c) => ({ c, m: this.matchCmd(c, toks) })).filter((x) => x.m);
    let pick = cands.find((x) => x.m?.exact) ?? (cands.length === 1 ? cands[0] : undefined);
    if (!pick && cands.length > 1) {
      const sig = (c: Cmd): string => c.pat.map((p) => (p.startsWith('<') ? '' : p)).join();
      if (cands.every((x) => sig(x.c) === sig((cands[0] as { c: Cmd }).c))) pick = cands[0];
      else return { lines: [`% Ambiguous command: "${text}"`] };
    }
    if (!pick) {
      const partial = this.commands().some((c) => c.pat.length > toks.length && toks.every((t, i) => { const p = c.pat[i] as string; return p.startsWith('<') || Cli.kw(t.toLowerCase(), p); }));
      return { lines: [partial ? '% Incomplete command.' : '% Invalid input detected. Type ? for the commands.'] };
    }
    if (pick.c.pat[0] === 'exit' && (this.mode === 'user' || this.mode === 'priv' || this.mode === 'pc')) return { lines: [], close: true };
    const res = pick.c.run((pick.m as { args: string[] }).args, this);
    return { lines: [...this.notice, ...(res ?? [])] };
  }

  say(...lines: string[]): void { this.notice.push(...lines); }

  /** Finds a port by the names people type: fa0/1, gi0/0, FastEthernet0/1. */
  findIface(text: string): Iface | null {
    const m = /^(fa|fastethernet|f|gi|gigabitethernet|g)\s*(\d+(?:\/\d+)?)$/i.exec(text.replace(/\s+/g, ''));
    if (!m) return null;
    const type = (m[1] as string).toLowerCase().startsWith('g') ? 'GigabitEthernet' : 'FastEthernet';
    return this.dev.ifaces.find((i) => i.name === `${type}${m[2]}`) ?? null;
  }

  /** Reads an address or a device name. */
  target(text: string): number | string {
    const ip = parseIp(text);
    if (ip !== null) return ip;
    const d = this.sim.byName(text);
    const first = d?.ifaces.find((i) => i.ip);
    return first ? first.ip : `Could not find the host ${text}.`;
  }

  /** Shows when a port changes state, like IOS does. */
  linkMessages(i: Iface, before: boolean): void {
    const after = this.sim.linkUp(i);
    if (before !== after) {
      this.say(`%LINK-5-CHANGED: Interface ${i.name}, changed state to ${after ? 'up' : i.shut ? 'administratively down' : 'down'}`);
      this.say(`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${i.name}, changed state to ${after ? 'up' : 'down'}`);
    }
  }
}

// ---- output builders

function ifBrief(d: Device, sim: Sim): string[] {
  const rows = ['Interface              IP-Address      OK? Method Status                Protocol'];
  for (const i of d.ifaces) {
    const up = sim.linkUp(i);
    rows.push(`${i.name.padEnd(22)} ${(i.ip ? fmtIp(i.ip) : 'unassigned').padEnd(15)} YES ${(i.ip ? 'manual' : 'unset').padEnd(6)} ${(i.shut ? 'administratively down' : up ? 'up' : 'down').padEnd(21)} ${up ? 'up' : 'down'}`);
  }
  return rows;
}

function routeTable(d: Device, sim: Sim): string[] {
  const rows = ['Codes: C - connected, S - static, * - candidate default', ''];
  const def = d.routes.find((r) => r.net === 0 && r.mask === 0 && sim.route(d, r.via));
  rows.push(def ? `Gateway of last resort is ${fmtIp(def.via)} to network 0.0.0.0` : 'Gateway of last resort is not set', '');
  const body: Array<{ key: number; line: string }> = [];
  for (const i of d.ifaces) if (i.ip && !i.shut && sim.linkUp(i)) body.push({ key: netOf(i.ip, i.mask), line: `C    ${fmtIp(netOf(i.ip, i.mask))}/${maskLen(i.mask)} is directly connected, ${i.name}` });
  for (const r of d.routes) if (sim.route(d, r.via)) body.push({ key: r.net, line: `S${r.net === 0 && r.mask === 0 ? '*' : ' '}   ${fmtIp(r.net)}/${maskLen(r.mask)} [1/0] via ${fmtIp(r.via)}` });
  body.sort((a, b) => a.key - b.key);
  return rows.concat(body.map((b) => b.line));
}

function runningConfig(d: Device): string[] {
  const o = ['Building configuration...', '', 'Current configuration:', '!', `hostname ${d.name}`, '!'];
  if (d.kind === 'switch') for (const [id, name] of Object.entries(d.vlans)) if (Number(id) !== 1) o.push(`vlan ${id}`, ` name ${name}`, '!');
  for (const i of d.ifaces) {
    o.push(`interface ${i.name}`);
    if (i.desc) o.push(` description ${i.desc}`);
    if (d.kind === 'switch' && i.vlan !== 1) o.push(' switchport mode access', ` switchport access vlan ${i.vlan}`);
    if (d.kind === 'router') o.push(i.ip ? ` ip address ${fmtIp(i.ip)} ${fmtIp(i.mask)}` : ' no ip address');
    if (i.aclIn) o.push(` ip access-group ${i.aclIn} in`);
    if (i.aclOut) o.push(` ip access-group ${i.aclOut} out`);
    if (i.shut) o.push(' shutdown');
    o.push('!');
  }
  for (const e of d.excluded ?? []) o.push(e.from === e.to ? `ip dhcp excluded-address ${fmtIp(e.from)}` : `ip dhcp excluded-address ${fmtIp(e.from)} ${fmtIp(e.to)}`);
  for (const p of d.pools ?? []) { o.push(`ip dhcp pool ${p.name}`); if (p.net) o.push(` network ${fmtIp(p.net)} ${fmtIp(p.mask)}`); if (p.gateway) o.push(` default-router ${fmtIp(p.gateway)}`); if (p.dns) o.push(` dns-server ${fmtIp(p.dns)}`); o.push('!'); }
  for (const [name, a] of Object.entries(d.acls ?? {})) {
    if (/^\d+$/.test(name)) for (const r of a.rules) o.push(`access-list ${name} ${ruleText(a.kind, r)}`);
    else { o.push(`ip access-list ${a.kind} ${name}`); for (const r of a.rules) o.push(` ${ruleText(a.kind, r)}`); }
    o.push('!');
  }
  for (const r of d.routes) o.push(`ip route ${fmtIp(r.net)} ${fmtIp(r.mask)} ${fmtIp(r.via)}`);
  if (d.routes.length) o.push('!');
  o.push('end');
  return o;
}

function arpTable(d: Device): string[] {
  const o = ['Protocol  Address          Age (min)  Hardware Addr   Type   Interface'];
  for (const [ip, e] of Object.entries(d.arp)) o.push(`Internet  ${ip.padEnd(16)} ${'0'.padStart(8)}   ${e.mac}  ARPA   ${e.iface}`);
  return o;
}

function macTable(d: Device): string[] {
  const o = ['          Mac Address Table', '-------------------------------------------', '', 'Vlan    Mac Address       Type        Ports', '----    -----------       --------    -----'];
  for (const m of d.macTable) o.push(`${String(m.vlan).padStart(4)}    ${m.mac}    DYNAMIC     ${shortIface(m.iface)}`);
  o.push(`Total Mac Addresses for this criterion: ${d.macTable.length}`);
  return o;
}

function vlanBrief(d: Device): string[] {
  const o = ['VLAN Name                             Status    Ports', '---- -------------------------------- --------- -------------------------------'];
  for (const [id, name] of Object.entries(d.vlans).sort((a, b) => Number(a[0]) - Number(b[0]))) {
    const ports = d.ifaces.filter((i) => i.vlan === Number(id)).map((i) => shortIface(i.name)).join(', ');
    o.push(`${id.padEnd(4)} ${name.padEnd(32)} active    ${ports}`);
  }
  return o;
}

const avg = (xs: number[]): number => Math.round(xs.reduce((p, q) => p + q, 0) / xs.length);

function iosPing(c: Cli, a: string[]): string[] {
  const dst = c.target(a[0] as string);
  if (typeof dst === 'string') return [`% ${dst}`];
  const r = c.sim.ping(c.devId, dst, 5);
  const pct = Math.round((100 * r.received) / r.sent);
  let tail = `Success rate is ${pct} percent (${r.received}/${r.sent})`;
  if (r.received) { const ms = r.replies.map((x) => x.ms); tail += `, round-trip min/avg/max = ${Math.min(...ms)}/${avg(ms)}/${Math.max(...ms)} ms`; }
  return ['Type escape sequence to abort.', `Sending ${r.sent}, 100-byte ICMP Echos to ${fmtIp(dst)}, timeout is 2 seconds:`, r.marks, tail];
}

function iosTrace(c: Cli, a: string[]): string[] {
  const dst = c.target(a[0] as string);
  if (typeof dst === 'string') return [`% ${dst}`];
  const hops = c.sim.trace(c.devId, dst);
  const out = ['Type escape sequence to abort.', `Tracing the route to ${fmtIp(dst)}`, ''];
  for (const h of hops) out.push(`  ${h.n}   ` + h.probes.map((p) => (p.from === null ? '*' : `${fmtIp(p.from)} ${p.ms} msec`)).join('  '));
  if (!hops[hops.length - 1]?.reached) out.push('% Destination not reached.');
  return out;
}

function pcPing(c: Cli, a: string[]): string[] {
  const dst = c.target(a[0] as string);
  if (typeof dst === 'string') return [`Ping request could not find host ${a[0]}. Please check the name and try again.`];
  const r = c.sim.ping(c.devId, dst, 4);
  const out = [`Pinging ${fmtIp(dst)} with 32 bytes of data:`, ''];
  let ri = 0, ui = 0;
  for (const m of r.marks) {
    if (m === '!') { const x = r.replies[ri++] as { from: number; ttl: number; ms: number }; out.push(`Reply from ${fmtIp(x.from)}: bytes=32 time=${x.ms}ms TTL=${x.ttl}`); }
    else if (m === 'U') { const f = r.unreach[ui++] ?? 0; out.push(f ? `Reply from ${fmtIp(f)}: Destination host unreachable.` : 'Destination host unreachable.'); }
    else out.push('Request timed out.');
  }
  const lost = r.sent - r.received;
  out.push('', `Ping statistics for ${fmtIp(dst)}:`, `    Packets: Sent = ${r.sent}, Received = ${r.received}, Lost = ${lost} (${Math.round((100 * lost) / r.sent)}% loss),`);
  if (r.received) { const ms = r.replies.map((x) => x.ms); out.push('Approximate round trip times in milli-seconds:', `    Minimum = ${Math.min(...ms)}ms, Maximum = ${Math.max(...ms)}ms, Average = ${avg(ms)}ms`); }
  return out;
}

function pcTrace(c: Cli, a: string[]): string[] {
  const dst = c.target(a[0] as string);
  if (typeof dst === 'string') return [`Unable to resolve target system name ${a[0]}.`];
  const hops = c.sim.trace(c.devId, dst);
  const out = [`Tracing route to ${fmtIp(dst)} over a maximum of 12 hops:`, ''];
  for (const h of hops) {
    const seen = h.probes.find((p) => p.from !== null);
    out.push(`${String(h.n).padStart(3)}   ` + h.probes.map((p) => (p.from === null ? '*' : `${p.ms} ms`).padEnd(7)).join(' ') + '  ' + (seen && seen.from !== null ? fmtIp(seen.from) : 'Request timed out.'));
  }
  out.push('', hops[hops.length - 1]?.reached ? 'Trace complete.' : 'Destination not reached.');
  return out;
}

function ipconfig(d: Device, full: boolean): string[] {
  const i = d.ifaces[0] as Iface;
  const o = ['FastEthernet0 Connection:(default port)', ''];
  if (full) o.push(`   Physical Address................: ${i.mac}`);
  o.push(`   IPv4 Address....................: ${i.ip ? fmtIp(i.ip) : '0.0.0.0'}`, `   Subnet Mask.....................: ${i.ip ? fmtIp(i.mask) : '0.0.0.0'}`, `   Default Gateway.................: ${d.gateway ? fmtIp(d.gateway) : '0.0.0.0'}`);
  return o;
}

function dhcpPc(c: Cli): string[] {
  const ip = c.sim.dhcpRequest(c.devId);
  if (!ip) return ['DHCP request failed. No server answered. Check the cable, the router port and the pool.', ...ipconfig(c.dev, false)];
  return ['DHCP request successful.', ...ipconfig(c.dev, false)];
}

function setPcIp(c: Cli, a: string[]): string[] {
  const parts = a[0]?.split(/\s+/) ?? [];
  const first = parts[0] as string;
  let mask: string | undefined;
  let gw: string | undefined;
  if (first.includes('/')) gw = parts[1];
  else { mask = parts[1]; gw = parts[2]; }
  const r = parseAddrMask(first, mask);
  if (typeof r === 'string') return [r, 'Use: ip ADDRESS/LENGTH [GATEWAY]  or  ip ADDRESS MASK [GATEWAY]'];
  if (!isUsableHost(r.ip, r.mask)) return ['That address cannot be used by a host (network, broadcast or reserved).'];
  let g = 0;
  if (gw) { const p = parseIp(gw); if (p === null) return ['The gateway is not a valid address.']; g = p; }
  const i = c.dev.ifaces[0] as Iface;
  i.ip = r.ip; i.mask = r.mask; i.dhcp = false; c.dev.gateway = g; c.dev.arp = {};
  return [`Set ${c.dev.name}: ${fmtIp(r.ip)} ${fmtIp(r.mask)}${g ? ` gateway ${fmtIp(g)}` : ''}`];
}

const overlap = (d: Device, self: Iface, ip: number, mask: number): Iface | undefined =>
  d.ifaces.find((o) => o !== self && o.ip && (netOf(ip, Math.min(mask, o.mask) >>> 0) === netOf(o.ip, Math.min(mask, o.mask) >>> 0)));

const routeArgs = (a: string[]): { net: number; mask: number; via: number } | null => {
  const n = parseIp(a[0] as string), m = parseIp(a[1] as string), v = parseIp(a[2] as string);
  if (n === null || m === null || v === null || maskLen(m) < 0) return null;
  return { net: netOf(n, m), mask: m, via: v };
};


// ---- access lists and DHCP helpers

function readSpec(t: string[], at: number): { spec: AclSpec; next: number } | string {
  const w = t[at];
  if (w === undefined) return 'Incomplete command.';
  if (w === 'any') return { spec: { ip: 0, wild: 0xffffffff }, next: at + 1 };
  if (w === 'host') {
    const a = parseIp(t[at + 1] ?? '');
    return a === null ? 'host needs an address.' : { spec: { ip: a, wild: 0 }, next: at + 2 };
  }
  const a = parseIp(w);
  if (a === null) return `${w} is not an address. Use any, host ADDRESS or ADDRESS WILDCARD.`;
  const wild = t[at + 1] === undefined ? null : parseIp(t[at + 1] as string);
  if (wild === null) return { spec: { ip: a, wild: 0 }, next: at + 1 };
  return { spec: { ip: (a & ~wild) >>> 0, wild }, next: at + 2 };
}

/** Reads: permit|deny [icmp|ip] SOURCE [DESTINATION]. Standard lists take only a source. */
function parseRule(kind: 'standard' | 'extended', t: string[]): AclRule | string {
  const action = t[0];
  if (action !== 'permit' && action !== 'deny') return 'Start with permit or deny.';
  let at = 1;
  let proto: 'ip' | 'icmp' = 'ip';
  if (kind === 'extended') {
    const p = t[at];
    if (p === 'ip' || p === 'icmp') { proto = p; at++; }
    else if (p === 'tcp' || p === 'udp') return 'This lite simulator only sends ICMP. Use ip or icmp.';
    else return 'Use ip or icmp after permit or deny.';
  }
  const src = readSpec(t, at);
  if (typeof src === 'string') return src;
  let dst: AclSpec = { ip: 0, wild: 0xffffffff };
  at = src.next;
  if (kind === 'extended') {
    const d = readSpec(t, at);
    if (typeof d === 'string') return d;
    dst = d.spec; at = d.next;
  }
  if (t[at] !== undefined) return `Unexpected word ${t[at]}.`;
  return { action, proto, src: src.spec, dst, hits: 0 };
}

const specText = (s: AclSpec): string => (s.wild === 0xffffffff ? 'any' : s.wild === 0 ? `host ${fmtIp(s.ip)}` : `${fmtIp(s.ip)} ${fmtIp(s.wild)}`);
const ruleText = (kind: 'standard' | 'extended', r: AclRule): string => (kind === 'standard' ? `${r.action} ${specText(r.src)}` : `${r.action} ${r.proto} ${specText(r.src)} ${specText(r.dst)}`);

function addRule(c: Cli, name: string, words: string[]): string[] | void {
  const acl = c.dev.acls?.[name];
  if (!acl) return ['% No such access list.'];
  const r = parseRule(acl.kind, words);
  if (typeof r === 'string') return [`% ${r}`];
  acl.rules.push(r);
}

function numberedAcl(c: Cli, text: string): string[] | void {
  const t = text.split(/\s+/);
  const n = Number(t[0]);
  if (!Number.isInteger(n) || !((n >= 1 && n <= 99) || (n >= 100 && n <= 199))) return ['% Access list number must be 1 to 99 (standard) or 100 to 199 (extended).'];
  const kind = n < 100 ? 'standard' : 'extended';
  const d = c.dev;
  d.acls ??= {};
  const name = String(n);
  const had = d.acls[name];
  if (had && had.kind !== kind) return ['% That list already exists with another type.'];
  const probe = parseRule(kind, t.slice(1));
  if (typeof probe === 'string') return [`% ${probe}`];
  if (!had) d.acls[name] = { kind, rules: [] };
  (d.acls[name] as NonNullable<Device['acls']>[string]).rules.push(probe);
}

function showAcls(d: Device): string[] {
  const o: string[] = [];
  for (const [name, a] of Object.entries(d.acls ?? {})) {
    o.push(`${a.kind === 'standard' ? 'Standard' : 'Extended'} IP access list ${name}`);
    a.rules.forEach((r, k) => o.push(`    ${(k + 1) * 10} ${ruleText(a.kind, r)}${r.hits ? ` (${r.hits} match${r.hits === 1 ? '' : 'es'})` : ''}`));
  }
  return o.length ? o : ['No access lists are set.'];
}

function showDhcp(d: Device): string[] {
  const o = ['Bindings from all pools', 'IP address       Client MAC       Pool'];
  for (const l of d.leases ?? []) o.push(`${fmtIp(l.ip).padEnd(16)} ${l.mac}  ${l.pool}`);
  if (!(d.leases ?? []).length) o.push('(none yet)');
  return o;
}

// ---- the command table

const COMMANDS: Cmd[] = [
  // PC
  { pat: ['ipconfig'], modes: ['pc'], help: 'show the address', run: (_a, c) => ipconfig(c.dev, false) },
  { pat: ['ipconfig', '/all'], modes: ['pc'], help: 'show everything', run: (_a, c) => ipconfig(c.dev, true) },
  { pat: ['ip', 'dhcp'], modes: ['pc'], kinds: ['pc'], help: 'ask a DHCP server for an address', run: (_a, c) => dhcpPc(c) },
  { pat: ['ipconfig', '/renew'], modes: ['pc'], kinds: ['pc'], help: 'ask a DHCP server for an address', run: (_a, c) => dhcpPc(c) },
  { pat: ['ip', '<*>'], modes: ['pc'], help: 'set the address: ip 10.0.0.2/24 10.0.0.1', run: (a, c) => setPcIp(c, a) },
  { pat: ['ping', '<host>'], modes: ['pc'], help: 'send four echo requests', run: (a, c) => pcPing(c, a) },
  { pat: ['tracert', '<host>'], modes: ['pc'], help: 'show the route', run: (a, c) => pcTrace(c, a) },
  { pat: ['arp', '-a'], modes: ['pc'], help: 'show learned addresses', run: (_a, c) => { const t = Object.entries(c.dev.arp); return t.length ? ['  Internet Address      Physical Address      Type', ...t.map(([ip, e]) => `  ${ip.padEnd(20)}  ${e.mac.padEnd(20)}  dynamic`)] : ['No ARP entries found.']; } },
  { pat: ['dhcp', 'pool', '<*>'], modes: ['pc'], kinds: ['server'], help: 'serve addresses: dhcp pool 192.168.10.0/24 [GATEWAY] [FIRST]', run: (a, c) => {
    const t = (a[0] as string).split(/\s+/);
    const r = parseAddrMask(t[0] as string);
    if (typeof r === 'string') return [r, 'Use: dhcp pool NETWORK/LENGTH [GATEWAY] [FIRST-ADDRESS]'];
    const net = netOf(r.ip, r.mask);
    const gw = t[1] === undefined ? 0 : parseIp(t[1]);
    const first = t[2] === undefined ? 0 : parseIp(t[2]);
    if (gw === null || first === null || t.length > 3) return ['Use: dhcp pool NETWORK/LENGTH [GATEWAY] [FIRST-ADDRESS]'];
    const mine = (c.dev.ifaces[0] as Iface).ip;
    if (!mine || netOf(mine, r.mask) !== net) return ['Give this server an address on that network first: ip ADDRESS/LENGTH'];
    c.dev.pools = [{ name: 'server', net, mask: r.mask, gateway: gw, dns: 0 }];
    c.dev.excluded = first > net + 1 ? [{ from: net + 1, to: first - 1 }] : [];
    return [`DHCP is on. Pool ${fmtIp(net)}/${maskLen(r.mask)}${gw ? ` gateway ${fmtIp(gw)}` : ''}${first > net + 1 ? `, first address ${fmtIp(first)}` : ''}.`];
  } },
  { pat: ['dhcp', 'off'], modes: ['pc'], kinds: ['server'], help: 'stop serving addresses', run: (_a, c) => { c.dev.pools = []; c.dev.excluded = []; return ['DHCP is off.']; } },
  { pat: ['show', 'dhcp'], modes: ['pc'], kinds: ['server'], help: 'pool and leases', run: (_a, c) => { const p = c.dev.pools?.[0]; return [p ? `Pool ${fmtIp(p.net)}/${maskLen(p.mask)}${p.gateway ? ` gateway ${fmtIp(p.gateway)}` : ''}` : 'DHCP is off. Use: dhcp pool 192.168.10.0/24 [GATEWAY] [FIRST]', ...showDhcp(c.dev)]; } },
  { pat: ['help'], modes: ['pc'], help: 'list commands', run: (_a, c) => [...(c.dev.kind === 'server' ? ['dhcp pool NET/LEN [GW] [FIRST]   hand out addresses', 'dhcp off            stop handing out addresses', 'show dhcp           pool and leases'] : []), 'ipconfig            show the address', 'ipconfig /all        show everything', 'ip ADDR/LEN [GW]    set the address and gateway (or ip ADDR MASK [GW])', ...(c.dev.kind === 'pc' ? ['ip dhcp             ask a DHCP server for an address (also ipconfig /renew)'] : []), 'ping HOST           HOST is an address or a device name', 'tracert HOST        show the route', 'arp -a              show learned addresses', 'exit                close this window'] },
  { pat: ['exit'], modes: ['pc'], help: 'close', run: () => undefined },

  // user and privileged
  { pat: ['enable'], modes: ['user'], help: 'turn on privileged commands', run: (_a, c) => { c.mode = 'priv'; } },
  { pat: ['disable'], modes: ['priv'], help: 'turn off privileged commands', run: (_a, c) => { c.mode = 'user'; } },
  { pat: ['exit'], modes: ['user', 'priv'], help: 'close', run: () => undefined },
  { pat: ['configure', 'terminal'], modes: ['priv'], help: 'change the configuration', run: (_a, c) => { c.mode = 'config'; return ['Enter configuration commands, one per line. End with exit or end.']; } },
  { pat: ['show', 'running-config'], modes: ['priv'], help: 'current configuration', run: (_a, c) => runningConfig(c.dev) },
  { pat: ['show', 'ip', 'interface', 'brief'], modes: IOS_MODES, help: 'ports and addresses', run: (_a, c) => ifBrief(c.dev, c.sim) },
  { pat: ['show', 'ip', 'route'], modes: IOS_MODES, kinds: ['router'], help: 'routing table', run: (_a, c) => routeTable(c.dev, c.sim) },
  { pat: ['show', 'arp'], modes: IOS_MODES, kinds: ['router'], help: 'learned addresses', run: (_a, c) => arpTable(c.dev) },
  { pat: ['show', 'ip', 'arp'], modes: IOS_MODES, kinds: ['router'], help: 'learned addresses', run: (_a, c) => arpTable(c.dev) },
  { pat: ['show', 'mac', 'address-table'], modes: IOS_MODES, kinds: ['switch'], help: 'learned MAC addresses', run: (_a, c) => macTable(c.dev) },
  { pat: ['show', 'vlan', 'brief'], modes: IOS_MODES, kinds: ['switch'], help: 'VLANs and their ports', run: (_a, c) => vlanBrief(c.dev) },
  { pat: ['show', 'version'], modes: IOS_MODES, help: 'about this device', run: (_a, c) => [`${c.dev.name}: lite network simulator, ${c.dev.kind}.`, `Base ethernet MAC address: ${c.dev.ifaces[0]?.mac}`] },
  { pat: ['ping', '<host>'], modes: IOS_MODES, kinds: ['router'], help: 'send echo requests', run: (a, c) => iosPing(c, a) },
  { pat: ['traceroute', '<host>'], modes: IOS_MODES, kinds: ['router'], help: 'show the route', run: (a, c) => iosTrace(c, a) },
  { pat: ['write', 'memory'], modes: ['priv'], help: 'save', run: () => ['Building configuration...', '[OK]'] },
  { pat: ['copy', 'running-config', 'startup-config'], modes: ['priv'], help: 'save', run: () => ['Building configuration...', '[OK]'] },
  { pat: ['clear', 'arp-cache'], modes: ['priv'], kinds: ['router'], help: 'forget learned addresses', run: (_a, c) => { c.dev.arp = {}; } },
  { pat: ['clear', 'mac', 'address-table', 'dynamic'], modes: ['priv'], kinds: ['switch'], help: 'forget learned MACs', run: (_a, c) => { c.dev.macTable = []; } },

  // global configuration
  { pat: ['hostname', '<name>'], modes: ['config'], help: 'rename this device', run: (a, c) => { const e = c.sim.rename(c.devId, a[0] as string); return e ? [`% ${e}`] : undefined; } },
  { pat: ['interface', '<*>'], modes: ['config', 'if'], help: 'pick a port', run: (a, c) => { const i = c.findIface(a[0] as string); if (!i) return [`% Invalid interface. Try ${shortIface((c.dev.ifaces[0] as Iface).name).toLowerCase()}.`]; c.iface = i; c.mode = 'if'; } },
  { pat: ['ip', 'route', '<net>', '<mask>', '<via>'], modes: ['config'], kinds: ['router'], help: 'add a static route', run: (a, c) => { const r = routeArgs(a); if (!r) return ['% Bad address or mask.']; if (!c.dev.routes.some((x) => x.net === r.net && x.mask === r.mask && x.via === r.via)) c.dev.routes.push(r); } },
  { pat: ['no', 'ip', 'route', '<net>', '<mask>', '<via>'], modes: ['config'], kinds: ['router'], help: 'remove a static route', run: (a, c) => { const r = routeArgs(a); if (!r) return ['% Bad address or mask.']; c.dev.routes = c.dev.routes.filter((x) => !(x.net === r.net && x.mask === r.mask && x.via === r.via)); } },
  { pat: ['vlan', '<id>'], modes: ['config'], kinds: ['switch'], help: 'create or edit a VLAN', run: (a, c) => { const id = Number(a[0]); if (!Number.isInteger(id) || id < 1 || id > 4094) return ['% VLAN number must be from 1 to 4094.']; if (!c.dev.vlans[id]) c.dev.vlans[id] = `VLAN${String(id).padStart(4, '0')}`; c.vlan = id; c.mode = 'vlan'; } },
  { pat: ['no', 'vlan', '<id>'], modes: ['config'], kinds: ['switch'], help: 'delete a VLAN', run: (a, c) => { const id = Number(a[0]); if (id === 1) return ['% Default VLAN 1 may not be deleted.']; delete c.dev.vlans[id]; for (const i of c.dev.ifaces) if (i.vlan === id) i.vlan = 1; } },
  { pat: ['exit'], modes: ['config'], help: 'back', run: (_a, c) => { c.mode = 'priv'; } },
  { pat: ['exit'], modes: ['if', 'vlan', 'dhcp', 'acl'], help: 'back', run: (_a, c) => { c.mode = 'config'; c.iface = null; } },
  { pat: ['end'], modes: ['config', 'if', 'vlan', 'dhcp', 'acl'], help: 'back to privileged mode', run: (_a, c) => { c.mode = 'priv'; c.iface = null; } },

  // dhcp and access lists (routers)
  { pat: ['ip', 'dhcp', 'pool', '<name>'], modes: ['config'], kinds: ['router'], help: 'define an address pool', run: (a, c) => { const d = c.dev; d.pools ??= []; let p = d.pools.find((x) => x.name === a[0]); if (!p) { p = { name: a[0] as string, net: 0, mask: 0, gateway: 0, dns: 0 }; d.pools.push(p); } c.pool = p; c.mode = 'dhcp'; } },
  { pat: ['no', 'ip', 'dhcp', 'pool', '<name>'], modes: ['config'], kinds: ['router'], help: 'delete a pool', run: (a, c) => { c.dev.pools = (c.dev.pools ?? []).filter((x) => x.name !== a[0]); } },
  { pat: ['ip', 'dhcp', 'excluded-address', '<*>'], modes: ['config'], kinds: ['router'], help: 'keep addresses out of the pools', run: (a, c) => {
    const t = (a[0] as string).split(/\s+/);
    const lo = parseIp(t[0] as string), hi = t[1] === undefined ? lo : parseIp(t[1]);
    if (lo === null || hi === null || hi < lo || t.length > 2) return ['% Use: ip dhcp excluded-address LOW [HIGH]'];
    (c.dev.excluded ??= []).push({ from: lo, to: hi });
  } },
  { pat: ['network', '<net>', '<mask>'], modes: ['dhcp'], help: 'the network to hand out', run: (a, c) => { const n = parseIp(a[0] as string), m = parseIp(a[1] as string); if (n === null || m === null || maskLen(m) < 0) return ['% Bad address or mask.']; (c.pool as DhcpPool).net = netOf(n, m); (c.pool as DhcpPool).mask = m; } },
  { pat: ['default-router', '<ip>'], modes: ['dhcp'], help: 'the gateway clients receive', run: (a, c) => { const g = parseIp(a[0] as string); if (g === null) return ['% Bad address.']; (c.pool as DhcpPool).gateway = g; } },
  { pat: ['dns-server', '<ip>'], modes: ['dhcp'], help: 'the DNS server clients receive', run: (a, c) => { const g = parseIp(a[0] as string); if (g === null) return ['% Bad address.']; (c.pool as DhcpPool).dns = g; } },
  { pat: ['access-list', '<*>'], modes: ['config'], kinds: ['router'], help: 'numbered list: access-list 10 deny host 10.0.0.5', run: (a, c) => numberedAcl(c, a[0] as string) },
  { pat: ['no', 'access-list', '<name>'], modes: ['config'], kinds: ['router'], help: 'delete a list', run: (a, c) => { if (c.dev.acls) delete c.dev.acls[a[0] as string]; for (const i of c.dev.ifaces) { if (i.aclIn === a[0]) i.aclIn = ''; if (i.aclOut === a[0]) i.aclOut = ''; } } },
  { pat: ['ip', 'access-list', '<type>', '<name>'], modes: ['config'], kinds: ['router'], help: 'named list: ip access-list extended NAME', run: (a, c) => {
    const kind = (a[0] as string).toLowerCase().startsWith('s') ? 'standard' : (a[0] as string).toLowerCase().startsWith('e') ? 'extended' : null;
    if (!kind) return ['% Use standard or extended.'];
    const d = c.dev; d.acls ??= {};
    if (d.acls[a[1] as string] && d.acls[a[1] as string]?.kind !== kind) return ['% That list already exists with another type.'];
    d.acls[a[1] as string] ??= { kind, rules: [] };
    c.aclName = a[1] as string; c.mode = 'acl';
  } },
  { pat: ['permit', '<*>'], modes: ['acl'], help: 'allow matching packets', run: (a, c) => addRule(c, c.aclName, ['permit', ...(a[0] as string).split(/\s+/)]) },
  { pat: ['deny', '<*>'], modes: ['acl'], help: 'block matching packets', run: (a, c) => addRule(c, c.aclName, ['deny', ...(a[0] as string).split(/\s+/)]) },
  { pat: ['ip', 'access-group', '<name>', '<dir>'], modes: ['if'], kinds: ['router'], help: 'apply a list to the port: in or out', run: (a, c) => {
    const dir = (a[1] as string).toLowerCase();
    if (dir !== 'in' && dir !== 'out') return ['% Use in or out.'];
    const i = c.iface as Iface;
    if (!c.dev.acls?.[a[0] as string]) c.say(`% Access list ${a[0]} does not exist yet. It lets everything through until you create it.`);
    if (dir === 'in') i.aclIn = a[0] as string; else i.aclOut = a[0] as string;
  } },
  { pat: ['no', 'ip', 'access-group', '<name>', '<dir>'], modes: ['if'], kinds: ['router'], help: 'remove a list from the port', run: (a, c) => { const i = c.iface as Iface; if ((a[1] as string).toLowerCase() === 'in') i.aclIn = ''; else i.aclOut = ''; } },
  { pat: ['show', 'access-lists'], modes: IOS_MODES, kinds: ['router'], help: 'access lists and match counts', run: (_a, c) => showAcls(c.dev) },
  { pat: ['show', 'ip', 'dhcp', 'binding'], modes: IOS_MODES, kinds: ['router'], help: 'addresses handed out', run: (_a, c) => showDhcp(c.dev) },
  { pat: ['clear', 'access-list', 'counters'], modes: ['priv'], kinds: ['router'], help: 'reset match counts', run: (_a, c) => { for (const a of Object.values(c.dev.acls ?? {})) for (const r of a.rules) r.hits = 0; } },

  // vlan
  { pat: ['name', '<name>'], modes: ['vlan'], help: 'name the VLAN', run: (a, c) => { c.dev.vlans[c.vlan] = a[0] as string; } },

  // interface
  { pat: ['ip', 'address', '<ip>', '<mask>'], modes: ['if'], kinds: ['router'], help: 'set the address', run: (a, c) => {
    const r = parseAddrMask(a[0] as string, a[1]);
    if (typeof r === 'string') return [`% ${r}`];
    const i = c.iface as Iface;
    if (!isUsableHost(r.ip, r.mask)) return ['% Bad mask for this address (network or broadcast address).'];
    const o = overlap(c.dev, i, r.ip, r.mask);
    if (o) return [`% ${fmtIp(netOf(r.ip, r.mask))} overlaps with ${o.name}`];
    i.ip = r.ip; i.mask = r.mask; c.dev.arp = {};
  } },
  { pat: ['no', 'ip', 'address'], modes: ['if'], kinds: ['router'], help: 'remove the address', run: (_a, c) => { const i = c.iface as Iface; i.ip = 0; i.mask = 0; } },
  { pat: ['shutdown'], modes: ['if'], help: 'turn the port off', run: (_a, c) => { const i = c.iface as Iface; const was = c.sim.linkUp(i); i.shut = true; c.linkMessages(i, was); } },
  { pat: ['no', 'shutdown'], modes: ['if'], help: 'turn the port on', run: (_a, c) => { const i = c.iface as Iface; const was = c.sim.linkUp(i); i.shut = false; c.linkMessages(i, was); } },
  { pat: ['description', '<*>'], modes: ['if'], help: 'label the port', run: (a, c) => { (c.iface as Iface).desc = a[0] as string; } },
  { pat: ['switchport', 'mode', 'access'], modes: ['if'], kinds: ['switch'], help: 'use as an access port', run: () => undefined },
  { pat: ['switchport', 'access', 'vlan', '<id>'], modes: ['if'], kinds: ['switch'], help: 'put the port in a VLAN', run: (a, c) => { const id = Number(a[0]); if (!Number.isInteger(id) || id < 1 || id > 4094) return ['% VLAN number must be from 1 to 4094.']; if (!c.dev.vlans[id]) { c.dev.vlans[id] = `VLAN${String(id).padStart(4, '0')}`; c.say(`% Access VLAN does not exist. Creating vlan ${id}`); } (c.iface as Iface).vlan = id; c.dev.macTable = []; } },
  { pat: ['no', 'switchport', 'access', 'vlan'], modes: ['if'], kinds: ['switch'], help: 'back to VLAN 1', run: (_a, c) => { (c.iface as Iface).vlan = 1; c.dev.macTable = []; } },
];
