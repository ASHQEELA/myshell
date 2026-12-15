import type { App, AppHost, AppKind } from './base.js';
import { resolvePath } from './base.js';
import { DrawApp } from './draw.js';
import { CodeApp } from './code.js';
import { MailApp } from './mail.js';
import { HttpApp } from './http.js';
import { NotesApp } from './notes.js';
import { JsonApp } from './json.js';
import { DiskApp } from './disk.js';
import { LiveApp, parseInterval } from './live.js';
import { GitApp } from './git.js';
import { NetSimApp } from '../sim/app.js';
import { DbApp } from './dbview.js';
import { TasksApp } from './tasks.js';
import { DockerApp } from './docker.js';
import { DiffApp } from './diffview.js';
import { ServeApp } from './serveapp.js';
import { PlayApp } from './play.js';
import { CalcApp } from './calc.js';
import { TimerApp } from './timer.js';
import { WelcomeApp } from './welcome.js';

/** Build the program for a kind. The one place that knows every app class. */
export function createApp(kind: AppKind, args: string[], host: AppHost, cols: number, rows: number): App {
  switch (kind) {
    case 'draw': {
      const size = args.map((a) => /^(\d{1,3})x(\d{1,3})$/i.exec(a)).find(Boolean);
      const file = args.find((a) => !/^\d+x\d+$/i.test(a)) ?? '';
      return new DrawApp(host, file, size ? { w: Math.max(2, Number(size[1])), h: Math.max(2, Number(size[2])) } : undefined, cols - 2, rows - 4);
    }
    case 'code': return new CodeApp(host, args[0] ?? '');
    case 'http': return new HttpApp(host, args.join(' '));
    case 'notes': return new NotesApp(host);
    case 'json': return new JsonApp(host, args[0] ?? '');
    case 'play': return new PlayApp(host, args[0] ?? '');
    case 'calc': return new CalcApp(host);
    case 'timer': return new TimerApp(host, args.join(' '));
    case 'welcome': return new WelcomeApp(host);
    case 'disk': return new DiskApp(host, args[0] ?? '');
    case 'git': return new GitApp(host);
    case 'sim': return new NetSimApp(host);
    case 'db': return new DbApp(host, args[0] ? resolvePath(host.cwd(), args[0]) : '');
    case 'tasks': return new TasksApp(host);
    case 'docker': return new DockerApp(host);
    case 'diff': return new DiffApp(host, args);
    case 'serve': return new ServeApp(host, args);
    case 'live': {
      if (args[0] === 'tail') return new LiveApp(host, 'tail', args[1] ?? '');
      const o = parseInterval(args.slice(1));
      return new LiveApp(host, 'watch', o.rest.join(' '), o.secs);
    }
    default: return new MailApp(host);
  }
}

/** The words that open each program. */
const APP_WORDS: Record<string, AppKind> = { draw: 'draw', code: 'code', mail: 'mail', http: 'http', notes: 'notes', json: 'json', play: 'play', calc: 'calc', timer: 'timer', welcome: 'welcome', disk: 'disk', git: 'git', gitui: 'git', sim: 'sim', netsim: 'sim', db: 'db', tasks: 'tasks', docker: 'docker', dockerui: 'docker', diffview: 'diff', dv: 'diff', serve: 'serve' };

/** Programs that open only when typed alone. With an argument the word is a normal command. */
const BARE_ONLY = new Set(['mail', 'notes', 'http', 'calc', 'welcome', 'git', 'gitui', 'sim', 'netsim', 'tasks', 'docker', 'dockerui']);

const WORDS = (text: string): string[] => [...text.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((x) => x[1] ?? x[2] ?? x[3] ?? '');
const SHELL_CHARS = /[|;&<>$`]/;

/** `draw art.png 40x20`, `code main.py`, `mail`, `db FILE`, `tail -f FILE` and the rest open a program. A pipe or a list means a normal command. */
export function parseAppLine(line: string): { kind: AppKind; args: string[] } | null {
  const live = /^(watch|tail)\s+(.*)$/.exec(line.trim());
  if (live) {
    const [, verb, rest] = live as unknown as [string, string, string];
    if (SHELL_CHARS.test(rest) && verb === 'tail') return null;
    const words = WORDS(rest);
    if (verb === 'tail') {
      const follows = words.some((w) => w === '-f' || w === '-F' || w === '--follow');
      const files = words.filter((w) => !w.startsWith('-') && !/^\d+$/.test(w));
      return follows && files.length === 1 ? { kind: 'live', args: ['tail', files[0] as string] } : null;
    }
    return parseInterval(words).rest.length ? { kind: 'live', args: ['watch', ...words] } : null;
  }
  const m = new RegExp(`^(${Object.keys(APP_WORDS).join('|')})(?:\\s+(.*))?$`).exec(line.trim());
  if (!m || SHELL_CHARS.test(m[2] ?? '')) return null;
  const word = m[1] as string;
  const args = WORDS(m[2] ?? '');
  if (BARE_ONLY.has(word) && args.length) return null;
  if (word === 'db' && args.length !== 1) return null; // db FILE opens the browser. db with a query prints a table
  return { kind: APP_WORDS[word] as AppKind, args };
}
