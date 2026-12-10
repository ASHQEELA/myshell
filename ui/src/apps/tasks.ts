import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import { fitRow, truncate, type Row } from '../text.js';
import { errorText, type App, type AppHost } from './base.js';

export interface Task { name: string; source: string; command: string; info: string }

const strip = (s: string): string => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r/g, '');

export class TasksApp implements App {
  kind = 'tasks' as const;
  tasks: Task[] = [];
  filter = '';
  typing = false;
  sel = 0;
  loaded = false;
  error = '';
  out: string[] = [];
  running: Task | null = null;
  status = '';
  scroll = 0;
  private lastClick = -1;

  constructor(private host: AppHost) { void this.load(); }

  title(): string { return 'Tasks'; }
  hint(): string { return this.running ? `running ${this.running.name}` : `${this.tasks.length} tasks`; }
  keys(): Array<[string, string]> {
    if (this.typing) return [['Enter', 'keep filter'], ['Esc', 'clear']];
    if (this.running) return [['Esc', 'stop']];
    return [['↑↓', 'move'], ['Enter', 'run'], ['/', 'filter'], ['r', 'reload'], ['y', 'copy command'], ['Esc', 'leave']];
  }

  async load(): Promise<void> {
    try { this.tasks = (await this.host.engine.call('tasks_list', {})).tasks; this.error = ''; } catch (e) { this.error = errorText(e); }
    this.loaded = true; this.sel = 0; this.host.changed();
  }

  get shown(): Task[] {
    const f = this.filter.toLowerCase();
    return f ? this.tasks.filter((t) => `${t.name} ${t.source} ${t.info}`.toLowerCase().includes(f)) : this.tasks;
  }

  async runTask(t: Task): Promise<void> {
    if (this.running) return;
    this.running = t; this.out = [`$ ${t.command}`]; this.status = ''; this.scroll = 0; this.host.changed();
    let tail = '';
    try {
      const r = await this.host.engine.run(t.command, (text) => {
        const parts = (tail + strip(text)).split('\n');
        tail = parts.pop() ?? '';
        this.out.push(...parts);
        if (this.out.length > 2000) this.out.splice(0, this.out.length - 2000);
        this.host.changed();
      }, 100);
      if (tail) this.out.push(tail);
      this.status = r.status === 0 ? 'Done.' : `Stopped with status ${r.status}.`;
    } catch (e) { this.status = errorText(e); }
    this.running = null; this.host.changed();
  }

  key(ev: KeyEvent): boolean {
    const { input } = ev;
    if (this.running) {
      if (ev.escape) void this.host.engine.call('cancel', {}).catch(() => undefined);
      else if (ev.upArrow) this.scroll += 1; else if (ev.downArrow) this.scroll = Math.max(0, this.scroll - 1);
      return false;
    }
    if (this.typing) {
      if (ev.escape) { this.typing = false; this.filter = ''; this.sel = 0; }
      else if (ev.return) this.typing = false;
      else if (ev.backspace || ev.delete) { this.filter = this.filter.slice(0, -1); this.sel = 0; }
      else if (input && !ev.ctrl && !ev.meta) { this.filter += input; this.sel = 0; }
      return false;
    }
    if (ev.escape) { if (this.out.length) { this.out = []; this.status = ''; return false; } return true; }
    const list = this.shown;
    if (ev.upArrow) this.sel = Math.max(0, this.sel - 1);
    else if (ev.downArrow) this.sel = Math.min(list.length - 1, this.sel + 1);
    else if (ev.pageUp) this.scroll += 5;
    else if (ev.pageDown) this.scroll = Math.max(0, this.scroll - 5);
    else if (input === '/') this.typing = true;
    else if (input === 'r') void this.load();
    else if (input === 'y') { const t = list[this.sel]; if (t) { this.host.copy?.(t.command); this.host.say('Copied the command.'); } }
    else if (ev.return) { const t = list[this.sel]; if (t) void this.runTask(t); }
    return false;
  }

  mouse(x: number, y: number, button: number, release: boolean): void {
    if (release || button !== 0 || this.running) return;
    const i = y - 1;
    if (i < 0 || i >= this.shown.length) return;
    const same = this.lastClick === i;
    this.sel = i; this.lastClick = i;
    if (same) { const t = this.shown[i]; if (t) void this.runTask(t); }
    void x;
  }

  rows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const rows: Row[] = [];
    const list = this.shown;
    const split = this.out.length > 0;
    const listH = split ? Math.max(3, Math.min(list.length + 1, Math.floor(height / 3))) : Math.max(1, height - 1);
    rows.push([{ t: this.typing || this.filter ? ` Filter: ${this.filter}${this.typing ? '▏' : ''}` : ` ${this.tasks.length} tasks in this folder`, c: this.typing ? p.accent : p.muted, bg, b: this.typing }]);
    const nameW = Math.min(28, Math.max(6, ...list.map((t) => t.name.length)) + 1);
    const top = Math.max(0, Math.min(this.sel - Math.floor((listH - 1) / 2), list.length - (listH - 1)));
    for (let i = top; i < Math.min(list.length, top + listH - 1); i++) {
      const t = list[i] as Task;
      const on = i === this.sel;
      const back = on ? p.accent : bg;
      rows.push(fitRow([
        { t: ' ' + truncate(t.name, nameW).padEnd(nameW + 1), c: on ? p.onAccent : p.text, bg: back, b: true },
        { t: t.source.padEnd(6), c: on ? p.onAccent : p.info, bg: back },
        { t: truncate(t.info, Math.max(5, width - nameW - 10)), c: on ? p.onAccent : p.muted, bg: back },
      ], width, { t: '', bg: back }));
    }
    if (!list.length) rows.push([{ t: this.error ? ' ' + this.error : this.loaded ? ' No Makefile, package.json, justfile or pyproject scripts here.' : ' Looking...', c: this.error ? p.error : p.muted, bg }]);
    if (split) {
      while (rows.length < listH) rows.push([]);
      rows.push([{ t: ` ${this.status || 'Output'}`.padEnd(width, '─'), c: this.running ? p.warn : this.status.startsWith('Done') ? p.success : p.error, bg }]);
      const room = Math.max(1, height - rows.length);
      const end = Math.max(0, this.out.length - this.scroll);
      for (const l of this.out.slice(Math.max(0, end - room), end)) rows.push(fitRow([{ t: ' ' + l, c: /error|fail|✗|Traceback/i.test(l) ? p.error : p.text, bg }], width, { t: '', bg }));
    }
    while (rows.length < height) rows.push([]);
    return rows.slice(0, height);
  }
}
