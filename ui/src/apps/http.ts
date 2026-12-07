import type { KeyEvent } from '../keys.js';
import type { HttpReply, HttpSaved } from '../protocol.js';
import type { Palette } from '../theme.js';
import { cells, pad, truncate, wrapText, type Row, type Seg } from '../text.js';
import { errorText, type App, type AppHost } from './base.js';
import { highlightLine, toSegs, type Carry, type Lang, type Piece } from './highlight.js';
import { TextBuf } from './textbuf.js';

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
type Focus = 'method' | 'url' | 'headers' | 'body' | 'reply';
const ORDER: Focus[] = ['method', 'url', 'headers', 'body', 'reply'];
type Mode = 'edit' | 'saved' | 'name';

export function formatSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Cut coloured pieces into rows no wider than width. */
export function wrapPieces(pieces: Piece[], width: number): Piece[][] {
  const w = Math.max(1, width);
  const rows: Piece[][] = [[]];
  let used = 0;
  for (const piece of pieces) {
    let chunk = '';
    const flush = () => { if (chunk) { rows[rows.length - 1]!.push({ t: chunk, k: piece.k }); chunk = ''; } };
    for (const ch of piece.t) {
      const cw = cells(ch);
      if (used + cw > w && used > 0) { flush(); rows.push([]); used = 0; }
      chunk += ch; used += cw;
    }
    flush();
  }
  return rows;
}

const langOfType = (reply: HttpReply): Lang => {
  if (reply.json) return 'json';
  const t = reply.type.toLowerCase();
  return t.includes('html') || t.includes('xml') ? 'html' : 'plain';
};

export class HttpApp implements App {
  kind = 'http' as const;
  mode: Mode = 'edit';
  focus: Focus = 'url';
  methodIndex = 0;
  url = new TextBuf('', false);
  headers = new TextBuf('');
  body = new TextBuf('');
  reply: HttpReply | null = null;
  showHeaders = false;
  scroll = 0;
  busy = '';
  error = '';
  saved: HttpSaved[] = [];
  savedSel = 0;
  nameBuf = new TextBuf('', false);
  lastName = '';
  private htop = 0;
  private btop = 0;
  private token = 0;
  private zones: Array<{ y0: number; y1: number; focus: Focus }> = [];
  private replyH = 5;
  private replyTotal = 0;
  private cache: { key: string; lines: Piece[][] } = { key: '', lines: [] };

  constructor(private host: AppHost, url = '') {
    if (url) { this.url.set(url); this.url.cx = this.url.line.length; }
    void this.loadSaved();
  }

  get method(): string { return METHODS[this.methodIndex] as string; }
  title(): string { return 'HTTP'; }
  hint(): string {
    if (this.busy) return this.busy;
    if (this.mode === 'saved') return `${this.saved.length} saved`;
    return this.reply ? `${this.reply.status} ${this.reply.reason}`.trim() : 'no reply yet';
  }
  keys(): Array<[string, string]> {
    if (this.mode === 'saved') return [['↑↓', 'pick'], ['Enter', 'load'], ['Del', 'remove'], ['Esc', 'back']];
    if (this.mode === 'name') return [['Enter', 'save'], ['Esc', 'cancel']];
    return [['Tab', 'next'], ['^R', 'send'], ['^S', 'save'], ['^O', 'saved'], ['^H', 'headers'], ['^Y', 'copy'], ['Esc', 'leave']];
  }

  private change(): void { this.host.changed(); }

  private request() {
    return { method: this.method, url: this.url.text().trim(), headers: this.headers.text(), body: this.body.text() };
  }

  private async loadSaved(): Promise<void> {
    try { this.saved = (await this.host.engine.call('http_saved', {})).items; } catch { this.saved = []; }
    this.change();
  }

  async send(): Promise<void> {
    const mine = ++this.token;
    this.busy = 'Sending…'; this.error = ''; this.change();
    try {
      const r = await this.host.engine.call('http_send', this.request());
      if (mine !== this.token) return;
      this.reply = r; this.scroll = 0; this.showHeaders = false; this.cache = { key: '', lines: [] };
      this.host.say(`${r.method} ${r.status} ${r.reason} in ${r.ms} ms`.replace(/\s+/g, ' '), r.status < 400 ? 'ok' : 'warn');
    } catch (e) {
      if (mine === this.token) this.error = errorText(e);
    } finally {
      if (mine === this.token) this.busy = '';
      this.change();
    }
  }

  private async saveAs(name: string): Promise<void> {
    try {
      this.saved = (await this.host.engine.call('http_save', { name, request: this.request() })).items;
      this.lastName = name;
      this.host.say(`Saved as ${name}`, 'ok');
    } catch (e) { this.error = errorText(e); }
    this.change();
  }

  private load(item: HttpSaved): void {
    const i = METHODS.indexOf(item.method.toUpperCase());
    this.methodIndex = i < 0 ? 0 : i;
    this.url.set(item.url); this.url.cx = this.url.line.length;
    this.headers.set(item.headers); this.body.set(item.body);
    this.htop = 0; this.btop = 0; this.lastName = item.name;
    this.mode = 'edit'; this.focus = 'url'; this.error = '';
  }

  fkey(n: number): void { if (n === 5 && this.mode === 'edit') void this.send(); }

  // ---- keys

  key(ev: KeyEvent): boolean {
    if (this.mode === 'saved') return this.savedKey(ev);
    if (this.mode === 'name') return this.nameKey(ev);
    if (ev.escape) return true;
    if (ev.ctrl && ev.input === 'r') { void this.send(); return false; }
    if (ev.ctrl && ev.input === 's') { this.nameBuf.set(this.lastName); this.nameBuf.cx = this.nameBuf.line.length; this.mode = 'name'; return false; }
    if (ev.ctrl && ev.input === 'o') { void this.loadSaved(); this.mode = 'saved'; this.savedSel = 0; return false; }
    if (ev.ctrl && ev.input === 'h') { this.showHeaders = !this.showHeaders; this.scroll = 0; return false; }
    if (ev.ctrl && ev.input === 'y') {
      if (this.reply && this.host.copy) { this.host.copy(this.reply.body); this.host.say('Copied the reply body', 'ok'); }
      return false;
    }
    if (ev.tab) { this.move(ev.shift ? -1 : 1); return false; }
    switch (this.focus) {
      case 'method':
        if (ev.leftArrow || ev.upArrow) this.cycle(-1);
        else if (ev.rightArrow || ev.downArrow || ev.input === ' ') this.cycle(1);
        else if (ev.return) void this.send();
        else if (ev.input.length === 1 && /[a-z]/i.test(ev.input)) {
          const at = METHODS.findIndex((m) => m.startsWith(ev.input.toUpperCase()));
          if (at >= 0) this.methodIndex = at;
        }
        break;
      case 'url':
        if (ev.return) void this.send();
        else if (ev.downArrow) this.focus = 'headers';
        else if (ev.upArrow) this.focus = 'method';
        else this.url.edit(ev);
        break;
      case 'headers':
        if (ev.upArrow && this.headers.cy === 0) this.focus = 'url';
        else if (ev.downArrow && this.headers.cy === this.headers.lines.length - 1) this.focus = 'body';
        else this.headers.edit(ev);
        break;
      case 'body':
        if (ev.upArrow && this.body.cy === 0) this.focus = 'headers';
        else if (ev.downArrow && this.body.cy === this.body.lines.length - 1) this.focus = 'reply';
        else this.body.edit(ev);
        break;
      case 'reply':
        if (ev.upArrow) { if (this.scroll === 0) this.focus = 'body'; else this.scroll -= 1; }
        else if (ev.downArrow) this.scroll += 1;
        else if (ev.pageUp) this.scroll = Math.max(0, this.scroll - Math.max(1, this.replyH - 1));
        else if (ev.pageDown || ev.input === ' ') this.scroll += Math.max(1, this.replyH - 1);
        else if (ev.home) this.scroll = 0;
        else if (ev.end) this.scroll = 1e9;
        break;
    }
    return false;
  }

  private cycle(by: number): void { this.methodIndex = (this.methodIndex + by + METHODS.length) % METHODS.length; }
  private move(by: number): void {
    this.focus = ORDER[(ORDER.indexOf(this.focus) + by + ORDER.length) % ORDER.length] as Focus;
  }

  private savedKey(ev: KeyEvent): boolean {
    if (ev.escape) { this.mode = 'edit'; return false; }
    if (ev.upArrow) this.savedSel = Math.max(0, this.savedSel - 1);
    else if (ev.downArrow) this.savedSel = Math.min(Math.max(0, this.saved.length - 1), this.savedSel + 1);
    else if (ev.return) { const it = this.saved[this.savedSel]; if (it) this.load(it); }
    else if (ev.delete || ev.backspace || ev.input === 'd') {
      const it = this.saved[this.savedSel];
      if (it) {
        void this.host.engine.call('http_delete', { name: it.name }).then((r) => { this.saved = r.items; this.savedSel = Math.min(this.savedSel, Math.max(0, r.items.length - 1)); this.change(); }, (e) => { this.error = errorText(e); this.change(); });
      }
    }
    return false;
  }

  private nameKey(ev: KeyEvent): boolean {
    if (ev.escape) { this.mode = 'edit'; return false; }
    if (ev.return) {
      const name = this.nameBuf.text().trim();
      if (!name) { this.error = 'Give the request a name.'; return false; }
      this.mode = 'edit'; this.error = '';
      void this.saveAs(name);
      return false;
    }
    this.nameBuf.edit(ev);
    return false;
  }

  mouse(x: number, y: number, button: number, release: boolean): void {
    if (this.mode !== 'edit') return;
    if (button === 64 || button === 65) { this.scroll = Math.max(0, this.scroll + (button === 64 ? -3 : 3)); return; }
    if (release || button !== 0) return;
    const z = this.zones.find((q) => y >= q.y0 && y < q.y1);
    if (!z) return;
    if (z.focus === 'method' || (z.focus === 'url' && x < 12 && y === 0)) {
      if (x < 12) { this.focus = 'method'; this.cycle(1); return; }
    }
    this.focus = z.focus;
  }

  // ---- drawing

  rows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const room = height - 1;
    const body = this.mode === 'saved' ? this.savedRows(p, width, room) : this.editRows(p, width, room);
    while (body.length < room) body.push([]);
    let status: Row = [];
    if (this.mode === 'name') {
      const t = this.nameBuf.text(), cx = this.nameBuf.cx;
      status = [{ t: ' Save as: ', c: p.accent, bg, b: true }, { t: t.slice(0, cx), c: p.text, bg: p.selectBg }, { t: t[cx] ?? ' ', i: true, bg: p.selectBg, c: p.text }, { t: t.slice(cx + 1), c: p.text, bg: p.selectBg }];
    } else if (this.busy) status = [{ t: ' ⠿ ' + this.busy, c: p.info, bg }];
    else if (this.error) status = [{ t: ' ' + this.error, c: p.error, bg, b: true }];
    return [...body.slice(0, room), status];
  }

  private label(p: Palette, text: string, on: boolean, extra = ''): Row {
    const bg = p.panelBg;
    return [{ t: ' ' + text, c: on ? p.accent : p.muted, bg, b: on }, ...(extra ? [{ t: '  ' + extra, c: p.muted, bg }] : [])];
  }

  /** A multi line editor in a window of n rows. Returns the rows and the new top line. */
  private editor(p: Palette, buf: TextBuf, on: boolean, width: number, n: number, top: number): { rows: Row[]; top: number } {
    const bg = p.panelBg;
    if (buf.cy < top) top = buf.cy;
    if (buf.cy >= top + n) top = buf.cy - n + 1;
    const rows: Row[] = [];
    const roomW = Math.max(5, width - 3);
    for (let i = 0; i < n; i++) {
      const y = top + i;
      const text = buf.lines[y];
      if (text === undefined) { rows.push([]); continue; }
      if (on && y === buf.cy) {
        const start = Math.max(0, buf.cx - roomW + 2);
        const shown = text.slice(start, start + roomW);
        const at = buf.cx - start;
        rows.push([{ t: ' ' + shown.slice(0, at), c: p.text, bg }, { t: shown[at] ?? ' ', i: true, bg, c: p.text }, { t: shown.slice(at + 1), c: p.text, bg }]);
      } else rows.push([{ t: ' ' + truncate(text, roomW), c: p.text, bg }]);
    }
    return { rows, top };
  }

  private editRows(p: Palette, width: number, room: number): Row[] {
    const bg = p.panelBg;
    const lines = Math.max(2, Math.min(4, Math.floor(room / 9)));
    const rows: Row[] = [];
    this.zones = [];
    const zone = (focus: Focus, n: number) => { this.zones.push({ y0: rows.length - n, y1: rows.length, focus }); };

    // method and address
    const m = this.focus === 'method';
    const chip: Seg = { t: m ? `< ${pad(this.method, 7)}>` : ` ${pad(this.method, 7)} `, c: p.onAccent, bg: m ? p.accent : p.info, b: true };
    const u = this.focus === 'url';
    const text = this.url.text(), cx = this.url.cx;
    const urlW = Math.max(8, width - 12);
    const start = Math.max(0, cx - urlW + 2);
    const shown = text.slice(start, start + urlW);
    const at = cx - start;
    const urlSegs: Seg[] = u
      ? [{ t: shown.slice(0, at), c: p.text, bg: p.selectBg }, { t: shown[at] ?? ' ', i: true, bg: p.selectBg, c: p.text }, { t: shown.slice(at + 1), c: p.text, bg: p.selectBg }]
      : [{ t: shown || 'https://  type an address and press Enter', c: shown ? p.text : p.muted, bg }];
    rows.push([{ t: ' ', bg }, chip, { t: ' ', bg }, ...urlSegs]);
    zone('url', 1);

    rows.push(this.label(p, 'Headers', this.focus === 'headers', this.headers.isEmpty() ? 'Name: value, one per line' : ''));
    const h = this.editor(p, this.headers, this.focus === 'headers', width, lines, this.htop);
    this.htop = h.top; rows.push(...h.rows);
    zone('headers', 1 + lines);

    rows.push(this.label(p, 'Body', this.focus === 'body', this.body.isEmpty() ? 'JSON or text, sent as is' : ''));
    const b = this.editor(p, this.body, this.focus === 'body', width, lines, this.btop);
    this.btop = b.top; rows.push(...b.rows);
    zone('body', 1 + lines);

    // the reply
    const r = this.reply;
    const on = this.focus === 'reply';
    if (!r) {
      rows.push([{ t: '─'.repeat(width), c: p.border, bg }]);
      rows.push([{ t: ' Press Ctrl+R or F5 to send. Ctrl+O opens saved requests.', c: p.muted, bg }]);
      this.zones.push({ y0: rows.length - 2, y1: room, focus: 'reply' });
      return rows;
    }
    const space = Math.max(1, room - rows.length - 2);
    this.replyH = space;
    const all = this.replyLines(p, r, width - 2);
    this.replyTotal = all.length;
    this.scroll = Math.max(0, Math.min(this.scroll, Math.max(0, all.length - space)));
    const tone = r.status < 300 ? p.success : r.status < 400 ? p.warn : p.error;
    const tabs: Row = [
      { t: ' Body ', c: !this.showHeaders ? p.accent : p.muted, bg, b: !this.showHeaders, u: !this.showHeaders },
      { t: ` Headers (${r.headers.length}) `, c: this.showHeaders ? p.accent : p.muted, bg, b: this.showHeaders, u: this.showHeaders },
    ];
    const info = `${r.ms} ms  ${formatSize(r.size)}${r.truncated ? '+' : ''}  ${r.type.split(';')[0] ?? ''}`;
    const more = this.replyTotal > this.replyH ? `  ${Math.min(this.replyTotal, this.scroll + this.replyH)}/${this.replyTotal}` : '';
    rows.push([
      { t: ' ' + `${r.status} ${r.reason}`.trim(), c: tone, bg, b: true },
      { t: '  ' + truncate(info + more, Math.max(8, width - 40)), c: p.muted, bg },
      { t: '  ', bg }, ...tabs,
    ]);
    const first = rows.length - 1;
    rows.push([{ t: '─'.repeat(width), c: on ? p.accent : p.border, bg }]);
    for (let i = 0; i < space; i++) {
      const line = all[this.scroll + i];
      if (!line) break;
      rows.push([{ t: ' ', bg }, ...line]);
    }
    this.zones.push({ y0: first, y1: room, focus: 'reply' });
    return rows;
  }

  private replyLines(p: Palette, r: HttpReply, width: number): Seg[][] {
    const bg = p.panelBg;
    const w = Math.max(10, width);
    if (this.showHeaders) {
      const out: Seg[][] = [];
      const k = Math.min(28, Math.max(...r.headers.map(([n]) => n.length), 4));
      if (r.redirected) out.push([{ t: 'Final address: ' + r.url, c: p.muted, bg }]);
      for (const [n, v] of r.headers) {
        const first = wrapText(v, Math.max(5, w - k - 2));
        first.forEach((part, i) => out.push([{ t: i === 0 ? pad(truncate(n, k), k) + '  ' : ' '.repeat(k + 2), c: p.info, bg }, { t: part, c: p.text, bg }]));
      }
      return out;
    }
    const lang = langOfType(r);
    const key = `${lang}|${w}|${r.body.length}|${r.ms}`;
    if (this.cache.key !== key) {
      const lines: Piece[][] = [];
      let carry: Carry = '';
      if (r.truncated) lines.push([{ t: 'The reply is cut after 2 MB.', k: 'com' }]);
      for (const line of r.body.split('\n')) {
        const h = highlightLine(lang, line.replace(/\r$/, '').replace(/\t/g, '  '), carry);
        carry = h.carry;
        lines.push(...wrapPieces(h.pieces.length ? h.pieces : [{ t: '', k: 'text' }], w));
      }
      this.cache = { key, lines };
    }
    return this.cache.lines.map((l) => toSegs(p, l, bg));
  }

  private savedRows(p: Palette, width: number, room: number): Row[] {
    const bg = p.panelBg;
    const rows: Row[] = [[{ t: ' Saved requests', c: p.accent, bg, b: true }]];
    if (!this.saved.length) rows.push([{ t: ' Nothing saved yet. Press Ctrl+S in the request view.', c: p.muted, bg }]);
    const space = Math.max(1, room - 1);
    const top = Math.max(0, Math.min(this.savedSel - Math.floor(space / 2), this.saved.length - space));
    for (let i = 0; i < space; i++) {
      const it = this.saved[top + i];
      if (!it) break;
      const here = top + i === this.savedSel;
      const rb = here ? p.selectBg : bg;
      rows.push([
        { t: ' ' + pad(it.method, 8), c: p.info, bg: rb, b: true },
        { t: pad(truncate(it.name, 22), 24), c: p.text, bg: rb, b: here },
        { t: truncate(it.url, Math.max(5, width - 36)), c: p.muted, bg: rb },
      ]);
    }
    return rows;
  }
}
