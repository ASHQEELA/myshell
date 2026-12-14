import { computeLayout } from '../layout.js';
import { cells, humanSize, memText, pad, shortPath, truncate, wrapText, type Row, type Seg } from '../text.js';
import type { Palette } from '../theme.js';
import type { Controller } from '../controller.js';
import type { State } from '../store.js';
import { HELP } from '../help.js';
import { pipHint } from '../hints.js';
import { parseAnsi } from '../ansi.js';

const ICON: Record<string, string> = {
  dir: '▸', up: '↰', py: '●', code: '●', text: '○', data: '◆', image: '◈', archive: '▣', exec: '★', file: '○',
};

let cached: { log: State['log']; width: number; palette: string; lines: Row[] } | null = null;

/** Wrapping hundreds of log entries on every key press is slow, so keep the result until the log changes. */
function cachedLines(s: State, p: Palette, width: number): Row[] {
  if (cached && cached.log === s.log && cached.width === width && cached.palette === p.name) return cached.lines;
  const lines = logLines(s, p, width);
  cached = { log: s.log, width, palette: p.name, lines };
  return lines;
}

function logLines(s: State, p: Palette, width: number): Row[] {
  const bg = p.panelBg;
  const lines: Row[] = [];
  for (const e of s.log) {
    if (e.kind === 'cmd') {
      const bad = e.status !== undefined && e.status !== 0;
      const first = wrapText(e.text, width - 2);
      first.forEach((ln, i) => lines.push([
        { t: i === 0 ? '❯ ' : '  ', c: bad ? p.error : p.accent, bg, b: true },
        { t: ln, c: p.text, bg, b: true },
        ...(i === first.length - 1 && bad ? [{ t: `  exit ${e.status}`, c: p.error, bg } as Seg] : []),
      ]));
    } else if (e.kind === 'note') {
      for (const ln of wrapText(e.text, width)) lines.push([{ t: ln, c: p.muted, bg }]);
    } else {
      const text = e.text.replace(/\n$/, '');
      for (const ln of wrapText(text, width)) lines.push(parseAnsi(ln, p));
    }
  }
  return lines;
}

export function commandRows(s: State, c: Controller, p: Palette, width: number, height: number, focused: boolean, tick: number): Row[] {
  const lines = cachedLines(s, p, width);
  let room = Math.max(1, height - 1);
  const maxScroll = Math.max(0, lines.length - room);
  let scroll = Math.min(s.scroll, maxScroll);
  // find: every line that holds the text, newest first. The chosen one is kept in view
  let matches: number[] = [];
  const q = s.find.open ? s.find.query.toLowerCase() : '';
  if (q) {
    for (let i = lines.length - 1; i >= 0; i--) {
      const text = (lines[i] as Row).map((g) => g.t).join('').toLowerCase();
      if (text.includes(q)) matches.push(i);
    }
    const at = matches[Math.min(s.find.index, Math.max(0, matches.length - 1))];
    if (at !== undefined) scroll = Math.max(0, Math.min(maxScroll, lines.length - 1 - at - Math.floor(room / 2)));
  } else matches = [];
  const chosen = q && matches.length ? matches[Math.min(s.find.index, matches.length - 1)] : -1;
  const popup = s.popup && !s.find.open ? s.popup : null;
  const popRows: Row[] = popup ? popupRows(popup, p, width, Math.min(8, Math.max(0, room - 2))) : [];
  room = Math.max(1, room - popRows.length);
  const end = lines.length - Math.min(scroll, Math.max(0, lines.length - room));
  const view = lines.slice(Math.max(0, end - room), end).map((row, i, arr) => {
    const idx = end - arr.length + i;
    if (!q || !matches.includes(idx)) return row;
    const bgc = idx === chosen ? p.accent : p.selectBg;
    return row.map((g) => ({ ...g, bg: bgc, c: idx === chosen ? p.panelBg : g.c }));
  });
  while (view.length < room) view.unshift([]);
  view.push(...popRows);
  view.push(s.find.open ? findRow(s, p, matches.length, chosen >= 0 ? matches.indexOf(chosen) + 1 : 0) : inputRow(s, c, p, width, focused, tick));
  return view;
}

function popupRows(pop: NonNullable<State['popup']>, p: Palette, width: number, max: number): Row[] {
  const bg = p.panelBg;
  const n = pop.items.length;
  const take = Math.max(1, max);
  const top = Math.max(0, Math.min(pop.index - Math.floor(take / 2), n - take));
  return pop.items.slice(top, top + take).map((it, i) => {
    const sel = top + i === pop.index;
    const rowBg = sel ? p.selectBg : bg;
    return [
      { t: '  ', bg },
      { t: pad(truncate(it, Math.max(1, width - 4)), Math.max(1, width - 4)), c: sel ? p.accent : p.muted, bg: rowBg, b: sel },
      { t: n > take && i === 0 ? ` ${n}`.padStart(2) : '  ', c: p.muted, bg },
    ];
  });
}

function findRow(s: State, p: Palette, total: number, at: number): Row {
  const bg = p.panelBg;
  return [
    { t: 'find ', c: p.muted, bg },
    { t: '❯ ', c: p.accent, bg, b: true },
    { t: s.find.query, c: p.text, bg },
    { t: ' ', c: p.panelBg, bg: p.accent },
    { t: s.find.query ? `  ${at}/${total}  Enter next  Esc close` : '  type to search  Esc close', c: p.muted, bg },
  ];
}

function inputRow(s: State, c: Controller, p: Palette, width: number, focused: boolean, _tick: number): Row {
  const bg = p.panelBg;
  const lead = s.running ? '⠿ ' : '❯ '; // while a command runs, typed text goes to it
  const room = Math.max(1, width - 3);
  let start = 0;
  if (s.cursor > room - 1) start = s.cursor - (room - 1);
  const shown = s.input.slice(start, start + room);
  const at = s.cursor - start;
  const before = shown.slice(0, at);
  const cur = shown[at] ?? ' ';
  const after = shown.slice(at + 1);
  const hint = c.suggestion();
  const row: Row = [{ t: lead, c: s.running ? p.warn : p.accent, bg, b: true }, { t: before, c: p.text, bg }];
  row.push(focused ? { t: cur, c: p.panelBg, bg: p.accent } : { t: cur, c: p.text, bg });
  row.push({ t: after, c: p.text, bg });
  if (hint && cells(shown) < room) row.push({ t: truncate(hint, room - cells(shown)), c: p.muted, bg });
  if (!s.input && !focused) row.push({ t: '', bg });
  return row;
}

export function fileRows(s: State, p: Palette, width: number, height: number, focused: boolean): Row[] {
  const bg = p.panelBg;
  const { entries, index } = s.files;
  const top = Math.max(0, Math.min(index - Math.floor(height / 2), entries.length - height));
  return entries.slice(top, top + height).map((e, i) => {
    const sel = top + i === index;
    const rowBg = sel && focused ? p.selectBg : bg;
    const isDir = e.kind === 'dir' || e.kind === 'up';
    const size = isDir ? '' : humanSize(e.size);
    const room = Math.max(1, width - 3 - cells(size) - 1);
    return [
      { t: `${ICON[e.kind] ?? '○'} `, c: isDir ? p.accent : p.muted, bg: rowBg },
      { t: pad(truncate(e.name, room), room), c: isDir ? p.accent : p.text, bg: rowBg, b: sel },
      { t: ' ' + size, c: p.muted, bg: rowBg },
    ];
  });
}

/** Rows above the process list: the graph, the filter line and the column heads. */
export const procTopRows = (height: number, filter: boolean): number => (height >= 9 ? 2 : 0) + (filter ? 1 : 0) + 1;

export function procRows(s: State, c: Controller, p: Palette, width: number, height: number, focused: boolean): Row[] {
  const bg = p.panelBg;
  const list = c.sortedProcs();
  const { index, hasCpu, sort, jobs, filter, typing } = s.procs;
  const nameW = Math.max(4, width - 6 - 6 - 8 - 3);
  const head: Row = [{ t: pad('PID', 6) + ' ' + pad('NAME', nameW) + ' ' + pad('CPU', 5) + ' MEM', c: p.muted, bg, b: true }];
  const rows: Row[] = [];
  if (height >= 9) {
    const bar = (hist: number[], now: number | null): string => (hist.length && now !== null ? hist.slice(-Math.max(4, width - 12)).map((v) => BARS[Math.max(0, Math.min(7, Math.floor(v / 12.5)))]).join('') : '');
    rows.push([{ t: 'cpu ', c: p.muted, bg }, { t: pad(bar(s.sys.cpu, s.sys.cpu[s.sys.cpu.length - 1] ?? null), Math.max(4, width - 12)), c: p.success, bg }, { t: s.sys.cpu.length ? ` ${Math.round(s.sys.cpu[s.sys.cpu.length - 1] as number)}%`.padStart(5) : '', c: p.text, bg }]);
    rows.push([{ t: 'mem ', c: p.muted, bg }, { t: pad(bar(s.sys.memHist, s.sys.mem), Math.max(4, width - 12)), c: p.info, bg }, { t: s.sys.mem === null ? '' : ` ${Math.round(s.sys.mem)}%`.padStart(5), c: p.text, bg }]);
  }
  if (typing || filter) rows.push([{ t: ` Filter: ${filter}${typing ? '▏' : ''}`, c: typing ? p.accent : p.warn, bg, b: true }, { t: `  ${list.length} found`, c: p.muted, bg }]);
  rows.push(head);
  const jobRows = jobs.slice(0, 2).map((j): Row => [{ t: truncate(j, width), c: p.warn, bg }]);
  const room = Math.max(1, height - rows.length - jobRows.length);
  const top = Math.max(0, Math.min(index - Math.floor(room / 2), list.length - room));
  list.slice(top, top + room).forEach((q, i) => {
    const sel = top + i === index;
    const rowBg = sel && focused ? p.selectBg : bg;
    const cpu = hasCpu ? q.cpu.toFixed(1).padStart(5) : '    -';
    rows.push([
      { t: String(q.pid).padStart(6) + ' ', c: p.muted, bg: rowBg },
      { t: pad(truncate(q.name, nameW), nameW) + ' ', c: p.text, bg: rowBg, b: sel },
      { t: cpu + ' ', c: sort === 'cpu' ? p.accent : p.muted, bg: rowBg },
      { t: memText(q.rss), c: sort === 'mem' ? p.accent : p.muted, bg: rowBg },
    ]);
  });
  while (rows.length < height - jobRows.length) rows.push([]);
  return [...rows, ...jobRows];
}

export function schedRows(s: State, c: Controller, p: Palette, width: number, height: number, focused: boolean): Row[] {
  const bg = p.panelBg;
  const items = c.schedRows();
  const rows: Row[] = [];
  if (items.length === 0) {
    rows.push([{ t: 'No tasks. Press a to add one.', c: p.muted, bg }]);
  }
  items.forEach((t, i) => {
    const sel = i === s.sched.index;
    const rowBg = sel && focused ? p.selectBg : bg;
    const when = pad(t.when, 11);
    rows.push([
      { t: `${t.kind === 'cron' ? '↻' : '⏲'} `, c: p.info, bg: rowBg },
      { t: when, c: p.warn, bg: rowBg },
      { t: truncate(t.text, Math.max(1, width - 2 - cells(when))), c: p.text, bg: rowBg, b: sel },
    ]);
  });
  const log = s.sched.log.slice(-Math.max(0, height - rows.length - 1));
  if (log.length && height - rows.length > 2) {
    rows.push([{ t: '─ recent runs', c: p.muted, bg }]);
    for (const l of log) rows.push([{ t: truncate(l, width), c: p.muted, bg }]);
  }
  return rows;
}

export function helpRows(s: State, p: Palette, width: number, height: number): Row[] {
  const bg = p.panelBg;
  const all: Row[] = HELP.map(([k, d]) => (d === ''
    ? [{ t: k, c: p.accent, bg, b: true } as Seg]
    : [{ t: '  ' + pad(k, 16), c: p.info, bg } as Seg, { t: truncate(d, Math.max(1, width - 18)), c: p.text, bg } as Seg]));
  const top = Math.min(s.helpScroll, Math.max(0, all.length - height));
  return all.slice(top, top + height);
}

const BARS = '▁▂▃▄▅▆▇█';

function sysText(s: State): string {
  const cpu = s.sys.cpu;
  if (cpu.length === 0 && s.sys.mem === null) return '';
  const spark = cpu.map((v) => BARS[Math.min(7, Math.floor(v / 12.5))]).join('');
  const now = cpu.length ? `cpu ${Math.round(cpu[cpu.length - 1] as number)}% ${spark}  ` : '';
  const mem = s.sys.mem === null ? '' : `mem ${Math.round(s.sys.mem)}%  `;
  return now + mem;
}

export interface TabInfo { labels: string[]; active: number; widths?: number[]; hover?: number }

const BRAND = ' myshell ';

/** Where each tab label sits in the header, as [first column, last column], counted from 1. */
/** The text of one tab. A fixed width cuts a long label short and pads a short one. */
export function tabText(i: number, label: string, width: number, dots = false): string {
  const slot = (dots ? '⋯' : ' ') + ' '; // the last two cells hold the menu button
  const base = ` ${i + 1} ${label} `;
  if (width <= 0) return base + slot;
  const cut = truncate(base, Math.max(1, width - 2));
  return cut + ' '.repeat(Math.max(0, width - 2 - cells(cut))) + slot;
}

export function tabSpans(labels: string[], widths: number[] = []): Array<[number, number]> {
  let at = cells(BRAND) + 2;
  return labels.map((l, i) => {
    const w = cells(tabText(i, l, widths[i] ?? 0));
    const span: [number, number] = [at, at + w - 1];
    at += w + 1;
    return span;
  });
}

export function header(s: State, p: Palette, width: number, tabs?: TabInfo): Row {
  const a = p.appBg;
  const left: Row = [{ t: BRAND, c: p.onAccent, bg: p.accent, b: true }, { t: ' ', bg: a }];
  if (tabs && tabs.labels.length > 1) {
    tabs.labels.forEach((l, i) => {
      const on = i === tabs.active;
      left.push({ t: tabText(i, l, tabs.widths?.[i] ?? 0, on || tabs.hover === i), c: on ? p.text : p.muted, bg: on ? p.selectBg : a, b: on }, { t: ' ', bg: a });
    });
  } else {
    left.push({ t: shortPath(s.cwd, s.home), c: p.text, bg: a });
  }
  if (s.branch) left.push({ t: '  ⎇ ' + s.branch, c: p.success, bg: a });
  const right = sysText(s) + `v${s.version} · ${s.theme} `;
  const time = s.clock ? s.clock + '  ' : '';
  const used = left.reduce((n, g) => n + cells(g.t), 0);
  const gap = Math.max(1, width - used - cells(right) - cells(time));
  return [...left, { t: ' '.repeat(gap), bg: a }, ...(time ? [{ t: time, c: p.text, bg: a, b: true }] : []), { t: right, c: p.muted, bg: a }];
}

const TONE = (p: Palette) => ({ muted: p.muted, ok: p.success, warn: p.warn, bad: p.error });

export function footer(s: State, p: Palette, width: number): Row {
  const a = p.appBg;
  if (s.confirm) {
    return [{ t: ` ${s.confirm.question} `, c: p.warn, bg: a, b: true }, { t: ' y yes   n no', c: p.text, bg: a }];
  }
  const hint = pipHint(s);
  if (hint && !s.message.text) {
    return [{ t: ' ◖ ', c: p.accent, bg: a, b: true }, { t: 'Pip ', c: p.accent, bg: a, b: true }, { t: truncate(hint, Math.max(10, width - 8)), c: p.text, bg: a }];
  }
  const keys: Array<[string, string]> = [['^G', 'help'], ['^K', 'search'], ['^F', 'files'], ['^P', 'procs'], ['^B', 'git'], ['^T', 'tasks'], ['Esc', 'back'], ['^Q', 'quit']];
  const msg = s.message.text;
  const row: Row = [];
  if (msg) {
    row.push({ t: ' ' + truncate(msg, Math.max(10, width - 4)), c: TONE(p)[s.message.tone], bg: a });
    return row;
  }
  for (const [k, d] of keys) row.push({ t: ' ' + k, c: p.accent, bg: a, b: true }, { t: ' ' + d + ' ', c: p.muted, bg: a });
  return row;
}

/** The footer while a program is open: its message, or its keys. */
export function appFooter(s: State, p: Palette, width: number, keys: Array<[string, string]>): Row {
  const a = p.appBg;
  if (s.message.text) return [{ t: ' ' + truncate(s.message.text, Math.max(10, width - 4)), c: TONE(p)[s.message.tone], bg: a }];
  const row: Row = [];
  for (const [k, d] of keys) row.push({ t: ' ' + k, c: p.accent, bg: a, b: true }, { t: ' ' + d + ' ', c: p.muted, bg: a });
  return row;
}

export { computeLayout };

export function gitRows(s: State, p: Palette, width: number, height: number, focused: boolean): Row[] {
  const bg = p.panelBg;
  const g = s.git;
  if (!g.repo) return [[{ t: g.error || 'Not a git folder. Open a folder with a repository.', c: p.muted, bg }]];
  const sync = [g.ahead ? `↑${g.ahead}` : '', g.behind ? `↓${g.behind}` : ''].filter(Boolean).join(' ');
  const rows: Row[] = [[
    { t: '⎇ ' + g.branch, c: p.success, bg, b: true },
    { t: sync ? '  ' + sync : '', c: p.warn, bg },
    { t: g.files.length ? `  ${g.files.length} changed` : '  clean', c: p.muted, bg },
  ]];
  const listH = Math.max(2, Math.min(g.files.length || 1, Math.floor((height - 2) * 0.4)));
  const top = Math.max(0, Math.min(g.index - Math.floor(listH / 2), g.files.length - listH));
  if (!g.files.length) rows.push([{ t: 'Nothing to commit.', c: p.muted, bg }]);
  g.files.slice(top, top + listH).forEach((f, i) => {
    const sel = top + i === g.index;
    const rowBg = sel && focused ? p.selectBg : bg;
    const staged = f.x !== ' ' && f.x !== '?';
    rows.push([
      { t: f.x === '?' ? '? ' : (staged ? f.x : ' '), c: p.success, bg: rowBg, b: true },
      { t: f.x === '?' ? ' ' : (f.y !== ' ' ? f.y : ' '), c: p.warn, bg: rowBg, b: true },
      { t: ' ' + truncate(f.path, Math.max(1, width - 4)), c: p.text, bg: rowBg, b: sel },
    ]);
  });
  const diffH = Math.max(0, height - rows.length - 1);
  if (diffH > 1) {
    rows.push([{ t: '─'.repeat(Math.max(1, width)), c: p.border, bg }]);
    const maxScroll = Math.max(0, g.diff.length - diffH);
    const at = Math.min(g.diffScroll, maxScroll);
    for (const line of g.diff.slice(at, at + diffH)) {
      const c = line.startsWith('+') && !line.startsWith('+++') ? p.success
        : line.startsWith('-') && !line.startsWith('---') ? p.error
        : line.startsWith('@@') ? p.info : p.muted;
      rows.push([{ t: truncate(line.replace(/\t/g, '    '), width), c, bg }]);
    }
  }
  return rows;
}

export function paletteRows(s: State, p: Palette, width: number, height: number): Row[] {
  const bg = p.panelBg;
  const pal = s.palette;
  const rows: Row[] = [[
    { t: pal.mode === 'history' ? 'history ' : pal.mode === 'rename' ? 'tab name ' : 'search ', c: p.muted, bg },
    { t: '❯ ', c: p.accent, bg, b: true },
    { t: pal.query, c: p.text, bg },
    { t: ' ', c: p.panelBg, bg: p.accent },
  ]];
  const room = Math.max(1, height - 1);
  const top = Math.max(0, Math.min(pal.index - Math.floor(room / 2), pal.items.length - room));
  if (pal.mode === 'rename') rows.push([{ t: 'Enter to save. An empty name uses the folder name.', c: p.muted, bg }]);
  else if (!pal.items.length) rows.push([{ t: 'No match.', c: p.muted, bg }]);
  pal.items.slice(top, top + room).forEach((it, i) => {
    const sel = top + i === pal.index;
    const rowBg = sel ? p.selectBg : bg;
    const hint = it.hint ?? '';
    const labelW = Math.max(1, width - cells(hint) - 2);
    rows.push([
      { t: pad(truncate(it.label, labelW), labelW), c: it.kind === 'action' ? p.accent : p.text, bg: rowBg, b: sel },
      { t: ' ' + hint + ' ', c: p.muted, bg: rowBg },
    ]);
  });
  return rows;
}

export function envRows(s: State, c: Controller, p: Palette, width: number, height: number, focused: boolean): Row[] {
  const bg = p.panelBg;
  const tabs: Array<[State['env']['section'], string]> = [['aliases', 'Aliases'], ['vars', 'Variables'], ['funcs', 'Functions']];
  const head: Row = tabs.flatMap(([id, label]): Seg[] => [
    { t: ` ${label} `, c: id === s.env.section ? p.panelBg : p.muted, bg: id === s.env.section ? p.accent : bg, b: id === s.env.section },
    { t: ' ', bg },
  ]);
  const list = c.envRows();
  const rows: Row[] = [head];
  if (!list.length) rows.push([{ t: s.env.section === 'aliases' ? 'No aliases. Press a to add one.' : 'Nothing here.', c: p.muted, bg }]);
  const room = Math.max(1, height - 1);
  const top = Math.max(0, Math.min(s.env.index - Math.floor(room / 2), list.length - room));
  const nameW = Math.min(24, Math.max(8, Math.floor(width * 0.3)));
  list.slice(top, top + room).forEach((r, i) => {
    const sel = top + i === s.env.index;
    const rowBg = sel && focused ? p.selectBg : bg;
    const note = r.note ? ` ${r.note}` : '';
    rows.push([
      { t: pad(truncate(r.name, nameW), nameW) + ' ', c: p.accent, bg: rowBg, b: sel },
      { t: truncate(r.value, Math.max(1, width - nameW - 1 - cells(note))), c: p.text, bg: rowBg },
      { t: note, c: p.muted, bg: rowBg },
    ]);
  });
  return rows;
}
