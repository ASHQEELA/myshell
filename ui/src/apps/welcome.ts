import type { KeyEvent } from '../keys.js';
import type { Palette } from '../theme.js';
import { cells, pad, type Row, type Seg } from '../text.js';
import type { App, AppHost } from './base.js';

interface Page {
  title: string;
  mood: 'happy' | 'think' | 'wow';
  intro: string;
  items: Array<[string, string]>;
  outro?: string;
}

export const PAGES: Page[] = [
  {
    title: 'Welcome to myshell', mood: 'happy',
    intro: 'Hi, I am Pip, your guide. I live in this shell and I help you learn it. myshell is a shell written in Python. It works the same on Windows, macOS and Linux.',
    items: [
      ['Your shell', 'the commands you know, with pipes, jobs, scripts and history'],
      ['This screen', 'panels for files, processes, tasks and git'],
      ['Small programs', 'draw, code, mail, http and more, all inside the screen'],
      ['Me', 'lessons, a quiz and tips, so you learn by doing'],
    ],
    outro: 'Press Enter to see each part. It takes a minute.',
  },
  {
    title: 'Your shell', mood: 'think',
    intro: 'Type a command and press Enter. These are the things people use most.',
    items: [
      ['ls | grep py', 'a pipe sends the output of one command into the next'],
      ['sleep 30 &', 'run in the background. Then use jobs, fg and kill %1'],
      ['Ctrl+R', 'search the commands you typed before'],
      ['Tab', 'complete commands, files and options'],
      ['myshell run.msh', 'run a script. Or use myshell -c "echo hi"'],
      ['cron and at', 'run tasks later or on a schedule while myshell is open'],
    ],
  },
  {
    title: 'This screen', mood: 'happy',
    intro: 'The panels sit around the command line. Use the keys or the mouse.',
    items: [
      ['Ctrl+K', 'search commands, history, files and actions'],
      ['Ctrl+F', 'files. Open a folder, or press Enter on a file'],
      ['Ctrl+P', 'processes. Press x to stop the selected one'],
      ['Ctrl+T', 'tasks that are scheduled to run'],
      ['Ctrl+B', 'git. Stage files, read the diff and commit'],
      ['Ctrl+O', 'aliases and variables'],
      ['F1 or Ctrl+G', 'every key, in one place'],
      ['theme NAME', 'six themes: default, ocean, forest, sunset, light and mono'],
    ],
  },
  {
    title: 'Small programs', mood: 'wow',
    intro: 'Type a name to open a program. Esc brings you back.',
    items: [
      ['draw', 'block art with the mouse. Saves png, svg and text'],
      ['code FILE', 'an editor with colors. Ctrl+R runs the file'],
      ['mail', 'send and read email with an app password'],
      ['http', 'send requests and read formatted JSON replies'],
      ['notes', 'tasks and notes, kept on your computer'],
      ['json FILE', 'browse JSON as a tree and copy paths'],
      ['calc', 'a calculator with history'],
      ['timer 25m', 'a focus timer with big digits'],
      ['play', 'snake and 2048'],
    ],
  },
  {
    title: 'Learn with me', mood: 'happy',
    intro: 'I teach with examples you can run, and I explain mistakes when a command fails.',
    items: [
      ['guide', 'thirteen lessons, from first steps to scripts'],
      ['guide quiz', 'questions on what you learned, with a score'],
      ['guide tip', 'one useful tip'],
      ['guide off', 'turn my hints off whenever you want'],
      ['welcome', 'see this tour again'],
    ],
    outro: 'That is all. Press Enter to start.',
  },
];

/** Wrap prose at word breaks. */
export function wrapWords(text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && cells(line) + 1 + cells(word) > width) { out.push(line); line = word; }
    else line = line ? line + ' ' + word : word;
  }
  if (line) out.push(line);
  return out.length ? out : [''];
}

const EYES: Record<Page['mood'], [string, string]> = { happy: ['^ ^', 'v'], think: ['o o', '-'], wow: ['* *', 'O'] };

/** Pip, a seed with a sprout, as six rows of colored text. */
export function pipRows(p: Palette, mood: Page['mood']): Row[] {
  const [eyes, mouth] = EYES[mood];
  const bg = p.panelBg;
  const body = (t: string): Seg => ({ t, c: p.success, bg });
  const face = (inner: string): Row => [body(' █'), { t: inner, c: p.panelBg, bg: p.success }, body('█ ')];
  return [
    [body('     ▗▟▙ ')], [body(' ▗▄▄█▘▄▖ ')], face(` ${eyes} `), face(`  ${mouth}  `), [body(' ▝█████▘ ')], [body('  ▀▀ ▀▀  ')],
  ];
}

export class WelcomeApp implements App {
  kind = 'welcome' as const;
  page = 0;

  constructor(private host: AppHost) {}

  title(): string { return 'Welcome'; }
  hint(): string { return `${this.page + 1} of ${PAGES.length}`; }
  keys(): Array<[string, string]> {
    return [['Enter', this.page === PAGES.length - 1 ? 'start' : 'next'], ['←', 'back'], ['1-5', 'jump'], ['Esc', 'skip']];
  }

  private next(): boolean {
    if (this.page >= PAGES.length - 1) { this.host.say('Type guide for lessons, or welcome to see this again.', 'muted'); return true; }
    this.page += 1;
    return false;
  }

  key(ev: KeyEvent): boolean {
    const { input } = ev;
    if (ev.escape || input === 'q') return true;
    if (ev.return || ev.rightArrow || input === ' ' || input === 'l' || ev.downArrow) return this.next();
    if (ev.leftArrow || ev.backspace || input === 'h' || ev.upArrow) this.page = Math.max(0, this.page - 1);
    else if (/^[1-9]$/.test(input) && Number(input) <= PAGES.length) this.page = Number(input) - 1;
    return false;
  }

  mouse(_x: number, _y: number, button: number, release: boolean): void {
    if (release) return;
    if (button === 0) void this.next();
    else if (button === 64) this.page = Math.max(0, this.page - 1);
    else if (button === 65) this.page = Math.min(PAGES.length - 1, this.page + 1);
  }

  rows(p: Palette, width: number, height: number): Row[] {
    const bg = p.panelBg;
    const pg = PAGES[this.page] as Page;
    const art = width >= 64;
    const lead = art ? 12 : 1;
    const textW = Math.max(20, width - lead - 2);
    const text: Row[] = [[{ t: pg.title, c: p.accent, bg, b: true }], []];
    for (const l of wrapWords(pg.intro, textW)) text.push([{ t: l, c: p.text, bg }]);
    text.push([]);
    const k = Math.min(18, Math.max(...pg.items.map(([a]) => a.length)) + 2);
    for (const [key, what] of pg.items) {
      const lines = wrapWords(what, Math.max(10, textW - k));
      lines.forEach((l, i) => text.push([{ t: i === 0 ? pad(key, k) : ' '.repeat(k), c: p.info, bg, b: true }, { t: l, c: p.text, bg }]));
    }
    if (pg.outro) { text.push([]); for (const l of wrapWords(pg.outro, textW)) text.push([{ t: l, c: p.accent, bg }]); }
    const rows: Row[] = [[]];
    const face = art ? pipRows(p, pg.mood) : [];
    text.forEach((t, i) => rows.push([{ t: art ? ' ' : ' ', bg }, ...(art ? (face[i] ?? [{ t: ' '.repeat(9), bg }]) : []), { t: ' '.repeat(art ? 2 : 0), bg }, ...t]));
    while (rows.length < height - 2) rows.push([]);
    const dots: Row = [{ t: ' ' + ' '.repeat(art ? 12 : 0), bg }];
    PAGES.forEach((_, i) => dots.push({ t: i === this.page ? '● ' : '○ ', c: i === this.page ? p.accent : p.muted, bg }));
    return [...rows.slice(0, Math.max(1, height - 2)), [], dots].slice(0, height);
  }
}
