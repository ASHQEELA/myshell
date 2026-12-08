import { execFile } from 'node:child_process';
import { devNull } from 'node:os';
import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import { fitRow, type Row, type Seg } from '../text.js';
import { errorText, type App, type AppHost } from './base.js';

export interface GitResult { code: number; out: string; err: string }

export function runGit(cwd: string, args: string[], input?: string): Promise<GitResult> {
  return new Promise((resolve) => {
    const child = execFile('git', args, { cwd, maxBuffer: 20 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' }, encoding: 'utf8' }, (error, stdout, stderr) => {
      const code = error ? (typeof (error as { code?: unknown }).code === 'number' ? ((error as { code: number }).code) : 1) : 0;
      resolve({ code, out: stdout ?? '', err: error && (error as { code?: unknown }).code === 'ENOENT' ? 'git is not installed.' : (stderr ?? '') });
    });
    if (input !== undefined) { child.stdin?.on('error', () => undefined); child.stdin?.end(input); }
  });
}

export interface FileEntry { path: string; x: string; y: string }
export interface Status { branch: string; upstream: string; ahead: number; behind: number; files: FileEntry[] }

/** Reads `git status --porcelain=v1 -z -b`. */
export function parseStatus(raw: string): Status {
  const parts = raw.split('\0');
  const st: Status = { branch: '', upstream: '', ahead: 0, behind: 0, files: [] };
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i] as string;
    if (!e) continue;
    if (e.startsWith('## ')) {
      const m = /^## (?:No commits yet on |Initial commit on )?(.+?)(?:\.\.\.(\S+))?(?: \[(.*)\])?$/.exec(e);
      if (m) {
        st.branch = m[1] as string; st.upstream = m[2] ?? '';
        st.ahead = Number(/ahead (\d+)/.exec(m[3] ?? '')?.[1] ?? 0);
        st.behind = Number(/behind (\d+)/.exec(m[3] ?? '')?.[1] ?? 0);
      }
      continue;
    }
    const x = e[0] as string, y = e[1] as string, path = e.slice(3);
    if (x === 'R' || x === 'C') i += 1; // the next entry is the old name
    st.files.push({ path, x, y });
  }
  return st;
}

export interface Hunk { start: number; end: number; staged: boolean; patch: string }
export interface DiffLine { text: string; kind: 'head' | 'hunk' | 'add' | 'del' | 'ctx' | 'label' | 'note'; hunk: number }

/** Turns diff text into display lines and hunks that can be applied on their own. */
export function parseDiff(text: string, staged: boolean, lines: DiffLine[], hunks: Hunk[]): void {
  if (!text.trim()) return;
  const all = text.replace(/\n$/, '').split('\n');
  let header: string[] = [];
  let cur: { hunk: number } | null = null;
  let body: string[] = [];
  const close = () => {
    if (cur) { const h = hunks[cur.hunk] as Hunk; h.end = lines.length; h.patch = header.concat(body).join('\n') + '\n'; }
    cur = null; body = [];
  };
  for (const l of all) {
    if (l.startsWith('diff --git') || l.startsWith('diff --cc')) { close(); header = [l]; lines.push({ text: l, kind: 'head', hunk: -1 }); continue; }
    if (l.startsWith('@@')) {
      close();
      hunks.push({ start: lines.length, end: lines.length, staged, patch: '' });
      cur = { hunk: hunks.length - 1 };
      body = [l];
      lines.push({ text: l, kind: 'hunk', hunk: hunks.length - 1 });
      continue;
    }
    if (cur) {
      body.push(l);
      lines.push({ text: l, kind: l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : 'ctx', hunk: hunks.length - 1 });
    } else {
      header.push(l);
      lines.push({ text: l, kind: 'head', hunk: -1 });
    }
  }
  close();
}

export interface Commit { hash: string; author: string; when: string; subject: string; refs: string }
export interface Branch { name: string; current: boolean; upstream: string; subject: string }
type Tab = 'status' | 'log' | 'branches';

export class GitApp implements App {
  kind = 'git' as const;
  tab: Tab = 'status';
  isRepo = true;
  error = '';
  status: Status = { branch: '', upstream: '', ahead: 0, behind: 0, files: [] };
  sel = { status: 0, log: 0, branches: 0 };
  commits: Commit[] = [];
  branches: Branch[] = [];
  diff: DiffLine[] = [];
  hunks: Hunk[] = [];
  hunkSel = 0;
  diffTop = 0;
  inDiff = false;
  untrackedDiff = false;
  busy = '';
  private work = 0;
  /** True while any git command is still running. Tests wait for it to end. */
  get working(): boolean { return this.work > 0; }
  private async track<T>(fn: () => Promise<T>): Promise<T> { this.work += 1; try { return await fn(); } finally { this.work -= 1; } }
  prompt: { label: string; value: string; run: (v: string) => Promise<void> } | null = null;
  confirm: { text: string; run: () => Promise<void> } | null = null;
  private height = 12;
  private token = 0;

  constructor(private host: AppHost) { void this.refresh(); }

  title(): string { return 'Git'; }
  hint(): string { return this.isRepo ? `${this.status.branch}${this.status.ahead ? ` ↑${this.status.ahead}` : ''}${this.status.behind ? ` ↓${this.status.behind}` : ''}` : 'no repository'; }
  keys(): Array<[string, string]> {
    if (this.prompt) return [['Enter', 'ok'], ['Esc', 'cancel']];
    if (this.confirm) return [['y', 'yes'], ['n', 'no']];
    if (this.tab === 'status') return this.inDiff ? [['↑↓', 'hunk'], ['Space', 'stage hunk'], ['PgUp PgDn', 'scroll'], ['←', 'back']] : [['Space', 'stage'], ['a', 'all'], ['c', 'commit'], ['→', 'hunks'], ['x', 'discard'], ['p P', 'pull push'], ['Tab', 'next tab'], ['Esc', 'leave']];
    if (this.tab === 'log') return [['↑↓', 'move'], ['→', 'read'], ['y', 'copy hash'], ['Tab', 'next tab'], ['Esc', 'leave']];
    return [['Enter', 'switch'], ['n', 'new'], ['d', 'delete'], ['Tab', 'next tab'], ['Esc', 'leave']];
  }

  private git(args: string[], input?: string): Promise<GitResult> { return runGit(this.host.cwd(), args, input); }
  private fail(r: GitResult): void { this.host.say((r.err || r.out).trim().split('\n')[0] || 'git failed', 'bad'); }

  refresh(): Promise<void> { return this.track(() => this.doRefresh()); }

  private async doRefresh(): Promise<void> {
    const check = await this.git(['rev-parse', '--is-inside-work-tree']);
    if (check.code !== 0) { this.isRepo = false; this.error = /not installed/.test(check.err) ? check.err : 'This folder is not a git repository.'; this.host.changed(); return; }
    this.isRepo = true; this.error = '';
    const s = await this.git(['status', '--porcelain=v1', '-z', '-b', '--untracked-files=all']);
    if (s.code === 0) this.status = parseStatus(s.out);
    this.sel.status = Math.max(0, Math.min(this.sel.status, this.status.files.length - 1));
    const lg = await this.git(['log', '-n', '300', '--format=%h%x1f%an%x1f%ar%x1f%s%x1f%D']);
    this.commits = lg.code === 0 ? lg.out.split('\n').filter(Boolean).map((l) => { const [hash, author, when, subject, refs] = l.split('\x1f'); return { hash: hash ?? '', author: author ?? '', when: when ?? '', subject: subject ?? '', refs: refs ?? '' }; }) : [];
    const br = await this.git(['branch', '--format=%(HEAD)\x1f%(refname:short)\x1f%(upstream:short)\x1f%(contents:subject)']);
    this.branches = br.code === 0 ? br.out.split('\n').filter(Boolean).map((l) => { const [h, name, up, subject] = l.split('\x1f'); return { name: name ?? '', current: h === '*', upstream: up ?? '', subject: subject ?? '' }; }) : [];
    this.sel.log = Math.max(0, Math.min(this.sel.log, this.commits.length - 1));
    this.sel.branches = Math.max(0, Math.min(this.sel.branches, this.branches.length - 1));
    await this.loadDetail();
    this.host.changed();
  }

  /** Loads the text on the right: a diff, a commit or the history of a branch. */
  loadDetail(): Promise<void> { return this.track(() => this.doLoadDetail()); }

  private async doLoadDetail(): Promise<void> {
    const mine = ++this.token;
    const lines: DiffLine[] = [];
    const hunks: Hunk[] = [];
    this.untrackedDiff = false;
    if (this.tab === 'status') {
      const f = this.status.files[this.sel.status];
      if (f) {
        if (f.x === '?' && f.y === '?') {
          this.untrackedDiff = true;
          const r = await this.git(['diff', '--no-index', '--', devNull, f.path]);
          parseDiff(r.out, false, lines, hunks);
          if (!lines.length) lines.push({ text: '(empty file)', kind: 'note', hunk: -1 });
        } else {
          if (f.y !== ' ') { const r = await this.git(['diff', '--', f.path]); if (r.out.trim()) { lines.push({ text: '── not staged ──', kind: 'label', hunk: -1 }); parseDiff(r.out, false, lines, hunks); } }
          if (f.x !== ' ') { const r = await this.git(['diff', '--cached', '--', f.path]); if (r.out.trim()) { lines.push({ text: '── staged ──', kind: 'label', hunk: -1 }); parseDiff(r.out, true, lines, hunks); } }
          if (!lines.length) lines.push({ text: '(no text changes)', kind: 'note', hunk: -1 });
        }
      }
    } else if (this.tab === 'log') {
      const c = this.commits[this.sel.log];
      if (c) {
        const r = await this.git(['show', '--stat', '--patch', '--format=%an  %ad%n%n%B', '--date=short', c.hash]);
        parseDiff(r.out.slice(0, 400_000), false, lines, hunks);
        // the message before the first diff stays visible as plain lines
        const head = r.out.split('\ndiff --git')[0] as string;
        if (!head.includes('\n@@')) { /* nothing to do */ }
      }
    } else {
      const b = this.branches[this.sel.branches];
      if (b) {
        const r = await this.git(['log', '--oneline', '--graph', '-n', '25', b.name]);
        for (const l of r.out.split('\n').filter(Boolean)) lines.push({ text: l, kind: 'ctx', hunk: -1 });
      }
    }
    if (mine !== this.token) return;
    this.diff = lines; this.hunks = hunks;
    this.hunkSel = Math.min(this.hunkSel, Math.max(0, hunks.length - 1));
    this.diffTop = 0;
    this.host.changed();
  }

  private act(label: string, args: string[], input?: string, keep = true): Promise<boolean> { return this.track(() => this.doAct(label, args, input, keep)); }

  private async doAct(label: string, args: string[], input?: string, keep = true): Promise<boolean> {
    this.busy = label; this.host.changed();
    const r = await this.git(args, input);
    this.busy = '';
    if (r.code !== 0) this.fail(r);
    const was = this.hunkSel;
    await this.refresh();
    if (keep) { this.hunkSel = Math.min(was, Math.max(0, this.hunks.length - 1)); this.ensureHunkVisible(); }
    this.host.changed();
    return r.code === 0;
  }

  private ensureHunkVisible(): void {
    const h = this.hunks[this.hunkSel];
    if (!h) return;
    if (h.start < this.diffTop) this.diffTop = Math.max(0, h.start - 1);
    else if (h.start >= this.diffTop + this.height) this.diffTop = h.start - 1;
  }

  private async toggleFile(): Promise<void> {
    const f = this.status.files[this.sel.status];
    if (!f) return;
    const unstaged = f.x === '?' || f.y !== ' ';
    await this.act('', unstaged ? ['add', '--', f.path] : ['reset', '-q', '--', f.path]);
  }

  private async stageHunk(): Promise<void> {
    if (this.untrackedDiff) { await this.toggleFile(); return; }
    const h = this.hunks[this.hunkSel];
    if (!h) return;
    const args = ['apply', '--cached', '--recount', ...(h.staged ? ['--reverse'] : []), '-'];
    await this.act('', args, h.patch);
  }

  key(ev: KeyEvent): boolean {
    const { input } = ev;
    if (this.prompt) {
      const p = this.prompt;
      if (ev.escape) this.prompt = null;
      else if (ev.return) { this.prompt = null; if (p.value.trim()) void p.run(p.value.trim()); }
      else if (ev.backspace || ev.delete) p.value = p.value.slice(0, -1);
      else if (input && !ev.ctrl && !ev.meta) p.value += input;
      return false;
    }
    if (this.confirm) {
      const c = this.confirm; this.confirm = null;
      if (input === 'y' || input === 'Y') void c.run();
      return false;
    }
    if (!this.isRepo) return !!ev.escape;
    if (ev.tab || input === '1' || input === '2' || input === '3') {
      const order: Tab[] = ['status', 'log', 'branches'];
      this.tab = input >= '1' && input <= '3' ? order[Number(input) - 1] as Tab : order[(order.indexOf(this.tab) + 1) % 3] as Tab;
      this.inDiff = false;
      void this.loadDetail();
      return false;
    }
    if (ev.escape) { if (this.inDiff) { this.inDiff = false; return false; } return true; }
    if (input === 'r') { void this.refresh(); return false; }
    if (this.inDiff) return this.diffKey(ev);
    const list = this.tab === 'status' ? this.status.files.length : this.tab === 'log' ? this.commits.length : this.branches.length;
    const move = (d: number) => { const k = this.tab; this.sel[k] = Math.max(0, Math.min(list - 1, this.sel[k] + d)); this.hunkSel = 0; void this.loadDetail(); };
    if (ev.upArrow || input === 'k') return move(-1), false;
    if (ev.downArrow || input === 'j') return move(1), false;
    if (ev.pageUp) return move(-this.height), false;
    if (ev.pageDown) return move(this.height), false;
    if (ev.home) return move(-1e9), false;
    if (ev.end) return move(1e9), false;
    if (this.tab === 'status') this.statusKey(ev);
    else if (this.tab === 'log') this.logKey(ev);
    else this.branchKey(ev);
    return false;
  }

  private diffKey(ev: KeyEvent): boolean {
    const { input } = ev;
    if (ev.leftArrow || input === 'h') { this.inDiff = false; return false; }
    if (ev.upArrow || input === 'k') {
      if (this.tab === 'status' && this.hunks.length) { this.hunkSel = Math.max(0, this.hunkSel - 1); this.ensureHunkVisible(); } else this.diffTop = Math.max(0, this.diffTop - 1);
    } else if (ev.downArrow || input === 'j') {
      if (this.tab === 'status' && this.hunks.length) { this.hunkSel = Math.min(this.hunks.length - 1, this.hunkSel + 1); this.ensureHunkVisible(); } else this.diffTop = Math.min(Math.max(0, this.diff.length - 1), this.diffTop + 1);
    } else if (ev.pageUp) this.diffTop = Math.max(0, this.diffTop - this.height);
    else if (ev.pageDown) this.diffTop = Math.min(Math.max(0, this.diff.length - 1), this.diffTop + this.height);
    else if (ev.home) this.diffTop = 0;
    else if (ev.end) this.diffTop = Math.max(0, this.diff.length - this.height);
    else if ((input === ' ' || input === 's') && this.tab === 'status') void this.stageHunk();
    return false;
  }

  private statusKey(ev: KeyEvent): void {
    const { input } = ev;
    const f = this.status.files[this.sel.status];
    if (input === ' ' || input === 's') void this.toggleFile();
    else if (input === 'a') void this.act('', ['add', '-A']);
    else if (input === 'u') void this.act('', ['reset', '-q']);
    else if (ev.rightArrow || ev.return || input === 'l') { if (this.diff.length) this.inDiff = true; }
    else if (input === 'c') {
      if (!this.status.files.some((x) => x.x !== ' ' && x.x !== '?')) { this.host.say('Nothing is staged. Press Space on a file first.', 'warn'); return; }
      this.prompt = { label: 'Commit message', value: '', run: async (m) => { if (await this.act('Committing...', ['commit', '-m', m], undefined, false)) this.host.say('Committed', 'ok'); } };
    } else if (input === 'x' && f) {
      const untracked = f.x === '?';
      this.confirm = { text: `Throw away ${untracked ? 'the new file' : 'all unstaged changes in'} ${f.path}? This cannot be undone. y or n`, run: async () => { await this.act('', untracked ? ['clean', '-f', '--', f.path] : ['checkout', '--', f.path]); } };
    } else if (input === 'p') void this.remote('Pulling...', ['pull', '--ff-only'], 'Pulled');
    else if (input === 'P') void this.remote('Pushing...', ['push'], 'Pushed');
  }

  private async remote(label: string, args: string[], done: string): Promise<void> {
    if (await this.act(label, args, undefined, false)) this.host.say(done, 'ok');
  }

  private logKey(ev: KeyEvent): void {
    const { input } = ev;
    if (ev.rightArrow || ev.return || input === 'l') { if (this.diff.length) this.inDiff = true; }
    else if (input === 'y') { const c = this.commits[this.sel.log]; if (c && this.host.copy) { this.host.copy(c.hash); this.host.say(`Copied ${c.hash}`, 'ok'); } }
  }

  private branchKey(ev: KeyEvent): void {
    const { input } = ev;
    const b = this.branches[this.sel.branches];
    if (ev.return && b && !b.current) void this.act('', ['checkout', b.name], undefined, false).then((ok) => { if (ok) this.host.say(`On ${b.name}`, 'ok'); });
    else if (input === 'n') this.prompt = { label: 'New branch name', value: '', run: async (n) => { if (await this.act('', ['checkout', '-b', n], undefined, false)) this.host.say(`On new branch ${n}`, 'ok'); } };
    else if (input === 'd' && b) {
      if (b.current) { this.host.say('You are on this branch. Switch first.', 'warn'); return; }
      this.confirm = { text: `Delete branch ${b.name}? y or n`, run: async () => { await this.act('', ['branch', '-d', b.name], undefined, false); } };
    }
  }

  mouse(x: number, y: number, button: number, release: boolean): void {
    if (button === 64 || button === 65) { this.diffTop = Math.max(0, Math.min(Math.max(0, this.diff.length - 1), this.diffTop + (button === 64 ? -3 : 3))); return; }
    if (release || button !== 0 || y < 1 || !this.isRepo) return;
    const top = this.listTop();
    const at = top + y - 1;
    const n = this.tab === 'status' ? this.status.files.length : this.tab === 'log' ? this.commits.length : this.branches.length;
    if (x < this.leftW && at >= 0 && at < n) { this.sel[this.tab] = at; this.inDiff = false; void this.loadDetail(); }
  }

  private leftW = 40;
  private listTop(): number { const room = this.height; const s = this.sel[this.tab]; return Math.max(0, Math.min(s - Math.floor(room / 2), Math.max(0, this.itemCount() - room))); }
  private itemCount(): number { return this.tab === 'status' ? this.status.files.length : this.tab === 'log' ? this.commits.length : this.branches.length; }

  rows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const room = Math.max(1, height - 2);
    this.height = room;
    const tabs: Row = [];
    for (const [id, label, n] of [['status', 'Status', '1'], ['log', 'Log', '2'], ['branches', 'Branches', '3']] as const) {
      const on = this.tab === id;
      tabs.push({ t: ` ${n} ${label} `, c: on ? p.onAccent : p.muted, bg: on ? p.accent : bg, b: on }, { t: ' ', bg });
    }
    if (!this.isRepo) {
      const body: Row[] = [[{ t: ' ' + this.error, c: p.error, bg }]];
      while (body.length < room) body.push([]);
      return [tabs, ...body, [{ t: ' Press Esc to leave.', c: p.muted, bg }]];
    }
    this.leftW = Math.max(26, Math.min(46, Math.floor(width * 0.4)));
    const rightW = Math.max(10, width - this.leftW - 1);
    const left = this.leftRows(p, room);
    const right = this.rightRows(p, room);
    const body: Row[] = [];
    for (let i = 0; i < room; i++) body.push([...fitRow(left[i] ?? [], this.leftW, { t: '', bg }), { t: '│', c: p.border, bg }, ...fitRow(right[i] ?? [], rightW, { t: '', bg })]);
    let status: Row;
    if (this.prompt) status = [{ t: ` ${this.prompt.label}: ${this.prompt.value}▏`, c: p.accent, bg, b: true }];
    else if (this.confirm) status = [{ t: ' ' + this.confirm.text, c: p.warn, bg, b: true }];
    else if (this.busy) status = [{ t: ' ' + this.busy, c: p.info, bg }];
    else {
      const staged = this.status.files.filter((f) => f.x !== ' ' && f.x !== '?').length;
      status = [{ t: ` ${this.status.files.length} changed, ${staged} staged${this.status.upstream ? `, tracking ${this.status.upstream}` : ''}`, c: p.muted, bg }];
    }
    return [tabs, ...body, status];
  }

  private leftRows(p: Palette, room: number): Row[] {
    const bg = p.panelBg;
    const out: Row[] = [];
    const sel = this.sel[this.tab];
    const top = this.listTop();
    const mk = (i: number, segs: Seg[]): Row => segs.map((s) => ({ ...s, bg: i === sel && !this.inDiff ? p.selectBg : i === sel ? p.border : bg }));
    if (this.tab === 'status') {
      if (!this.status.files.length) out.push([{ t: ' Nothing changed. Clean folder.', c: p.muted, bg }]);
      this.status.files.slice(top, top + room).forEach((f, k) => {
        const i = top + k;
        const staged = f.x !== ' ' && f.x !== '?';
        const colorOf = f.x === '?' ? p.info : f.y === ' ' ? p.success : staged ? p.accent : p.warn;
        out.push(mk(i, [{ t: ` ${staged ? '●' : f.x === '?' ? '+' : '○'} `, c: colorOf }, { t: `${f.x === '?' ? 'new' : (staged ? f.x : '') + (f.y !== ' ' ? f.y : '')}`.padEnd(3) + ' ', c: p.muted }, { t: f.path, c: p.text }]));
      });
    } else if (this.tab === 'log') {
      this.commits.slice(top, top + room).forEach((c, k) => {
        const i = top + k;
        out.push(mk(i, [{ t: ' ' + c.hash + ' ', c: p.warn }, { t: c.subject, c: p.text }, ...(c.refs ? [{ t: ' (' + c.refs.replace('HEAD -> ', '') + ')', c: p.success }] : [])]));
      });
      if (!this.commits.length) out.push([{ t: ' No commits yet.', c: p.muted, bg }]);
    } else {
      this.branches.slice(top, top + room).forEach((b, k) => {
        const i = top + k;
        out.push(mk(i, [{ t: b.current ? ' * ' : '   ', c: p.success }, { t: b.name, c: b.current ? p.success : p.text, b: b.current }, ...(b.upstream ? [{ t: '  ' + b.upstream, c: p.muted }] : [])]));
      });
    }
    return out;
  }

  private rightRows(p: Palette, room: number): Row[] {
    const bg = p.panelBg;
    if (!this.diff.length) return [[{ t: ' ' + (this.tab === 'status' ? 'Pick a file to see its changes.' : this.tab === 'log' ? 'Pick a commit.' : 'Pick a branch.'), c: p.muted, bg }]];
    const sel = this.tab === 'status' && this.inDiff ? this.hunks[this.hunkSel] : undefined;
    const rows: Row[] = [];
    for (let i = this.diffTop; i < Math.min(this.diff.length, this.diffTop + room); i++) {
      const l = this.diff[i] as DiffLine;
      const c = l.kind === 'add' ? p.success : l.kind === 'del' ? p.error : l.kind === 'hunk' ? p.info : l.kind === 'head' ? p.muted : l.kind === 'label' ? p.accent : l.kind === 'note' ? p.muted : p.text;
      const inSel = !!sel && i >= sel.start && i < sel.end;
      rows.push([{ t: ' ' + l.text.replace(/\t/g, '  '), c, bg: inSel ? p.selectBg : bg, b: l.kind === 'label' }]);
    }
    return rows;
  }
}

export { errorText };
