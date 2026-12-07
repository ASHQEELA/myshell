import type { KeyEvent } from '../keys.js';
import type { NoteItem } from '../protocol.js';
import type { Palette } from '../theme.js';
import { fitRow, pad, truncate, wrapText, type Row } from '../text.js';
import { errorText, type App, type AppHost } from './base.js';
import { TextBuf } from './textbuf.js';

export type Filter = 'all' | 'open' | 'done' | 'notes';
const FILTERS: Filter[] = ['all', 'open', 'done', 'notes'];
type Mode = 'list' | 'edit' | 'prompt';
type PromptKind = 'task' | 'search';

export function visibleItems(items: NoteItem[], filter: Filter, query: string): NoteItem[] {
  const q = query.trim().toLowerCase();
  const keep = items.filter((i) => {
    if (filter === 'open' && !(i.kind === 'task' && !i.done)) return false;
    if (filter === 'done' && !(i.kind === 'task' && i.done)) return false;
    if (filter === 'notes' && i.kind !== 'note') return false;
    return !q || i.title.toLowerCase().includes(q) || i.body.toLowerCase().includes(q);
  });
  // open items first, finished tasks last, each group in the order they were made
  return [...keep.filter((i) => !i.done), ...keep.filter((i) => i.done)];
}

export class NotesApp implements App {
  kind = 'notes' as const;
  mode: Mode = 'list';
  items: NoteItem[] = [];
  filter: Filter = 'all';
  query = '';
  sel = 0;
  busy = '';
  error = '';
  prompt = new TextBuf('', false);
  promptKind: PromptKind = 'task';
  // the editor
  editing: NoteItem | null = null;
  editNote = false;
  titleBuf = new TextBuf('', false);
  bodyBuf = new TextBuf('');
  onBody = false;
  leaving = false;
  confirmDelete = 0;
  private top = 0;
  private listH = 10;
  private stacked = false;
  private listW = 40;
  private bodyTop = 0;

  constructor(private host: AppHost) {
    void this.reload();
  }

  title(): string { return 'Notes'; }
  hint(): string {
    if (this.busy) return this.busy;
    const open = this.items.filter((i) => i.kind === 'task' && !i.done).length;
    return `${open} open · ${this.items.length} items`;
  }
  keys(): Array<[string, string]> {
    if (this.mode === 'edit') return [['Tab', 'title/text'], ['^S', 'save'], ['Esc', 'cancel']];
    if (this.mode === 'prompt') return [['Enter', 'ok'], ['Esc', 'cancel']];
    return [['a', 'task'], ['n', 'note'], ['Space', 'tick'], ['e', 'edit'], ['d', 'delete'], ['/', 'search'], ['Tab', 'filter'], ['Esc', 'leave']];
  }

  private change(): void { this.host.changed(); }
  get visible(): NoteItem[] { return visibleItems(this.items, this.filter, this.query); }
  get current(): NoteItem | undefined { return this.visible[this.sel]; }

  private async run<T>(label: string, job: () => Promise<T>): Promise<T | undefined> {
    this.busy = label; this.error = ''; this.change();
    try { return await job(); } catch (e) { this.error = errorText(e); return undefined; } finally { this.busy = ''; this.change(); }
  }

  async reload(): Promise<void> {
    const r = await this.run('Loading…', () => this.host.engine.call('notes_list', {}));
    if (r) this.items = r.items;
  }

  private clamp(): void { this.sel = Math.max(0, Math.min(this.sel, this.visible.length - 1)); }

  private select(id: number): void {
    const at = this.visible.findIndex((i) => i.id === id);
    if (at >= 0) this.sel = at;
  }

  private replace(item: NoteItem): void {
    const at = this.items.findIndex((i) => i.id === item.id);
    if (at >= 0) this.items[at] = item; else this.items.push(item);
  }

  async addTask(text: string): Promise<void> {
    const r = await this.run('Saving…', () => this.host.engine.call('notes_add', { kind: 'task', title: text }));
    if (!r) return;
    this.replace(r.item);
    if (this.filter === 'done' || this.filter === 'notes') this.filter = 'all';
    this.query = '';
    this.select(r.item.id);
    this.host.say('Task added', 'ok');
  }

  async toggle(): Promise<void> {
    const it = this.current;
    if (!it) return;
    if (it.kind !== 'task') { this.host.say('Only tasks can be ticked. Notes stay as they are', 'muted'); return; }
    const r = await this.run('Saving…', () => this.host.engine.call('notes_update', { id: it.id, fields: { done: !it.done } }));
    if (!r) return;
    this.replace(r.item);
    this.clamp();
  }

  async remove(): Promise<void> {
    const it = this.current;
    if (!it) return;
    const r = await this.run('Deleting…', () => this.host.engine.call('notes_delete', { id: it.id }));
    if (!r) return;
    this.items = r.items;
    this.clamp();
    this.host.say('Deleted', 'muted');
  }

  async clearDone(): Promise<void> {
    const done = this.items.filter((i) => i.kind === 'task' && i.done);
    if (!done.length) { this.host.say('No ticked tasks to clear', 'muted'); return; }
    for (const it of done) await this.run('Clearing…', () => this.host.engine.call('notes_delete', { id: it.id }));
    await this.reload();
    this.clamp();
    this.host.say(`Cleared ${done.length} ticked task${done.length === 1 ? '' : 's'}`, 'muted');
  }

  private openEditor(item: NoteItem | null, note: boolean): void {
    this.editing = item; this.editNote = item ? item.kind === 'note' : note;
    this.titleBuf.set(item?.title ?? ''); this.titleBuf.cx = this.titleBuf.line.length;
    this.bodyBuf.set(item?.body ?? '');
    this.onBody = false;
    this.mode = 'edit'; this.leaving = false; this.error = '';
  }

  private editorChanged(): boolean {
    return this.titleBuf.text() !== (this.editing?.title ?? '') || this.bodyBuf.text() !== (this.editing?.body ?? '');
  }

  async saveEditor(): Promise<void> {
    const title = this.titleBuf.text().trim();
    if (!title) { this.error = 'Write a title first.'; this.change(); return; }
    const kind = this.editNote ? 'note' : 'task';
    const r = this.editing
      ? await this.run('Saving…', () => this.host.engine.call('notes_update', { id: this.editing!.id, fields: { title, body: this.bodyBuf.text() } }))
      : await this.run('Saving…', () => this.host.engine.call('notes_add', { kind, title, body: this.bodyBuf.text() }));
    if (!r) return;
    this.replace(r.item);
    this.mode = 'list';
    if (this.filter === 'done' || (this.filter === 'notes' && kind === 'task') || (this.filter === 'open' && kind === 'note')) this.filter = 'all';
    this.query = '';
    this.select(r.item.id);
    this.host.say('Saved', 'ok');
  }

  // ---- keys

  key(ev: KeyEvent): boolean {
    if (this.mode === 'edit') return this.editKey(ev);
    if (this.mode === 'prompt') return this.promptKey(ev);
    const { input } = ev;
    if (ev.escape) {
      if (this.query) { this.query = ''; this.sel = 0; return false; }
      return true;
    }
    if (input !== 'd') this.confirmDelete = 0;
    if (ev.tab || ev.rightArrow) { this.cycle(ev.shift ? -1 : 1); return false; }
    if (ev.leftArrow) { this.cycle(-1); return false; }
    if (ev.upArrow) this.sel = Math.max(0, this.sel - 1);
    else if (ev.downArrow) this.sel = Math.min(Math.max(0, this.visible.length - 1), this.sel + 1);
    else if (ev.pageUp) this.sel = Math.max(0, this.sel - 8);
    else if (ev.pageDown) this.sel = Math.min(Math.max(0, this.visible.length - 1), this.sel + 8);
    else if (ev.home) this.sel = 0;
    else if (ev.end) this.sel = Math.max(0, this.visible.length - 1);
    else if (ev.ctrl) return false;
    else if (input === ' ' || input === 'x') void this.toggle();
    else if (input === 'a') this.openPrompt('task', '');
    else if (input === 'n') this.openEditor(null, true);
    else if (input === 't') this.openEditor(null, false);
    else if (input === 'e' || ev.return) { const it = this.current; if (it) this.openEditor(it, it.kind === 'note'); }
    else if (input === '/') this.openPrompt('search', this.query);
    else if (input === 'c') void this.clearDone();
    else if (input === 'd' || ev.delete) {
      if (!this.current) return false;
      if (this.confirmDelete) { this.confirmDelete = 0; void this.remove(); }
      else { this.confirmDelete = 1; this.host.say('Press d again to delete this item', 'warn'); }
    }
    return false;
  }

  private cycle(by: number): void {
    this.filter = FILTERS[(FILTERS.indexOf(this.filter) + by + FILTERS.length) % FILTERS.length] as Filter;
    this.sel = 0; this.top = 0;
  }

  private openPrompt(kind: PromptKind, text: string): void {
    this.promptKind = kind; this.prompt.set(text); this.prompt.cx = this.prompt.line.length; this.mode = 'prompt'; this.error = '';
  }

  private promptKey(ev: KeyEvent): boolean {
    if (ev.escape) { if (this.promptKind === 'search') this.query = ''; this.mode = 'list'; return false; }
    if (ev.return) {
      const text = this.prompt.text().trim();
      this.mode = 'list';
      if (this.promptKind === 'search') { this.query = text; this.sel = 0; }
      else if (text) void this.addTask(text);
      return false;
    }
    this.prompt.edit(ev);
    if (this.promptKind === 'search') { this.query = this.prompt.text(); this.sel = 0; }
    return false;
  }

  private editKey(ev: KeyEvent): boolean {
    if (ev.escape) {
      if (this.editorChanged() && !this.leaving) { this.leaving = true; this.host.say('Not saved. Press Esc again to drop the changes', 'warn'); return false; }
      this.mode = 'list';
      return false;
    }
    this.leaving = false;
    if (ev.ctrl && ev.input === 's') { void this.saveEditor(); return false; }
    if (ev.tab) { this.onBody = !this.onBody; return false; }
    if (!this.onBody) {
      if (ev.return || ev.downArrow) this.onBody = true;
      else this.titleBuf.edit(ev);
      return false;
    }
    if (ev.upArrow && this.bodyBuf.cy === 0) { this.onBody = false; return false; }
    this.bodyBuf.edit(ev);
    return false;
  }

  mouse(x: number, y: number, button: number, release: boolean): void {
    if (this.mode !== 'list') return;
    if (button === 64 || button === 65) {
      this.sel = Math.max(0, Math.min(Math.max(0, this.visible.length - 1), this.sel + (button === 64 ? -3 : 3)));
      return;
    }
    if (release || button !== 0) return;
    if (y === 0) {
      let at = 1;
      for (const f of FILTERS) {
        const w = this.tabLabel(f).length + 2;
        if (x >= at && x < at + w) { this.filter = f; this.sel = 0; this.top = 0; return; }
        at += w + 1;
      }
      return;
    }
    if (this.stacked ? y <= this.listH : x < this.listW) {
      const i = this.top + y - 1;
      if (i >= 0 && i < this.visible.length) {
        if (i === this.sel && x < 6) void this.toggle();
        this.sel = i;
      }
    }
  }

  // ---- drawing

  private tabLabel(f: Filter): string {
    const n = visibleItems(this.items, f, '').length;
    return `${f === 'all' ? 'All' : f === 'open' ? 'Open' : f === 'done' ? 'Done' : 'Notes'} ${n}`;
  }

  rows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const room = height - 1;
    const body = this.mode === 'edit' ? this.editRows(p, width, room) : this.listView(p, width, room);
    while (body.length < room) body.push([]);
    let status: Row = [];
    if (this.mode === 'prompt') {
      const t = this.prompt.text(), cx = this.prompt.cx;
      status = [{ t: this.promptKind === 'search' ? ' Search: ' : ' New task: ', c: p.accent, bg, b: true }, { t: t.slice(0, cx), c: p.text, bg: p.selectBg }, { t: t[cx] ?? ' ', i: true, bg: p.selectBg, c: p.text }, { t: t.slice(cx + 1), c: p.text, bg: p.selectBg }];
    } else if (this.busy) status = [{ t: ' ⠿ ' + this.busy, c: p.info, bg }];
    else if (this.error) status = [{ t: ' ' + this.error, c: p.error, bg, b: true }];
    else if (this.query) status = [{ t: ` Showing matches for "${this.query}". Esc clears the search.`, c: p.muted, bg }];
    return [...body.slice(0, room), status];
  }

  private listView(p: Palette, width: number, room: number): Row[] {
    const bg = p.panelBg;
    const tabs: Row = [{ t: ' ', bg }];
    for (const f of FILTERS) {
      const on = f === this.filter;
      tabs.push({ t: ` ${this.tabLabel(f)} `, c: on ? p.onAccent : p.muted, bg: on ? p.accent : bg, b: on });
      tabs.push({ t: ' ', bg });
    }
    this.stacked = width < 80;
    this.listW = this.stacked ? width : Math.min(50, Math.floor(width * 0.5));
    this.listH = this.stacked ? Math.max(4, Math.floor((room - 1) * 0.6)) : room - 1;
    const list = this.listRows(p, this.listW - (this.stacked ? 0 : 1), this.listH);
    const previewH = this.stacked ? room - 1 - this.listH : room - 1;
    const prev = this.previewRows(p, this.stacked ? width : width - this.listW, previewH);
    if (this.stacked) return [tabs, ...list, ...prev];
    const rows = Array.from({ length: room - 1 }, (_, i) => [...fitRow(list[i] ?? [], this.listW - 1, { t: ' ', bg }), { t: '│', c: p.border, bg }, ...(prev[i] ?? [])]);
    return [tabs, ...rows];
  }

  private listRows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const vis = this.visible;
    this.clamp();
    if (this.sel < this.top) this.top = this.sel;
    if (this.sel >= this.top + height) this.top = this.sel - height + 1;
    const rows: Row[] = [];
    if (!vis.length) {
      rows.push([{ t: this.query ? ' Nothing matches.' : this.items.length ? ' Nothing in this view.' : ' No items yet. Press a to add a task or n for a note.', c: p.muted, bg }]);
    }
    for (let i = 0; i < height; i++) {
      const it = vis[this.top + i];
      if (!it) break;
      const here = this.top + i === this.sel;
      const rb = here ? p.selectBg : bg;
      const mark = it.kind === 'note' ? ' ✎ ' : it.done ? ' ✓ ' : ' ○ ';
      rows.push([
        { t: mark, c: it.kind === 'note' ? p.info : it.done ? p.success : p.accent, bg: rb },
        { t: pad(truncate(it.title, Math.max(5, width - 4)), Math.max(5, width - 4)), c: it.done ? p.muted : p.text, bg: rb, b: here && !it.done, u: false },
      ]);
    }
    return rows;
  }

  private previewRows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const it = this.current;
    if (!it) return [];
    const rows: Row[] = [];
    const w = Math.max(10, width - 3);
    for (const line of wrapText(it.title, w)) rows.push([{ t: ' ' + line, c: p.accent, bg, b: true }]);
    rows.push([{ t: ` ${it.kind === 'note' ? 'Note' : it.done ? 'Task, done' : 'Task, open'}  ·  made ${it.created}${it.updated && it.updated !== it.created ? '  ·  changed ' + it.updated : ''}`, c: p.muted, bg }]);
    rows.push([{ t: '─'.repeat(Math.max(1, width - 2)), c: p.border, bg }]);
    if (it.body) for (const line of wrapText(it.body, w)) rows.push([{ t: ' ' + line, c: p.text, bg }]);
    else rows.push([{ t: ' No details. Press e to add some.', c: p.muted, bg }]);
    return rows.slice(0, Math.max(1, height));
  }

  private editRows(p: Palette, width: number, room: number): Row[] {
    const bg = p.panelBg;
    const rows: Row[] = [[{ t: ' ' + (this.editing ? 'Edit ' : 'New ') + (this.editNote ? 'note' : 'task'), c: p.accent, bg, b: true }]];
    const t = this.titleBuf.text(), cx = this.titleBuf.cx;
    const label: Row = [{ t: ' Title  ', c: !this.onBody ? p.accent : p.muted, bg, b: !this.onBody }];
    const roomW = Math.max(8, width - 10);
    const start = Math.max(0, cx - roomW + 2);
    const shown = t.slice(start, start + roomW), at = cx - start;
    rows.push(!this.onBody
      ? [...label, { t: shown.slice(0, at), c: p.text, bg: p.selectBg }, { t: shown[at] ?? ' ', i: true, bg: p.selectBg, c: p.text }, { t: shown.slice(at + 1), c: p.text, bg: p.selectBg }]
      : [...label, { t: shown, c: p.text, bg }]);
    rows.push([{ t: ' Text', c: this.onBody ? p.accent : p.muted, bg, b: this.onBody }, { t: this.bodyBuf.isEmpty() ? '  details, optional' : '', c: p.muted, bg }]);
    const n = Math.max(1, room - rows.length);
    if (this.bodyBuf.cy < this.bodyTop) this.bodyTop = this.bodyBuf.cy;
    if (this.bodyBuf.cy >= this.bodyTop + n) this.bodyTop = this.bodyBuf.cy - n + 1;
    for (let i = 0; i < n; i++) {
      const y = this.bodyTop + i;
      const text = this.bodyBuf.lines[y];
      if (text === undefined) { rows.push([]); continue; }
      if (this.onBody && y === this.bodyBuf.cy) {
        const c = this.bodyBuf.cx;
        rows.push([{ t: ' ' + text.slice(0, c), c: p.text, bg }, { t: text[c] ?? ' ', i: true, bg, c: p.text }, { t: text.slice(c + 1), c: p.text, bg }]);
      } else rows.push([{ t: ' ' + text, c: p.text, bg }]);
    }
    return rows;
  }
}
