import type { AppKind } from './apps/base.js';
import type { AtTask, CronTask, FileEntry, GitFile, ProcInfo } from './protocol.js';

export type PanelName = 'cmd' | 'files' | 'procs' | 'cron' | 'git' | 'env';
export type Tone = 'muted' | 'ok' | 'warn' | 'bad';
export type SortMode = 'cpu' | 'mem' | 'pid';

export interface LogEntry {
  id: number;
  kind: 'cmd' | 'out' | 'note';
  text: string;
  status?: number;
}

export interface Confirm {
  action: 'term' | 'kill' | 'remove';
  target: string;
  question: string;
}

export interface PaletteItem {
  kind: 'history' | 'command' | 'file' | 'action';
  label: string;
  value: string;
  hint?: string;
}

export interface State {
  version: string;
  platform: string;
  home: string;
  cwd: string;
  branch: string;
  theme: string;
  status: number;
  log: LogEntry[];
  nextId: number;
  input: string;
  cursor: number;
  history: string[];
  histPos: number; // -1 when not walking through the history
  draft: string;
  scroll: number; // rows scrolled up from the newest line
  running: string | null;
  focus: PanelName;
  zoom: PanelName | null;
  help: boolean;
  helpScroll: number;
  message: { text: string; tone: Tone };
  confirm: Confirm | null;
  files: { entries: FileEntry[]; index: number; hidden: boolean };
  procs: { rows: ProcInfo[]; hasCpu: boolean; jobs: string[]; sort: SortMode; pid: number | null; index: number; filter: string; typing: boolean };
  sched: { cron: CronTask[]; at: AtTask[]; log: string[]; index: number };
  git: { repo: boolean; error: string; branch: string; ahead: number; behind: number; files: GitFile[]; index: number;
         diff: string[]; diffFor: string; diffScroll: number; truncated: boolean };
  palette: { open: boolean; mode: 'all' | 'history' | 'theme' | 'tabs' | 'rename'; query: string; items: PaletteItem[]; index: number };
  env: { section: 'aliases' | 'vars' | 'funcs'; aliases: Array<{ name: string; value: string }>;
         vars: Array<{ name: string; value: string; exported: boolean }>; funcs: string[]; index: number };
  popup: { items: string[]; index: number; start: number; word: string } | null;
  find: { open: boolean; query: string; index: number; total: number };
  sys: { cpu: number[]; mem: number | null; memHist: number[] };
  mouse: boolean;
  app: AppKind | null;
  appTick: number;
  exited: number | null;
  /** The time of day for the header, as HH:MM. */
  clock: string;
}

export const WELCOME = 'Welcome to myshell. Press F1 for the keys, or type welcome.';

export function initialState(): State {
  return {
    version: 'dev', platform: process.platform, home: '', cwd: '', branch: '', theme: 'default', status: 0,
    log: [{ id: 1, kind: 'note', text: WELCOME }], nextId: 2,
    input: '', cursor: 0, history: [], histPos: -1, draft: '', scroll: 0, running: null,
    focus: 'cmd', zoom: null, help: false, helpScroll: 0,
    message: { text: '', tone: 'muted' }, confirm: null,
    files: { entries: [], index: 0, hidden: false },
    procs: { rows: [], hasCpu: false, jobs: [], sort: 'cpu', pid: null, index: 0, filter: '', typing: false },
    sched: { cron: [], at: [], log: [], index: 0 },
    git: { repo: false, error: '', branch: '', ahead: 0, behind: 0, files: [], index: 0, diff: [], diffFor: '', diffScroll: 0, truncated: false },
    palette: { open: false, mode: 'all', query: '', items: [], index: 0 },
    env: { section: 'aliases', aliases: [], vars: [], funcs: [], index: 0 },
    popup: null, find: { open: false, query: '', index: 0, total: 0 }, sys: { cpu: [], mem: null, memHist: [] }, mouse: true, app: null, appTick: 0,
    exited: null, clock: '',
  };
}

type Listener = () => void;

/** A tiny store that React reads with useSyncExternalStore. It lives outside React so the screen
 *  can be torn down and drawn again (when a program needs the real terminal) without losing state. */
export class Store {
  private state: State;
  private listeners = new Set<Listener>();
  constructor(initial: State = initialState()) {
    this.state = initial;
  }
  get = (): State => this.state;
  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  set(patch: Partial<State> | ((s: State) => Partial<State>)): void {
    const next = typeof patch === 'function' ? patch(this.state) : patch;
    this.state = { ...this.state, ...next };
    for (const fn of [...this.listeners]) fn();
  }
}
