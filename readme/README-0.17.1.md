# myshell 0.17.1

Device icons in the network simulator.

## Simulator
- Each device draws its own icon on the map.
  - PC: a monitor with a stand.
  - Switch: a double-line box with port dots.
  - Server: a rack with two bays.
  - Router: a rounded box with crossing arrows.
- Routers show a DHCP flag when a pool is set and an ACL flag when a list is set.
- New Server device. Press `v` or use `a`.
  - `dhcp pool 192.168.10.0/24 192.168.10.1 20` makes it a DHCP server.
  - `show dhcp` lists leases. `dhcp off` stops it.
  - The rack shows `DHCP` when a pool is active.
- Seventh lab under `o`: a DHCP server on the LAN.

## Tests
237 UI tests and 1,570 Python tests pass.
