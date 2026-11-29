import stringWidth from 'string-width';
import wrapAnsi from 'wrap-ansi';

/** A piece of a row. Rows are lists of these. */
export interface Seg {
  t: string;
  c?: string;   // text color
  bg?: string;  // background color
  b?: boolean;  // bold
  u?: boolean;  // underline
  i?: boolean;  // inverse
}
export type Row = Seg[];

export const cells = (text: string): number => stringWidth(text);

// Keep color codes (SGR). Remove every other escape sequence, which would move the cursor
// or clear the screen and break the layout.
const OTHER_ESC = /\x1b\[(?![0-9;]*m)[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Za-z0-9]|\x1b[=>78cDEHMNOZ]/g;
const CTRL = /[\x00-\x08\x0b\x0c\x0e-\x1a\x1c-\x1f\x7f]/g;

export function sanitize(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r(?!\n)/g, '\n').replace(OTHER_ESC, '').replace(CTRL, '').replace(/\t/g, '    ');
}

/** Break text into terminal rows no wider than width. Keeps color codes. */
export function wrapText(text: string, width: number): string[] {
  const w = Math.max(1, width);
  const out: string[] = [];
  for (const line of sanitize(text).split('\n')) {
    out.push(...wrapAnsi(line, w, { hard: true, trim: false, wordWrap: false }).split('\n'));
  }
  return out;
}

export function truncate(text: string, width: number): string {
  if (width <= 0) return '';
  if (cells(text) <= width) return text;
  let out = '';
  let used = 0;
  for (const ch of text) {
    const w = cells(ch);
    if (used + w > width - 1) break;
    out += ch;
    used += w;
  }
  return out + '…';
}

export const pad = (text: string, width: number): string => text + ' '.repeat(Math.max(0, width - cells(text)));

export function humanSize(n: number): string {
  if (n < 1024) return `${n}B`;
  const units = ['K', 'M', 'G'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)}${units[i]}`;
}

export function memText(kb: number): string {
  if (kb >= 1024 * 1024) return `${(kb / 1024 / 1024).toFixed(1)}G`;
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)}M`;
  return `${kb}K`;
}

export function shortPath(path: string, home: string): string {
  if (home && (path === home || path.startsWith(home + '/') || path.startsWith(home + '\\'))) return '~' + path.slice(home.length);
  return path;
}

export function quote(name: string): string {
  if (name !== '' && /^[\w@%+=:,./~-]+$/.test(name)) return name;
  return '"' + name.replace(/"/g, '\\"') + '"';
}

/** Fit a row to exactly width cells: cut with an ellipsis or pad with spaces. */
export function fitRow(row: Row, width: number, fill?: Seg): Row {
  const total = row.reduce((n, s) => n + cells(s.t), 0);
  const limit = total <= width ? width : Math.max(0, width - 1);
  const out: Row = [];
  let used = 0;
  for (const seg of row) {
    let kept = '';
    for (const ch of seg.t) {
      const w = cells(ch);
      if (used + w > limit) break;
      kept += ch;
      used += w;
    }
    if (kept) out.push({ ...seg, t: kept });
    if (used >= limit) break;
  }
  if (total > width && width > 0) {
    const last = row[row.length - 1];
    out.push({ ...(last ?? {}), t: '…' });
    used += 1;
  }
  if (used < width) out.push({ ...(fill ?? {}), t: ' '.repeat(width - used) });
  return out;
}
