import type { KeyEvent } from '../keys.js';
import type { MailConfig, MailItem, MailMessage } from '../protocol.js';
import type { Palette } from '../theme.js';
import { cells, fitRow, pad, truncate, wrapText, type Row } from '../text.js';
import { errorText, type App, type AppHost } from './base.js';
import { TextBuf } from './textbuf.js';

type Mode = 'inbox' | 'compose' | 'setup';
const SECURITY = ['ssl', 'starttls', 'none'];

interface Field { key: string; label: string; buf: TextBuf; secret?: boolean; choice?: string[]; hint?: string }

export const addressOf = (text: string): string => /<([^>]+)>/.exec(text)?.[1] ?? text.trim();

export function replyBody(m: MailMessage): string {
  const quoted = m.body.split('\n').map((l) => '> ' + l).join('\n');
  return `\n\nOn ${m.date}, ${m.from} wrote:\n${quoted}`;
}

export class MailApp implements App {
  kind = 'mail' as const;
  mode: Mode = 'inbox';
  cfg: MailConfig | null = null;
  items: MailItem[] = [];
  sel = 0;
  msg: MailMessage | null = null;
  msgScroll = 0;
  paneFocus: 'list' | 'read' = 'list';
  busy = '';
  error = '';
  fields: Field[] = [];
  field = 0;
  body = new TextBuf('');
  replyId = '';
  composing = false;
  leaving = false;
  private listTop = 0;
  private listH = 10;
  private readH = 10;
  private token = 0;

  constructor(private host: AppHost) {
    void this.start();
  }

  title(): string {
    return 'Mail' + (this.cfg?.address ? '  ' + this.cfg.address : '');
  }
  hint(): string { return this.busy || (this.mode === 'inbox' ? `${this.items.length} messages` : this.mode); }
  keys(): Array<[string, string]> {
    if (this.mode === 'compose') return [['Tab', 'next field'], ['^S', 'send'], ['Esc', 'cancel']];
    if (this.mode === 'setup') return [['Tab', 'next'], ['←→', 'security'], ['^S', 'save and test'], ['Esc', 'back']];
    return [['↑↓', 'pick'], ['Enter', 'read'], ['c', 'write'], ['r', 'reply'], ['u', 'refresh'], ['s', 'account'], ['Esc', 'leave']];
  }

  private change(): void { this.host.changed(); }

  private async call<T>(label: string, job: () => Promise<T>): Promise<T | undefined> {
    const mine = ++this.token;
    this.busy = label; this.error = ''; this.change();
    try {
      return await job();
    } catch (e) {
      this.error = errorText(e);
      return undefined;
    } finally {
      if (mine === this.token) this.busy = '';
      this.change();
    }
  }

  async start(): Promise<void> {
    const cfg = await this.call('Reading your settings…', () => this.host.engine.call('mail_config', {}));
    if (!cfg) return;
    this.cfg = cfg;
    if (!cfg.configured) this.openSetup();
    else await this.refresh();
  }

  async refresh(): Promise<void> {
    const r = await this.call('Loading the inbox…', () => this.host.engine.call('mail_inbox', { limit: 40 }));
    if (!r) return;
    this.items = r.items;
    this.sel = Math.min(this.sel, Math.max(0, r.items.length - 1));
    this.host.say(r.items.length ? `${r.items.length} messages` : 'The inbox is empty', 'muted');
  }

  async openMessage(): Promise<void> {
    const it = this.items[this.sel];
    if (!it) return;
    const m = await this.call('Opening the message…', () => this.host.engine.call('mail_read', { uid: it.uid }));
    if (!m) return;
    this.msg = m; this.msgScroll = 0; this.paneFocus = 'read';
    it.unread = false;
  }

  // ---- account form

  private openSetup(): void {
    const c = this.cfg;
    const mk = (key: string, label: string, value: unknown, extra: Partial<Field> = {}): Field => ({ key, label, buf: new TextBuf(String(value ?? ''), false), ...extra });
    this.fields = [
      mk('address', 'Email address', c?.address),
      mk('name', 'Your name', c?.name),
      mk('password', 'Password', '', { secret: true, hint: c?.configured ? 'leave empty to keep the saved one' : 'an app password for Gmail, Yahoo and iCloud' }),
      mk('smtp_host', 'Send server (SMTP)', c?.smtp_host),
      mk('smtp_port', 'Send port', c?.smtp_port),
      mk('smtp_security', 'Send security', c?.smtp_security || 'ssl', { choice: SECURITY }),
      mk('imap_host', 'Read server (IMAP)', c?.imap_host),
      mk('imap_port', 'Read port', c?.imap_port),
    ];
    this.fields.forEach((f) => f.buf.end());
    this.field = 0; this.mode = 'setup'; this.error = '';
  }

  private async fillFromAddress(): Promise<void> {
    const address = this.fields[0]?.buf.text().trim() ?? '';
    if (!address.includes('@')) return;
    const r = await this.call('Looking up the servers…', () => this.host.engine.call('mail_config', { address }));
    if (!r?.preset) return;
    for (const f of this.fields) {
      const v = r.preset[f.key as keyof typeof r.preset];
      if (v !== undefined && f.buf.text().trim() === '' ) { f.buf.set(String(v)); f.buf.end(); }
      if (v !== undefined && f.key === 'smtp_security') f.buf.set(String(v));
    }
    if (r.preset_note) this.host.say(r.preset_note, 'muted');
  }

  private async saveSetup(): Promise<void> {
    const values: Record<string, unknown> = {};
    let password = '';
    for (const f of this.fields) {
      if (f.key === 'password') password = f.buf.text();
      else values[f.key] = f.buf.text().trim();
    }
    const r = await this.call('Saving and testing the sign in…', () => this.host.engine.call('mail_setup', { values, password, test: true }));
    if (!r) return;
    this.cfg = r;
    this.mode = 'inbox';
    this.host.say('Signed in. Loading your mail', 'ok');
    await this.refresh();
  }

  // ---- writing

  openCompose(to = '', subject = '', body = '', replyId = ''): void {
    const mk = (key: string, label: string, value: string): Field => ({ key, label, buf: new TextBuf(value, false) });
    this.fields = [mk('to', 'To', to), mk('cc', 'Cc', ''), mk('subject', 'Subject', subject), mk('attach', 'Attach', '')];
    this.fields[3]!.hint = 'file paths, separated by commas';
    this.fields.forEach((f) => f.buf.end());
    this.body = new TextBuf(body);
    this.replyId = replyId;
    this.field = to ? (subject ? 4 : 2) : 0;
    this.mode = 'compose'; this.error = ''; this.leaving = false;
  }

  private reply(): void {
    const m = this.msg;
    if (!m) { this.host.say('Open a message first. Press Enter', 'warn'); return; }
    const subject = /^re:/i.test(m.subject) ? m.subject : 'Re: ' + m.subject;
    this.openCompose(addressOf(m.reply_to || m.from), subject, replyBody(m), m.message_id);
  }

  private async send(): Promise<void> {
    const v = (k: string) => this.fields.find((f) => f.key === k)?.buf.text().trim() ?? '';
    if (!v('to')) { this.error = 'Add an address in To.'; return; }
    const files = v('attach').split(',').map((s) => s.trim()).filter(Boolean);
    const r = await this.call('Sending…', () => this.host.engine.call('mail_send', {
      to: v('to'), cc: v('cc'), subject: v('subject'), body: this.body.text(), attachments: files, reply_to_id: this.replyId,
    }));
    if (!r) return;
    this.mode = 'inbox';
    this.host.say('Sent to ' + r.to.join(', '), 'ok');
  }

  // ---- keys

  key(ev: KeyEvent): boolean {
    if (this.mode === 'setup') return this.setupKey(ev);
    if (this.mode === 'compose') return this.composeKey(ev);
    return this.inboxKey(ev);
  }

  private inboxKey(ev: KeyEvent): boolean {
    const { input } = ev;
    if (ev.escape) {
      if (this.paneFocus === 'read') { this.paneFocus = 'list'; return false; }
      return true;
    }
    if (ev.tab) { this.paneFocus = this.paneFocus === 'list' ? 'read' : 'list'; return false; }
    if (input === 'c' && !ev.ctrl) { this.openCompose(); return false; }
    if (input === 'r' && !ev.ctrl) { this.reply(); return false; }
    if ((input === 'u' || input === 'R') && !ev.ctrl) { void this.refresh(); return false; }
    if (input === 's' && !ev.ctrl) { this.openSetup(); return false; }
    if (this.paneFocus === 'read') {
      if (ev.leftArrow) this.paneFocus = 'list';
      else if (ev.upArrow) this.msgScroll = Math.max(0, this.msgScroll - 1);
      else if (ev.downArrow) this.msgScroll += 1;
      else if (ev.pageUp) this.msgScroll = Math.max(0, this.msgScroll - 8);
      else if (ev.pageDown || input === ' ') this.msgScroll += 8;
      return false;
    }
    if (ev.upArrow) this.sel = Math.max(0, this.sel - 1);
    else if (ev.downArrow) this.sel = Math.min(Math.max(0, this.items.length - 1), this.sel + 1);
    else if (ev.pageUp) this.sel = Math.max(0, this.sel - 8);
    else if (ev.pageDown) this.sel = Math.min(Math.max(0, this.items.length - 1), this.sel + 8);
    else if (ev.return || ev.rightArrow) void this.openMessage();
    return false;
  }

  private moveField(by: number): void {
    const was = this.field;
    const last = this.mode === 'compose' ? this.fields.length : this.fields.length - 1;
    this.field = Math.max(0, Math.min(last, this.field + by));
    if (this.mode === 'setup' && was === 0 && this.field !== 0) void this.fillFromAddress();
  }

  private composeKey(ev: KeyEvent): boolean {
    if (ev.escape) {
      const touched = this.fields.some((f) => f.buf.text().trim()) || !this.body.isEmpty();
      if (touched && !this.leaving) { this.leaving = true; this.host.say('The message is not sent. Press Esc again to drop it', 'warn'); return false; }
      this.mode = 'inbox';
      return false;
    }
    this.leaving = false;
    if (ev.ctrl && ev.input === 's') { void this.send(); return false; }
    const onBody = this.field === this.fields.length;
    if (ev.tab) { this.moveField(ev.shift ? -1 : 1); return false; }
    if (onBody) {
      if (ev.upArrow && this.body.cy === 0) { this.moveField(-1); return false; }
      this.body.edit(ev);
      return false;
    }
    const f = this.fields[this.field] as Field;
    if (ev.downArrow || ev.return) { this.moveField(1); return false; }
    if (ev.upArrow) { this.moveField(-1); return false; }
    f.buf.edit(ev);
    return false;
  }

  private setupKey(ev: KeyEvent): boolean {
    if (ev.escape) {
      if (this.cfg?.configured) this.mode = 'inbox';
      else return true;
      return false;
    }
    if (ev.ctrl && ev.input === 's') { void this.saveSetup(); return false; }
    if (ev.tab) { this.moveField(ev.shift ? -1 : 1); return false; }
    const f = this.fields[this.field] as Field;
    if (ev.downArrow || ev.return) { this.moveField(1); return false; }
    if (ev.upArrow) { this.moveField(-1); return false; }
    if (f.choice) {
      const i = f.choice.indexOf(f.buf.text());
      if (ev.leftArrow || ev.rightArrow || ev.input === ' ') {
        const step = ev.leftArrow ? -1 : 1;
        f.buf.set(f.choice[(i + step + f.choice.length) % f.choice.length] as string);
      }
      return false;
    }
    f.buf.edit(ev);
    return false;
  }

  mouse(ix: number, iy: number, button: number, release: boolean): void {
    if (this.mode !== 'inbox') return;
    if (button === 64 || button === 65) {
      const by = button === 64 ? -3 : 3;
      if (this.paneFocus === 'read') this.msgScroll = Math.max(0, this.msgScroll + by);
      else this.sel = Math.max(0, Math.min(Math.max(0, this.items.length - 1), this.sel + by));
      return;
    }
    if (release || button !== 0) return;
    if (this.stacked) {
      if (iy < this.listH) { this.paneFocus = 'list'; this.pick(iy); } else this.paneFocus = 'read';
    } else if (ix < this.listW) { this.paneFocus = 'list'; this.pick(iy); } else this.paneFocus = 'read';
  }

  private pick(iy: number): void {
    const i = this.listTop + iy - 1;
    if (iy >= 1 && i >= 0 && i < this.items.length) {
      if (i === this.sel) void this.openMessage();
      this.sel = i;
    }
  }

  // ---- drawing

  private stacked = false;
  private listW = 44;

  rows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const body: Row[] = this.mode === 'setup' ? this.setupRows(p, width, height - 1) : this.mode === 'compose' ? this.composeRows(p, width, height - 1) : this.inboxRows(p, width, height - 1);
    const status: Row = this.busy
      ? [{ t: ' ⠿ ' + this.busy, c: p.info, bg }]
      : this.error ? [{ t: ' ' + this.error, c: p.error, bg, b: true }] : [];
    while (body.length < height - 1) body.push([]);
    return [...body.slice(0, height - 1), status];
  }

  private fieldRow(p: Palette, f: Field, active: boolean, width: number, labelW: number): Row {
    const bg = p.panelBg;
    const text = f.secret ? '•'.repeat(f.buf.text().length) : f.buf.text();
    const cx = f.buf.cx;
    const label: Row = [{ t: ' ' + pad(f.label, labelW) + ' ', c: active ? p.accent : p.muted, bg, b: active }];
    const room = Math.max(5, width - labelW - 3);
    const start = Math.max(0, cx - room + 2);
    const shown = text.slice(start, start + room);
    if (!active) {
      const hint = !text && f.hint ? truncate(f.hint, room) : '';
      return [...label, { t: shown || hint, c: shown ? p.text : p.muted, bg }];
    }
    const at = cx - start;
    const choice = f.choice ? [{ t: '  ← → to change', c: p.muted, bg }] : [];
    return [...label, { t: shown.slice(0, at), c: p.text, bg: p.selectBg }, { t: shown[at] ?? ' ', i: true, bg: p.selectBg, c: p.text }, { t: shown.slice(at + 1), c: p.text, bg: p.selectBg }, ...choice];
  }

  private setupRows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const rows: Row[] = [[{ t: ' Add your account. The servers fill in for common providers.', c: p.text, bg }], []];
    const labelW = Math.max(...this.fields.map((f) => cells(f.label)));
    this.fields.forEach((f, i) => rows.push(this.fieldRow(p, f, i === this.field, width, labelW)));
    rows.push([]);
    const note = this.fields[0] && this.cfg?.note;
    rows.push([{ t: ' ' + (note || 'The password goes in the system keyring, or in ~/.myshell/mail.json.'), c: p.muted, bg }]);
    rows.push([{ t: ' Ctrl+S saves and tests the sign in.', c: p.muted, bg }]);
    return rows.slice(0, height);
  }

  private composeRows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const labelW = 7;
    const rows: Row[] = this.fields.map((f, i) => this.fieldRow(p, f, i === this.field, width, labelW));
    rows.push([{ t: '─'.repeat(width), c: p.border, bg }]);
    const room = Math.max(1, height - rows.length);
    const onBody = this.field === this.fields.length;
    if (this.body.cy < this.bodyTop) this.bodyTop = this.body.cy;
    if (this.body.cy >= this.bodyTop + room) this.bodyTop = this.body.cy - room + 1;
    for (let i = 0; i < room; i++) {
      const y = this.bodyTop + i;
      const text = this.body.lines[y];
      if (text === undefined) { rows.push([]); continue; }
      if (onBody && y === this.body.cy) {
        const cx = this.body.cx;
        rows.push([{ t: ' ' + text.slice(0, cx), c: p.text, bg }, { t: text[cx] ?? ' ', i: true, bg, c: p.text }, { t: text.slice(cx + 1), c: p.text, bg }]);
      } else rows.push([{ t: ' ' + text, c: p.text, bg }]);
    }
    return rows;
  }

  private bodyTop = 0;

  private inboxRows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    this.stacked = width < 90;
    this.listW = this.stacked ? width : Math.min(48, Math.floor(width * 0.42));
    this.listH = this.stacked ? Math.max(4, Math.floor(height * 0.4)) : height;
    this.readH = this.stacked ? height - this.listH : height;
    const list = this.listRows(p, this.listW - (this.stacked ? 0 : 1), this.listH);
    const read = this.readRows(p, this.stacked ? width : width - this.listW, this.readH);
    if (this.stacked) return [...list, ...read];
    return Array.from({ length: height }, (_, i) => [...fitRow(list[i] ?? [], this.listW - 1, { t: ' ', bg }), { t: '│', c: p.border, bg }, ...(read[i] ?? [])]);
  }

  private listRows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const on = this.paneFocus === 'list';
    const rows: Row[] = [[{ t: ' Inbox', c: on ? p.accent : p.muted, bg, b: true }]];
    const room = Math.max(1, height - 1);
    if (this.sel < this.listTop) this.listTop = this.sel;
    if (this.sel >= this.listTop + room) this.listTop = this.sel - room + 1;
    if (!this.items.length) rows.push([{ t: this.busy ? '' : ' No messages', c: p.muted, bg }]);
    for (let i = 0; i < room; i++) {
      const it = this.items[this.listTop + i];
      if (!it) break;
      const here = this.listTop + i === this.sel;
      const rowBg = here ? (on ? p.selectBg : p.appBg) : bg;
      const dateW = 12, fromW = Math.min(16, Math.max(8, Math.floor(width / 4)));
      const subjW = Math.max(4, width - dateW - fromW - 5);
      rows.push([
        { t: it.unread ? ' ● ' : '   ', c: p.accent, bg: rowBg },
        { t: pad(truncate(it.from, fromW), fromW) + ' ', c: it.unread ? p.text : p.muted, bg: rowBg, b: it.unread },
        { t: pad(truncate(it.subject, subjW), subjW) + ' ', c: it.unread ? p.text : p.muted, bg: rowBg, b: it.unread },
        { t: truncate(it.date, dateW), c: p.muted, bg: rowBg },
      ]);
    }
    return rows;
  }

  private readRows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const on = this.paneFocus === 'read';
    const m = this.msg;
    if (!m) return [[{ t: ' Message', c: on ? p.accent : p.muted, bg, b: true }], [{ t: this.items.length ? ' Press Enter to read the message' : '', c: p.muted, bg }]];
    const head = (k: string, v: string): Row => [{ t: ' ' + pad(k, 5), c: p.muted, bg }, { t: truncate(v, Math.max(5, width - 8)), c: p.text, bg }];
    const rows: Row[] = [[{ t: ' ' + truncate(m.subject, Math.max(5, width - 3)), c: on ? p.accent : p.text, bg, b: true }], head('From', m.from), head('To', m.to)];
    if (m.cc) rows.push(head('Cc', m.cc));
    rows.push(head('Date', m.date));
    if (m.attachments.length) rows.push([{ t: ' ' + pad('Files', 5), c: p.muted, bg }, { t: truncate(m.attachments.join(', '), Math.max(5, width - 8)), c: p.warn, bg }]);
    rows.push([{ t: '─'.repeat(Math.max(1, width - 2)), c: p.border, bg }]);
    const lines = wrapText(m.body || '(no text)', Math.max(10, width - 3));
    const room = Math.max(1, height - rows.length);
    this.msgScroll = Math.max(0, Math.min(this.msgScroll, Math.max(0, lines.length - room)));
    for (let i = 0; i < room; i++) {
      const l = lines[this.msgScroll + i];
      if (l === undefined) break;
      rows.push([{ t: ' ' + l, c: p.text, bg }]);
    }
    return rows;
  }
}
