import { Sim, type Device } from './engine.js';
import { lenToMask, parseIp } from './net.js';

export interface Example { id: string; title: string; goal: string[]; build: () => Sim }

const ip = (s: string): number => parseIp(s) as number;

function pc(s: Sim, x: number, y: number, addr: string, gw: string, name?: string): Device {
  const d = s.addDevice('pc', x, y, name);
  const i = d.ifaces[0]!;
  i.ip = ip(addr); i.mask = lenToMask(24); d.gateway = gw ? ip(gw) : 0;
  return d;
}

function port(d: Device, n: number, addr: string): void {
  const i = d.ifaces[n]!;
  i.ip = ip(addr); i.mask = lenToMask(24); i.shut = false;
}

export const EXAMPLES: Example[] = [
  {
    id: 'basic', title: 'Two PCs and a switch',
    goal: ['Open PC0 and run: ping PC1', 'Watch the first ping time out while ARP finds the address.', 'Press e to step through the packets. Open Switch0 and run: show mac address-table'],
    build: () => {
      const s = new Sim();
      const a = pc(s, 0, 1, '192.168.1.10', '');
      const sw = s.addDevice('switch', 1, 1);
      const b = pc(s, 2, 1, '192.168.1.11', '');
      s.connect(a.id, sw.id); s.connect(b.id, sw.id);
      return s;
    },
  },
  {
    id: 'router', title: 'Two networks and a router',
    goal: ['PC0 is on 192.168.1.0/24 and PC1 is on 10.0.0.0/24.', 'Open PC0 and run: ping 10.0.0.10', 'Then run: tracert 10.0.0.10 and open Router0 to run: show ip route'],
    build: () => {
      const s = new Sim();
      const a = pc(s, 0, 0, '192.168.1.10', '192.168.1.1');
      const sw0 = s.addDevice('switch', 1, 0);
      const r = s.addDevice('router', 2, 1);
      const sw1 = s.addDevice('switch', 3, 0);
      const b = pc(s, 4, 0, '10.0.0.10', '10.0.0.1');
      s.connect(a.id, sw0.id); s.connect(sw0.id, r.id); s.connect(r.id, sw1.id); s.connect(sw1.id, b.id);
      port(r, 0, '192.168.1.1'); port(r, 1, '10.0.0.1');
      return s;
    },
  },
  {
    id: 'static', title: 'Lab: join two routers with static routes',
    goal: ['The addresses are set, but the routers do not know each other\'s LAN.', 'Run ping 10.2.2.10 on PC0. It fails.', 'On Router0: enable, configure terminal, ip route 10.2.2.0 255.255.255.0 172.16.0.2', 'On Router1: ip route 192.168.1.0 255.255.255.0 172.16.0.1', 'Ping again, then press e to follow the packet across both routers.'],
    build: () => {
      const s = new Sim();
      const a = pc(s, 0, 0, '192.168.1.10', '192.168.1.1');
      const r0 = s.addDevice('router', 1, 1);
      const r1 = s.addDevice('router', 3, 1);
      const b = pc(s, 4, 0, '10.2.2.10', '10.2.2.1');
      s.connect(a.id, r0.id); s.connect(r0.id, r1.id); s.connect(r1.id, b.id);
      port(r0, 0, '192.168.1.1'); port(r0, 1, '172.16.0.1');
      port(r1, 0, '172.16.0.2'); port(r1, 1, '10.2.2.1');
      return s;
    },
  },
  {
    id: 'vlan', title: 'Lab: split a switch into two VLANs',
    goal: ['Four PCs share one switch, so they all reach each other.', 'On Switch0: enable, configure terminal, interface fa0/3, switchport access vlan 20', 'Do the same for fa0/4. Then ping PC2 from PC0. It fails, because VLANs are separate.', 'Ping PC1 from PC0. It still works.'],
    build: () => {
      const s = new Sim();
      const sw = s.addDevice('switch', 2, 1);
      const pcs = [pc(s, 0, 0, '192.168.1.10', ''), pc(s, 1, 0, '192.168.1.11', ''), pc(s, 3, 0, '192.168.1.12', ''), pc(s, 4, 0, '192.168.1.13', '')];
      for (const p of pcs) s.connect(p.id, sw.id);
      return s;
    },
  },
  {
    id: 'dhcp', title: 'Lab: hand out addresses with DHCP',
    goal: ['Three PCs have no address. Router0 is cabled but has no DHCP pool.', 'On Router0: enable, configure terminal, interface gi0/0, ip address 192.168.10.1 255.255.255.0, no shutdown, exit', 'Then: ip dhcp excluded-address 192.168.10.1 192.168.10.9', 'Then: ip dhcp pool LAN, network 192.168.10.0 255.255.255.0, default-router 192.168.10.1', 'On each PC run: ip dhcp. Check Router0 with: show ip dhcp binding'],
    build: () => {
      const s = new Sim();
      const sw = s.addDevice('switch', 2, 0);
      const r = s.addDevice('router', 2, 1);
      s.connect(sw.id, r.id);
      for (const x of [0, 1, 3]) { const p = s.addDevice('pc', x, 0); s.connect(p.id, sw.id); }
      return s;
    },
  },
  {
    id: 'acl', title: 'Lab: block one PC with an access list',
    goal: ['PC0 and PC1 are on 192.168.1.0/24. PC2 is a server on 10.0.0.0/24.', 'Block only PC0 from reaching PC2. PC1 must still reach it.', 'On Router0: enable, configure terminal', 'access-list 100 deny icmp host 192.168.1.10 host 10.0.0.10', 'access-list 100 permit ip any any', 'interface gi0/0, ip access-group 100 in', 'Ping PC2 from PC0 (U) and from PC1 (works). Run show access-lists to see the match counts.'],
    build: () => {
      const s = new Sim();
      const a = pc(s, 0, 0, '192.168.1.10', '192.168.1.1');
      const a2 = pc(s, 0, 2, '192.168.1.11', '192.168.1.1');
      const sw0 = s.addDevice('switch', 1, 1);
      const r = s.addDevice('router', 2, 1);
      const sw1 = s.addDevice('switch', 3, 1);
      const srv = pc(s, 4, 0, '10.0.0.10', '10.0.0.1');
      s.connect(a.id, sw0.id); s.connect(a2.id, sw0.id); s.connect(sw0.id, r.id); s.connect(r.id, sw1.id); s.connect(sw1.id, srv.id);
      port(r, 0, '192.168.1.1'); port(r, 1, '10.0.0.1');
      return s;
    },
  },
  {
    id: 'dhcpserver', title: 'Lab: a DHCP server on the LAN',
    goal: ['Server0 sits on the LAN with the address 192.168.10.2. Three PCs have no address.', 'Open Server0 and run: dhcp pool 192.168.10.0/24 192.168.10.1 192.168.10.10', 'That hands out 192.168.10.10 and up, with 192.168.10.1 as the gateway.', 'Open each PC and run: ip dhcp. Then run show dhcp on Server0 to see the leases.'],
    build: () => {
      const s = new Sim();
      const sw = s.addDevice('switch', 2, 1);
      const srv = s.addDevice('server', 2, 0);
      srv.ifaces[0]!.ip = ip('192.168.10.2'); srv.ifaces[0]!.mask = lenToMask(24);
      s.connect(srv.id, sw.id);
      for (const x of [0, 1, 3]) { const p = s.addDevice('pc', x, 2); s.connect(p.id, sw.id); }
      return s;
    },
  },
];
