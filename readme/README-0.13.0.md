# myshell 0.13.0

Network simulator.

## What is new
- `sim` opens a lite packet tracer inside the screen. Alias: `netsim`.
- Devices: PC, switch and router on a grid map. Links turn green when up and red when down.
- Routers and switches use Cisco-style commands:
  - `enable`, `configure terminal`, `hostname`, `interface gi0/0`, `ip address`, `no shutdown`
  - `ip route NET MASK NEXT-HOP`, `vlan 10`, `switchport mode access`, `switchport access vlan 10`
  - `show running-config`, `show ip interface brief`, `show ip route`, `show arp`, `show mac address-table`, `show vlan brief`
  - `ping`, `traceroute`, `write memory`. Use `?` for help and Tab to complete.
- PCs use `ip 10.0.0.2/24 10.0.0.1`, `ipconfig`, `ping`, `tracert` and `arp -a`.
- Press `p` for a quick ping and `e` to step through each packet.
- Four labs under `o`: basic, router, static routes and VLANs. Each shows its goal. Press `g` to read it again.
- Save with `w`. Maps live in `~/.myshell/sim`.

## Keys
| Key | Action |
|---|---|
| arrows | move the cursor |
| a | add device (p, s or r) |
| Enter | open the device |
| l / u | link / unlink from this device to the next you pick |
| p | ping to the next device you pick |
| e | step through packets |
| m, x, r | move, delete, rename |
| o, w, n | open a lab or map, save, new map |
| g, ? | goal, help |
| Esc | leave |

## Tests
216 UI tests and 1,551 Python tests pass.
