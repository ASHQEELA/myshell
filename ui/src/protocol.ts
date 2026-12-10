// The messages between this screen and `myshell --rpc`. One JSON object per line.

export interface Hello {
  protocol: number;
  version: string;
  cwd: string;
  branch: string;
  theme: string;
  platform: string;
  home: string;
  status: number;
  history: string[];
  firstRun?: boolean;
}

export interface RunResult {
  status: number;
  cwd: string;
  branch: string;
  seconds: number;
  theme: string;
  exit: number | null;
}

export type FileKind = 'dir' | 'up' | 'py' | 'code' | 'text' | 'data' | 'image' | 'archive' | 'exec' | 'file';

export interface FileEntry {
  name: string;
  kind: FileKind;
  size: number;
}

export interface FilesResult {
  cwd: string;
  entries: FileEntry[];
}

export interface ProcInfo {
  pid: number;
  ppid: number | null;
  name: string;
  rss: number; // KiB
  cpu: number; // percent of one core
  state: string;
}

export interface ProcsResult {
  procs: ProcInfo[];
  hasCpu: boolean;
  jobs: string[];
}

export interface CronTask {
  id: number;
  expr: string;
  cmd: string;
  next: string;
}

export interface AtTask {
  id: number;
  cmd: string;
  when: string;
}

export interface SchedResult {
  cron: CronTask[];
  at: AtTask[];
  log: string[];
  notices: string[];
}

export interface CompleteResult {
  start: number;
  items: string[];
}

export interface GitFile { path: string; x: string; y: string }
export interface GitStatus {
  repo: boolean; error?: string; branch?: string; ahead?: number; behind?: number; files?: GitFile[]; root?: string;
}
export interface GitDiff { lines: string[]; truncated: boolean }

export interface MailConfig {
  address: string; name: string; username: string;
  smtp_host: string; smtp_port: number | string; smtp_security: string; imap_host: string; imap_port: number | string;
  configured: boolean; note: string;
  preset?: Partial<Record<'smtp_host' | 'smtp_port' | 'smtp_security' | 'imap_host' | 'imap_port', string | number>>;
  preset_note?: string;
}
export interface MailItem { uid: string; from: string; address: string; subject: string; date: string; unread: boolean }
export interface MailMessage {
  uid: string; from: string; to: string; cc: string; subject: string; date: string; message_id: string;
  reply_to: string; body: string; attachments: string[];
}

export interface Methods {
  db_tables: [{ path: string }, { tables: Array<{ name: string; kind: string; rows: number; columns: Array<{ name: string; type: string; pk: boolean }> }> }];
  db_query: [{ path: string; sql: string; limit?: number; offset?: number }, { columns: string[]; rows: Array<Array<string | number | null>>; more: boolean }];
  db_rows: [{ path: string; table: string; limit?: number; offset?: number }, { columns: string[]; rows: Array<Array<string | number | null>>; more: boolean }];
  db_export: [{ path: string; sql: string; out: string }, { rows: number; path: string }];
  tasks_list: [Record<string, never>, { tasks: Array<{ name: string; source: string; command: string; info: string }> }];
  mail_config: [{ address?: string }, MailConfig];
  mail_setup: [{ values: Record<string, unknown>; password?: string; test?: boolean }, MailConfig];
  mail_inbox: [{ limit?: number; folder?: string }, { items: MailItem[]; folder: string }];
  mail_read: [{ uid: string; folder?: string }, MailMessage];
  mail_send: [{ to: string; subject: string; body: string; cc?: string; attachments?: string[]; reply_to_id?: string }, { ok: boolean; to: string[] }];
  http_send: [HttpRequestData & { timeout?: number }, HttpReply];
  http_saved: [Record<string, never>, { items: HttpSaved[] }];
  http_save: [{ name: string; request: HttpRequestData }, { items: HttpSaved[] }];
  http_delete: [{ name: string }, { items: HttpSaved[] }];
  notes_list: [Record<string, never>, { items: NoteItem[] }];
  notes_add: [{ kind: 'task' | 'note'; title: string; body?: string }, { item: NoteItem }];
  notes_update: [{ id: number; fields: Partial<Pick<NoteItem, 'title' | 'body' | 'done' | 'kind'>> }, { item: NoteItem }];
  notes_delete: [{ id: number }, { items: NoteItem[] }];
  env_list: [Record<string, never>, { aliases: Array<{ name: string; value: string }>; vars: Array<{ name: string; value: string; exported: boolean }>; functions: string[] }];
  sysinfo: [Record<string, never>, { cpu: number | null; memPercent: number | null; memUsedKb: number | null; memTotalKb: number | null }];
  git_status: [Record<string, never>, GitStatus];
  git_diff: [{ path: string; staged?: boolean; untracked?: boolean }, GitDiff];
  git_stage: [{ path: string; on: boolean }, { ok: boolean; error: string }];
  commands: [Record<string, never>, { names: string[] }];
  hello: [Record<string, never>, Hello];
  welcome_seen: [Record<string, never>, { ok: boolean }];
  history: [Record<string, never>, { items: string[] }];
  complete: [{ line: string; cursor: number }, CompleteResult];
  files: [{ path?: string; hidden?: boolean }, FilesResult];
  chdir: [{ path: string }, { cwd: string; branch: string }];
  procs: [Record<string, never>, ProcsResult];
  signal: [{ pid: number; signal: 'term' | 'kill' }, { ok: boolean }];
  sched: [Record<string, never>, SchedResult];
  cancel: [Record<string, never>, { stopped: number }];
  shutdown: [Record<string, never>, { ok: boolean }];
  stdin: [{ data: string }, { ok: boolean }];
  eof: [Record<string, never>, { ok: boolean }];
}

export type Incoming =
  | { id: number; result: unknown }
  | { id: number; error: string }
  | { event: 'output'; id: number; data: string }
  | { error: string };

export function parseLine(line: string): Incoming | null {
  try {
    const value = JSON.parse(line) as unknown;
    return value !== null && typeof value === 'object' ? (value as Incoming) : null;
  } catch {
    return null;
  }
}

export function encode(id: number, method: string, params: unknown): string {
  return JSON.stringify({ id, method, params }) + '\n';
}

export interface HttpRequestData { method: string; url: string; headers: string; body: string }
export interface HttpSaved extends HttpRequestData { name: string }
export interface HttpReply {
  status: number; reason: string; url: string; redirected: boolean; headers: Array<[string, string]>;
  body: string; json: boolean; binary: boolean; size: number; ms: number; truncated: boolean; type: string; method: string;
}
export interface NoteItem { id: number; kind: 'task' | 'note'; title: string; body: string; done: boolean; created: string; updated: string }
