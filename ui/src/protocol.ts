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

export interface Methods {
  env_list: [Record<string, never>, { aliases: Array<{ name: string; value: string }>; vars: Array<{ name: string; value: string; exported: boolean }>; functions: string[] }];
  sysinfo: [Record<string, never>, { cpu: number | null; memPercent: number | null; memUsedKb: number | null; memTotalKb: number | null }];
  git_status: [Record<string, never>, GitStatus];
  git_diff: [{ path: string; staged?: boolean; untracked?: boolean }, GitDiff];
  git_stage: [{ path: string; on: boolean }, { ok: boolean; error: string }];
  commands: [Record<string, never>, { names: string[] }];
  hello: [Record<string, never>, Hello];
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
