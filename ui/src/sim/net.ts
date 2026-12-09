/** IPv4 helpers. Addresses are unsigned 32 bit numbers. */

export function parseIp(s: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s.trim());
  if (!m) return null;
  let n = 0;
  for (let i = 1; i <= 4; i++) {
    const v = Number(m[i]);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n >>> 0;
}

export function fmtIp(n: number): string {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

/** Prefix length of a mask, or -1 when the mask is not a run of ones followed by zeros. */
export function maskLen(mask: number): number {
  let len = 0;
  let i = 31;
  while (i >= 0 && ((mask >>> i) & 1) === 1) { len++; i--; }
  while (i >= 0) { if (((mask >>> i) & 1) === 1) return -1; i--; }
  return len;
}

export function lenToMask(len: number): number {
  return len <= 0 ? 0 : (0xffffffff << (32 - len)) >>> 0;
}

export function netOf(ip: number, mask: number): number {
  return (ip & mask) >>> 0;
}

/** Reads "10.0.0.1/24", or an address with a separate dotted mask. */
export function parseAddrMask(addr: string, mask?: string): { ip: number; mask: number } | string {
  let ipText = addr;
  let m: number | null = null;
  if (addr.includes('/')) {
    const [a, l] = addr.split('/') as [string, string];
    ipText = a;
    const len = Number(l);
    if (!/^\d+$/.test(l) || len < 0 || len > 32) return 'The prefix length must be from 0 to 32.';
    m = lenToMask(len);
  } else if (mask !== undefined) {
    m = parseIp(mask);
    if (m === null || maskLen(m) < 0) return 'That is not a valid subnet mask.';
  } else return 'Give a mask, such as 255.255.255.0 or /24.';
  const ip = parseIp(ipText);
  if (ip === null) return 'That is not a valid IPv4 address.';
  return { ip, mask: m };
}

export function isUsableHost(ip: number, mask: number): boolean {
  const len = maskLen(mask);
  if (len >= 31) return true;
  const net = netOf(ip, mask);
  return ip !== net && ip !== ((net | (~mask >>> 0)) >>> 0) && ip !== 0 && (ip >>> 24) !== 127 && (ip >>> 28) < 14;
}
