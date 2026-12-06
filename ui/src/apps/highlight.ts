import type { Palette } from '../theme.js';
import type { Seg } from '../text.js';

export type Lang = 'python' | 'js' | 'json' | 'shell' | 'markdown' | 'c' | 'html' | 'plain';

const BY_EXT: Record<string, Lang> = {
  py: 'python', pyw: 'python', js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'js', tsx: 'js', json: 'json',
  sh: 'shell', msh: 'shell', bash: 'shell', zsh: 'shell', md: 'markdown', c: 'c', h: 'c', cpp: 'c', cc: 'c', java: 'c',
  go: 'c', rs: 'c', cs: 'c', html: 'html', htm: 'html', xml: 'html', css: 'c',
};

export function langOf(path: string): Lang {
  const m = /\.([A-Za-z0-9]+)$/.exec(path);
  return (m && BY_EXT[(m[1] as string).toLowerCase()]) || 'plain';
}

const words = (s: string): Set<string> => new Set(s.split(/\s+/));
const KEYWORDS: Record<Lang, Set<string>> = {
  python: words('and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case True False None self'),
  js: words('async await break case catch class const continue debugger default delete do else enum export extends false finally for from function if implements import in instanceof interface let new null of private protected public readonly return static super switch this throw true try type typeof undefined var void while with yield'),
  json: words('true false null'),
  shell: words('if then else elif fi for in do done while until case esac function select return break continue exit export local readonly unset alias source'),
  markdown: words(''),
  c: words('auto break case char const continue default do double else enum extern float for func goto if impl int interface let long mut package pub register return short signed sizeof static struct switch type typedef union unsigned use void volatile while fn match mod trait where class new public private protected final import true false null nil'),
  html: words(''),
  plain: words(''),
};
const BUILTIN = words('print len range str int float list dict set tuple open type isinstance super console require module exports process Promise Array Object Math JSON String Number Boolean Error echo cd ls cat grep');

export type Mark = 'text' | 'kw' | 'str' | 'com' | 'num' | 'fn' | 'tag';
export interface Piece { t: string; k: Mark }

/** What a line leaves open for the next one: a block comment or a triple quoted string. */
export type Carry = '' | '/*' | '"""' | "'''";

const LINE_COMMENT: Partial<Record<Lang, string>> = { python: '#', shell: '#', js: '//', c: '//' };

/** Split one line into coloured pieces. */
export function highlightLine(lang: Lang, line: string, carry: Carry = ''): { pieces: Piece[]; carry: Carry } {
  const out: Piece[] = [];
  const add = (t: string, k: Mark) => { if (t) out.push({ t, k }); };
  if (lang === 'plain') return { pieces: [{ t: line, k: 'text' }], carry: '' };
  if (lang === 'markdown') {
    if (/^#{1,6}\s/.test(line)) return { pieces: [{ t: line, k: 'kw' }], carry: '' };
    if (/^\s*([-*+]|\d+\.)\s/.test(line)) {
      const m = /^(\s*(?:[-*+]|\d+\.)\s)(.*)$/.exec(line) as RegExpExecArray;
      return { pieces: [{ t: m[1] as string, k: 'kw' }, { t: m[2] as string, k: 'text' }], carry: '' };
    }
    if (/^```/.test(line)) return { pieces: [{ t: line, k: 'com' }], carry: '' };
    const parts = line.split(/(`[^`]*`)/);
    return { pieces: parts.map((t) => ({ t, k: t.startsWith('`') ? ('str' as Mark) : ('text' as Mark) })).filter((x) => x.t), carry: '' };
  }
  if (lang === 'html') {
    const parts = line.split(/(<!--.*?-->|<\/?[A-Za-z][^>]*>?)/);
    return { pieces: parts.map((t) => ({ t, k: t.startsWith('<!--') ? ('com' as Mark) : t.startsWith('<') ? ('tag' as Mark) : ('text' as Mark) })).filter((x) => x.t), carry: '' };
  }
  let i = 0;
  let state = carry;
  const n = line.length;
  const endOf = state === '/*' ? '*/' : state;
  if (state) {
    const at = line.indexOf(endOf);
    if (at < 0) return { pieces: [{ t: line, k: state === '/*' ? 'com' : 'str' }], carry: state };
    add(line.slice(0, at + endOf.length), state === '/*' ? 'com' : 'str');
    i = at + endOf.length;
    state = '';
  }
  const lc = LINE_COMMENT[lang];
  while (i < n) {
    const rest = line.slice(i);
    if (lc && rest.startsWith(lc) && !(lang === 'shell' && i > 0 && /[\w$]/.test(line[i - 1] as string))) { add(rest, 'com'); break; }
    if ((lang === 'js' || lang === 'c') && rest.startsWith('/*')) {
      const at = line.indexOf('*/', i + 2);
      if (at < 0) { add(rest, 'com'); state = '/*'; break; }
      add(line.slice(i, at + 2), 'com'); i = at + 2; continue;
    }
    if (lang === 'python' && (rest.startsWith('"""') || rest.startsWith("'''"))) {
      const q = rest.slice(0, 3) as Carry;
      const at = line.indexOf(q, i + 3);
      if (at < 0) { add(rest, 'str'); state = q; break; }
      add(line.slice(i, at + 3), 'str'); i = at + 3; continue;
    }
    const ch = line[i] as string;
    if (ch === '"' || ch === "'" || (ch === '`' && lang !== 'python')) {
      let j = i + 1;
      while (j < n && line[j] !== ch) j += line[j] === '\\' ? 2 : 1;
      add(line.slice(i, Math.min(n, j + 1)), 'str'); i = j + 1; continue;
    }
    const num = /^(0x[0-9a-fA-F]+|\d+(\.\d+)?([eE][+-]?\d+)?)\b/.exec(rest);
    if (num && !(i > 0 && /[\w]/.test(line[i - 1] as string))) { add(num[0], 'num'); i += num[0].length; continue; }
    const word = /^[A-Za-z_$][\w$]*/.exec(rest);
    if (word) {
      const w = word[0];
      const next = line[i + w.length];
      const k: Mark = KEYWORDS[lang].has(w) ? 'kw' : next === '(' ? 'fn' : BUILTIN.has(w) && lang !== 'json' ? 'fn' : 'text';
      add(w, k); i += w.length; continue;
    }
    add(ch, 'text'); i += 1;
  }
  // merge neighbours with the same mark
  const merged: Piece[] = [];
  for (const piece of out) {
    const last = merged[merged.length - 1];
    if (last && last.k === piece.k) last.t += piece.t; else merged.push({ ...piece });
  }
  return { pieces: merged, carry: state };
}

export function markColor(p: Palette, k: Mark): string {
  switch (k) {
    case 'kw': return p.accent;
    case 'str': return p.success;
    case 'com': return p.muted;
    case 'num': return p.warn;
    case 'fn': return p.info;
    case 'tag': return p.accent;
    default: return p.text;
  }
}

export function toSegs(p: Palette, pieces: Piece[], bg: string): Seg[] {
  return pieces.map((x) => ({ t: x.t, c: markColor(p, x.k), bg, i: false }));
}
