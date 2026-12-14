/** Line diff and the side by side rows the diff viewer draws. */

export type Op = { t: 'eq' | 'del' | 'add'; a: number; b: number };
export interface Cell { n: number; t: string }
/** One screen row. A change row holds the removed line on the left and the added line on the right. */
export interface DRow { kind: 'ctx' | 'chg' | 'sep'; l?: Cell; r?: Cell; note?: string }
export interface DiffFile { name: string; rows: DRow[]; adds: number; dels: number; note?: string }

const BIG = 20000;

/** The edit script from a to b. Shared head and tail lines are cut first. Past BIG lines the middle is one replacement. */
export function lineDiff(a: string[], b: string[]): Op[] {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const ops: Op[] = [];
  for (let i = 0; i < head; i++) ops.push({ t: 'eq', a: i, b: i });
  const A = a.slice(head, a.length - tail);
  const B = b.slice(head, b.length - tail);
  for (const op of myers(A, B)) ops.push({ t: op.t, a: op.a + head, b: op.b + head });
  for (let i = 0; i < tail; i++) ops.push({ t: 'eq', a: a.length - tail + i, b: b.length - tail + i });
  return ops;
}

function myers(A: string[], B: string[]): Op[] {
  const n = A.length, m = B.length;
  if (n === 0 || m === 0 || n + m > BIG) {
    return [...A.map((_, i): Op => ({ t: 'del', a: i, b: 0 })), ...B.map((_, j): Op => ({ t: 'add', a: 0, b: j }))];
  }
  const max = n + m;
  const off = max;
  let v = new Int32Array(2 * max + 2);
  const trace: Int32Array[] = [];
  let found = false;
  for (let d = 0; d <= max && !found; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && (v[off + k - 1] as number) < (v[off + k + 1] as number)) ? (v[off + k + 1] as number) : (v[off + k - 1] as number) + 1;
      let y = x - k;
      while (x < n && y < m && A[x] === B[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) { found = true; break; }
    }
  }
  // walk back
  const out: Op[] = [];
  let x = n, y = m;
  for (let d = trace.length - 1; d >= 0 && (x > 0 || y > 0); d--) {
    const vv = trace[d] as Int32Array;
    const k = x - y;
    const prevK = k === -d || (k !== d && (vv[off + k - 1] as number) < (vv[off + k + 1] as number)) ? k + 1 : k - 1;
    const prevX = vv[off + prevK] as number;
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) { x--; y--; out.push({ t: 'eq', a: x, b: y }); }
    if (d > 0) {
      if (x === prevX) { y--; out.push({ t: 'add', a: 0, b: y }); } else { x--; out.push({ t: 'del', a: x, b: 0 }); }
    }
  }
  v = new Int32Array(0);
  return out.reverse();
}

const tidy = (s: string): string => s.replace(/\r$/, '').replace(/\t/g, '    ').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '·');

/** Pair removed and added lines of one change block into rows. */
function pair(dels: Cell[], adds: Cell[], rows: DRow[]): void {
  const n = Math.max(dels.length, adds.length);
  for (let i = 0; i < n; i++) rows.push({ kind: 'chg', ...(dels[i] ? { l: dels[i] } : {}), ...(adds[i] ? { r: adds[i] } : {}) });
}

/** Side by side rows for two texts. Long unchanged runs fold into one note unless `full` is set. */
export function sideBySide(aText: string[], bText: string[], full = false, context = 3): { rows: DRow[]; adds: number; dels: number } {
  const a = aText.map(tidy), b = bText.map(tidy);
  const ops = lineDiff(aText, bText);
  const rows: DRow[] = [];
  let adds = 0, dels = 0;
  let i = 0;
  while (i < ops.length) {
    const op = ops[i] as Op;
    if (op.t === 'eq') {
      rows.push({ kind: 'ctx', l: { n: op.a + 1, t: a[op.a] as string }, r: { n: op.b + 1, t: b[op.b] as string } });
      i++;
      continue;
    }
    const d: Cell[] = [], ad: Cell[] = [];
    while (i < ops.length && (ops[i] as Op).t !== 'eq') {
      const o = ops[i] as Op;
      if (o.t === 'del') { d.push({ n: o.a + 1, t: a[o.a] as string }); dels++; } else { ad.push({ n: o.b + 1, t: b[o.b] as string }); adds++; }
      i++;
    }
    pair(d, ad, rows);
  }
  return { rows: full ? rows : fold(rows, context), adds, dels };
}

/** Replace long runs of context rows with a note, keeping `context` rows beside each change. */
export function fold(rows: DRow[], context: number): DRow[] {
  const out: DRow[] = [];
  let i = 0;
  while (i < rows.length) {
    if ((rows[i] as DRow).kind !== 'ctx') { out.push(rows[i] as DRow); i++; continue; }
    let j = i;
    while (j < rows.length && (rows[j] as DRow).kind === 'ctx') j++;
    const run = rows.slice(i, j);
    const first = i === 0, last = j === rows.length;
    const keepHead = first ? 0 : context, keepTail = last ? 0 : context;
    if (run.length <= keepHead + keepTail + 1) out.push(...run);
    else {
      out.push(...run.slice(0, keepHead));
      out.push({ kind: 'sep', note: `${run.length - keepHead - keepTail} unchanged lines` });
      out.push(...run.slice(run.length - keepTail));
    }
    i = j;
  }
  return out;
}

/** Split unified diff text (as git prints it) into one entry per file, with side by side rows. */
export function parseUnified(text: string): DiffFile[] {
  const files: DiffFile[] = [];
  let cur: DiffFile | null = null;
  let dels: Cell[] = [], adds: Cell[] = [];
  let ln = 0, rn = 0;
  const flush = (): void => { if (cur) pair(dels, adds, cur.rows); dels = []; adds = []; };
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '');
    if (line.startsWith('diff --git ') || line.startsWith('diff --cc ')) {
      flush();
      const m = /^diff --(?:git|cc) (?:a\/)?(.*?)(?: b\/(.*))?$/.exec(line);
      cur = { name: (m?.[2] ?? m?.[1] ?? line.slice(11)).replace(/^"|"$/g, ''), rows: [], adds: 0, dels: 0 };
      files.push(cur);
      continue;
    }
    if (!cur) continue;
    if (line.startsWith('Binary files') || line.startsWith('GIT binary patch')) { cur.note = 'Binary file'; continue; }
    if (line.startsWith('rename from ') || line.startsWith('rename to ')) { cur.note = cur.note ? `${cur.note} ${line}` : line; continue; }
    const h = /^@@+ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@+ ?(.*)$/.exec(line);
    if (h) {
      flush();
      ln = Number(h[1]); rn = Number(h[2]);
      cur.rows.push({ kind: 'sep', note: `line ${ln}${h[3] ? '  ' + tidy(h[3]) : ''}` });
      continue;
    }
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('index ') || line.startsWith('new file') || line.startsWith('deleted file') || line.startsWith('old mode') || line.startsWith('new mode') || line.startsWith('similarity')) {
      if (line.startsWith('new file')) cur.note = 'New file';
      else if (line.startsWith('deleted file')) cur.note = 'Deleted file';
      continue;
    }
    if (ln === 0 && rn === 0) continue;
    const c = line[0];
    if (c === '-') { dels.push({ n: ln++, t: tidy(line.slice(1)) }); cur.dels++; }
    else if (c === '+') { adds.push({ n: rn++, t: tidy(line.slice(1)) }); cur.adds++; }
    else if (c === ' ') { flush(); cur.rows.push({ kind: 'ctx', l: { n: ln++, t: tidy(line.slice(1)) }, r: { n: rn++, t: tidy(line.slice(1)) } }); }
  }
  flush();
  return files;
}
