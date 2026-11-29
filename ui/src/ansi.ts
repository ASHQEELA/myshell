import type { Palette } from './theme.js';
import type { Row, Seg } from './text.js';

/** Turn the colors a program prints into colors from the screen's palette, so they match the theme. */
function role(p: Palette, n: number): string {
  switch (n % 10) {
    case 0: return p.muted;   // black and bright black
    case 1: return p.error;
    case 2: return p.success;
    case 3: return p.warn;
    case 4: return p.accent;
    case 5: return p.info;
    case 6: return p.info;
    default: return p.text;   // white
  }
}

interface Pen { c?: string; bg?: string; b: boolean; u: boolean; rev: boolean }

const hex = (r: number, g: number, b: number): string =>
  '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');

export function parseAnsi(line: string, p: Palette): Row {
  const out: Seg[] = [];
  let pen: Pen = { b: false, u: false, rev: false };
  const flush = (t: string): void => {
    if (!t) return;
    let c = pen.c ?? p.text;
    let bg = pen.bg ?? p.panelBg;
    if (pen.rev) [c, bg] = [pen.bg ?? p.panelBg, pen.c ?? p.text];
    else if (pen.bg && !pen.c) c = p.panelBg; // dark marks drawn on a colored background
    out.push({ t, c, bg, b: pen.b, u: pen.u });
  };
  const re = /\x1b\[([0-9;]*)m/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    flush(line.slice(last, m.index));
    last = re.lastIndex;
    const codes = (m[1] ?? '').split(';').map((x) => (x === '' ? 0 : Number(x)));
    for (let i = 0; i < codes.length; i++) {
      const n = codes[i] as number;
      if (n === 0) pen = { b: false, u: false, rev: false };
      else if (n === 1) pen.b = true;
      else if (n === 22) pen.b = false;
      else if (n === 4) pen.u = true;
      else if (n === 24) pen.u = false;
      else if (n === 7) pen.rev = true;
      else if (n === 27) pen.rev = false;
      else if (n === 39) delete pen.c;
      else if (n === 49) delete pen.bg;
      else if ((n >= 30 && n <= 37) || (n >= 90 && n <= 97)) pen.c = n === 30 && pen.bg ? p.panelBg : role(p, n);
      else if ((n >= 40 && n <= 47) || (n >= 100 && n <= 107)) pen.bg = role(p, n);
      else if (n === 38 || n === 48) {
        const target = n === 38 ? 'c' : 'bg';
        if (codes[i + 1] === 2) {
          pen[target] = hex(codes[i + 2] ?? 0, codes[i + 3] ?? 0, codes[i + 4] ?? 0);
          i += 4;
        } else if (codes[i + 1] === 5) i += 2;
      }
    }
  }
  flush(line.slice(last));
  return out.length ? out : [];
}
