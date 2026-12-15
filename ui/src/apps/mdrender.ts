import type { Palette } from '../theme.js';
import { cells, type Row, type Seg } from '../text.js';

/** One styled character, used while wrapping. */
interface Ch { ch: string; st: Omit<Seg, 't'> }

export interface Rendered { rows: Row[]; /** For each source line, the first rendered row that shows it. */ lineRow: number[] }

const INLINE = /(!\[([^\]]*)\]\(([^)]*)\))|(\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\))|(`+)([^`]+?)\7|(\*\*|(?<![A-Za-z0-9])__)(.+?)\9|(~~)(.+?)\11|(\*|(?<![A-Za-z0-9])_)([^\s*_](?:.*?[^\s*_])?)\13/g;

/** Inline markdown as styled characters: bold, emphasis, code, links, images and strike. */
export function inline(text: string, p: Palette, bg: string, base: Omit<Seg, 't'> = {}): Ch[] {
  const out: Ch[] = [];
  const push = (s: string, st: Omit<Seg, 't'>): void => { for (const ch of s) out.push({ ch, st: { bg, ...base, ...st } }); };
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index as number;
    if (at > last) push(text.slice(last, at).replace(/\\([\\`*_{}\[\]()#+\-.!~|>])/g, '$1'), {});
    last = at + m[0].length;
    if (m[1]) push(`[image: ${m[2] || m[3]}]`, { c: p.info });
    else if (m[4]) { push(m[5] as string, { c: p.accent, u: true }); push(` (${m[6]})`, { c: p.muted }); }
    else if (m[7]) push(m[8] as string, { c: p.warn, bg: p.selectBg });
    else if (m[9]) out.push(...inline(m[10] as string, p, bg, { ...base, b: true }));
    else if (m[11]) out.push(...inline(m[12] as string, p, bg, { ...base, c: p.muted }));
    else out.push(...inline(m[14] as string, p, bg, { ...base, c: p.info, u: true }));
  }
  if (last < text.length) push(text.slice(last).replace(/\\([\\`*_{}\[\]()#+\-.!~|>])/g, '$1'), {});
  return out;
}

const same = (a: Omit<Seg, 't'>, b: Omit<Seg, 't'>): boolean => a.c === b.c && a.bg === b.bg && a.b === b.b && a.u === b.u && a.i === b.i;

export function toRow(chars: Ch[]): Row {
  const row: Row = [];
  for (const { ch, st } of chars) {
    const last = row[row.length - 1];
    if (last && same(last, st)) last.t += ch; else row.push({ t: ch, ...st });
  }
  return row;
}

/** Break styled characters into lines no wider than `width`, at spaces when there is one. */
export function wrapChars(chars: Ch[], width: number): Ch[][] {
  const lines: Ch[][] = [];
  let line: Ch[] = [];
  let used = 0;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i] as Ch;
    const w = Math.max(0, cells(c.ch));
    if (used + w > width && line.length) {
      let cut = -1;
      for (let j = line.length - 1; j > 0; j--) if ((line[j] as Ch).ch === ' ') { cut = j; break; }
      if (cut > 0) {
        const rest = line.slice(cut + 1);
        lines.push(line.slice(0, cut));
        line = rest;
        used = line.reduce((n, x) => n + cells(x.ch), 0);
      } else { lines.push(line); line = []; used = 0; }
    }
    if (c.ch === ' ' && line.length === 0 && lines.length) continue; // no space at the start of a wrapped line
    line.push(c);
    used += w;
  }
  if (line.length || lines.length === 0) lines.push(line);
  return lines;
}

const plain = (s: string, st: Omit<Seg, 't'>): Ch[] => [...s].map((ch) => ({ ch, st }));

function cutRow(chars: Ch[], width: number): Ch[] {
  const out: Ch[] = [];
  let used = 0;
  for (const c of chars) { const w = cells(c.ch); if (used + w > width) break; out.push(c); used += w; }
  return out;
}

/** Split a table row on pipes that are not escaped. */
const cellsOf = (line: string): string[] => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
const isTableSep = (line: string): boolean => /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/.test(line) && line.includes('-') && (line.includes('|') || /^\s*:?-+:?\s*$/.test(line));

/** Draw markdown for a pane `width` cells wide. Headings, lists, quotes, code blocks, rules and tables. */
export function renderMarkdown(lines: string[], p: Palette, width: number): Rendered {
  const bg = p.panelBg;
  const rows: Row[] = [];
  const lineRow: number[] = [];
  const W = Math.max(8, width);
  const blank = (): void => { if (rows.length && rows[rows.length - 1]!.length) rows.push([]); };
  const emit = (chars: Ch[], first: Ch[] = [], rest: Ch[] = first): void => {
    const room = Math.max(4, W - first.length);
    const wrapped = wrapChars(chars, room);
    wrapped.forEach((l, i) => rows.push(toRow([...(i === 0 ? first : rest), ...l])));
  };
  let i = 0;
  while (i < lines.length) {
    lineRow[i] = rows.length;
    const line = lines[i] as string;
    const fence = /^\s*(```+|~~~+)\s*([\w+-]*)/.exec(line);
    if (fence) {
      blank();
      const mark = (fence[1] as string)[0] as string;
      if (fence[2]) rows.push(toRow(plain(` ${fence[2]} `, { c: p.muted, bg: p.selectBg })));
      i++;
      while (i < lines.length && !new RegExp(`^\\s*${mark}{3,}\\s*$`).test(lines[i] as string)) {
        lineRow[i] = rows.length;
        const code = (lines[i] as string).replace(/\t/g, '    ');
        const chars = cutRow(plain(' ' + code, { c: p.text, bg: p.selectBg }), W);
        while (chars.length < Math.min(W, cells(code) + 2)) chars.push({ ch: ' ', st: { bg: p.selectBg } });
        rows.push(toRow(chars));
        i++;
      }
      lineRow[i] = rows.length;
      i++;
      blank();
      continue;
    }
    if (!line.trim()) { blank(); i++; continue; }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      blank();
      const level = (h[1] as string).length;
      const tone = level === 1 ? p.accent : level === 2 ? p.info : p.text;
      emit(inline(h[2] as string, p, bg, { c: tone, b: true }), plain(level <= 2 ? '' : '', {}));
      if (level <= 2) rows.push(toRow(plain((level === 1 ? '═' : '─').repeat(Math.min(W, Math.max(4, cells(h[2] as string)))), { c: p.border, bg })));
      blank();
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { blank(); rows.push(toRow(plain('─'.repeat(W), { c: p.border, bg }))); blank(); i++; continue; }
    const quote = /^\s*>\s?(.*)$/.exec(line);
    if (quote) {
      const bar = plain('│ ', { c: p.border, bg });
      emit(inline(quote[1] as string, p, bg, { c: p.muted }), bar);
      i++;
      continue;
    }
    const item = /^(\s*)([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?(.*)$/.exec(line);
    if (item) {
      const depth = Math.floor((item[1] as string).replace(/\t/g, '  ').length / 2);
      const numbered = /\d/.test(item[2] as string);
      const task = item[3] ? (/\[ \]/.test(item[3] as string) ? '☐ ' : '☑ ') : '';
      const mark = numbered ? `${item[2]} ` : depth % 2 ? '◦ ' : '• ';
      const pad = '  '.repeat(depth);
      const first = [...plain(pad, { bg }), ...plain(mark, { c: p.accent, bg }), ...plain(task, { c: task === '☑ ' ? p.success : p.muted, bg })];
      const rest = plain(' '.repeat(first.length), { bg });
      emit(inline(item[4] as string, p, bg), first, rest);
      i++;
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1] as string)) {
      blank();
      const head = cellsOf(line);
      const body: string[][] = [];
      let j = i + 2;
      while (j < lines.length && (lines[j] as string).includes('|') && (lines[j] as string).trim()) { body.push(cellsOf(lines[j] as string)); j++; }
      const n = head.length;
      const widths = head.map((c, k) => Math.max(cells(c), ...body.map((r) => cells(r[k] ?? '')), 1));
      const total = widths.reduce((a, b) => a + b, 0) + 3 * (n - 1);
      if (total > W) { // shrink the widest column until the table fits
        while (widths.reduce((a, b) => a + b, 0) + 3 * (n - 1) > W && Math.max(...widths) > 4) widths[widths.indexOf(Math.max(...widths))]!--;
      }
      const draw = (r: string[], st: Omit<Seg, 't'>): void => {
        const chars: Ch[] = [];
        widths.forEach((w, k) => {
          const text = cutRow(inline(r[k] ?? '', p, bg, st), w);
          chars.push(...text, ...plain(' '.repeat(Math.max(0, w - text.reduce((a, c) => a + cells(c.ch), 0))), { bg }));
          if (k < n - 1) chars.push(...plain(' │ ', { c: p.border, bg }));
        });
        rows.push(toRow(chars));
      };
      for (let k = i; k < j; k++) lineRow[k] = rows.length;
      draw(head, { b: true, c: p.accent });
      rows.push(toRow(plain(widths.map((w) => '─'.repeat(w)).join('─┼─'), { c: p.border, bg })));
      body.forEach((r) => draw(r, {}));
      blank();
      i = j;
      continue;
    }
    // a paragraph runs until a blank line or the start of another block
    const para: string[] = [];
    const start = i;
    while (i < lines.length) {
      const l = lines[i] as string;
      if (!l.trim() || /^(#{1,6}\s|\s*(```|~~~)|\s*>|\s*([-*+]|\d+[.)])\s)/.test(l) || (i > start && l.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1] as string))) break;
      lineRow[i] = rows.length;
      para.push(l.trim().replace(/\s{2,}$/, ''));
      i++;
    }
    if (para.length === 0) { para.push(line.trim()); i++; }
    emit(inline(para.join(' '), p, bg));
  }
  while (rows.length && !rows[rows.length - 1]!.length) rows.pop();
  for (let k = 0; k < lines.length; k++) if (lineRow[k] === undefined) lineRow[k] = (lineRow[k - 1] ?? 0);
  return { rows, lineRow };
}
