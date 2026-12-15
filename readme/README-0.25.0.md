# myshell 0.25.0

Packet list, export and import in the network simulator.

## Packet list
- Press `t` on the map after a ping or a traceroute.
- Each line shows the number, the sender, the receiver and the packet: ARP, ICMP echo request, reply, time exceeded, DHCP.
- Dropped frames show an `x` and the reason.
- `↑` `↓` `PgUp` `PgDn` scroll. `Esc` closes.

## Export and import
- `f` asks for a file name and writes the map there. The default is the map name plus `.netsim.json`.
- `i` asks for a file name and opens it. The map you had is saved as the last one first.
- An export never overwrites a file. A damaged file or one with no devices gives a message and changes nothing.
- Share the file with a classmate. They press `i` and type its name.

## Traceroute
- It was already there: `tracert HOST` on a PC and `traceroute HOST` on a router.

## Tests
294 UI tests pass. A real terminal run showed the packet list after a ping. No Python file changed.
