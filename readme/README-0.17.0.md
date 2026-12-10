# myshell 0.17.0

Simulator DHCP and access lists, and a better process panel.

## Simulator
- DHCP
  - Router: `ip dhcp excluded-address LOW [HIGH]`, `ip dhcp pool NAME`, `network NET MASK`, `default-router IP`, `dns-server IP`.
  - PC: `ip dhcp` or `ipconfig /renew`.
  - `show ip dhcp binding` lists the leases. A full pool or a missing server gives a clear message.
- Access lists
  - Numbered: `access-list 10 deny host 10.0.0.5` (standard, 1 to 99) and `access-list 100 deny icmp host A host B` (extended, 100 to 199).
  - Named: `ip access-list standard|extended NAME`, then `permit` and `deny` lines.
  - Apply with `ip access-group NAME in` or `out` on a router port. Remove with `no ...`.
  - A denied ping shows `U`, as on IOS. Every list ends with an implicit deny.
  - `show access-lists` shows match counts. `clear access-list counters` resets them.
  - Only `ip` and `icmp` exist, because the simulator only sends ICMP.
- Two new labs under `o`: DHCP and access lists. Press `g` for the goal.
- Not included: NAT and OSPF. They need a much bigger simulator.

## Process panel (Ctrl+P)
- A CPU graph and a memory graph at the top.
- `/` filters by name or pid. Enter keeps it, Esc clears it.

## Tests
233 UI tests and 1,570 Python tests pass.
