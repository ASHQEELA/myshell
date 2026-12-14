import { PANELS, type Controller } from './controller.js';
import type { PanelName, State } from './store.js';

/** What the screen receives for one key press. Ink's Key plus the raw text. */
export interface KeyEvent {
  input: string;
  upArrow?: boolean; downArrow?: boolean; leftArrow?: boolean; rightArrow?: boolean;
  pageUp?: boolean; pageDown?: boolean; home?: boolean; end?: boolean;
  return?: boolean; escape?: boolean; tab?: boolean; shift?: boolean;
  ctrl?: boolean; meta?: boolean; backspace?: boolean; delete?: boolean;
}

/** Function keys come as raw escape sequences that Ink does not decode. */
const FKEYS: Record<string, number> = {
  '\x1bOP': 1, '\x1b[11~': 1, '\x1b[[A': 1,
  '\x1bOQ': 2, '\x1b[12~': 2,
  '\x1bOR': 3, '\x1b[13~': 3,
  '\x1bOS': 4, '\x1b[14~': 4,
  '\x1b[15~': 5,
};

export function functionKey(raw: string): number | null {
  return FKEYS[raw] ?? null;
}

const GOTO: Record<number, PanelName> = { 2: 'files', 3: 'procs', 4: 'cron' };

/** Run a function key. Returns true when it was one. */
export function handleFunctionKey(c: Controller, n: number): void {
  if (c.app) return c.app.fkey?.(n);
  if (n === 1) c.toggleHelp();
  else if (n === 5) c.focus('cmd');
  else if (GOTO[n]) c.focus(GOTO[n] as PanelName);
}

/** True when Ink handed us (part of) an SGR mouse report as typed text. */
export function isMouseReport(input: string): boolean {
  const rest = input.replace(/\x1b?\[<\d+;\d+;\d+[Mm]/g, '');
  if (rest !== input && rest === '') return true;
  return /^\x1b?\[<[\d;]*[Mm]?$/.test(input);
}

export function handleKey(c: Controller, s: State, ev: KeyEvent): void {
  const { input } = ev;
  if (input.startsWith('\x1b')) return; // an escape sequence we do not know
  if (c.app) {
    if (ev.ctrl && input === 'q') return c.quitAll();
    if (c.app.key(ev)) c.closeApp();
    else c.store.set((st) => ({ appTick: st.appTick + 1 }));
    return;
  }
  // keys that work everywhere
  if (ev.ctrl && input === 'q') return c.quitAll();
  if (ev.ctrl && input === 'n' && !s.palette.open) return void c.runAction('tab-new');
  if (ev.meta && (ev.input === 'w' || ev.input === 'n' || ev.input === 's')) return void c.runAction(ev.input === 'n' ? 'tab-narrower' : ev.input === 's' ? 'tab-split' : 'tab-wider');
  if (ev.meta && (ev.rightArrow || ev.leftArrow)) return void c.runAction(ev.rightArrow ? 'tab-next' : 'tab-prev');
  if (s.palette.open) return paletteKeys(c, ev);
  if (s.find.open && s.focus === 'cmd') return findKeys(c, ev);
  if (ev.ctrl && input === 'k') return void c.openPalette('all');
  if (ev.ctrl && input === 'r') return void c.openPalette('history');
  // Ctrl keys work in every terminal, including those that swallow F keys
  if (ev.ctrl && !s.confirm) {
    const to: Record<string, PanelName> = { f: 'files', p: 'procs', t: 'cron', b: 'git', o: 'env' };
    if (to[input]) return c.focus(to[input] as PanelName);
    if (input === 'g') return c.toggleHelp();
  }
  if (ev.meta && /^[1-4]$/.test(input)) return c.focus(PANELS[Number(input) - 1] as PanelName);
  if (s.help) {
    if (ev.escape || input === 'q') return c.toggleHelp();
    if (ev.downArrow) return c.scrollHelp(1);
    if (ev.upArrow) return c.scrollHelp(-1);
    if (ev.pageDown) return c.scrollHelp(8);
    if (ev.pageUp) return c.scrollHelp(-8);
    if (ev.tab) return c.cycle(ev.shift ? -1 : 1);
    return;
  }
  if (s.confirm) {
    if (input === 'y' && !ev.ctrl) void c.answer(true);
    else if (input === 'n' || ev.escape || (ev.ctrl && input === 'c')) void c.answer(false);
    return;
  }
  if (s.focus === 'cmd') return commandKeys(c, s, ev);
  if (s.focus === 'env') return envKeys(c, ev);
  if (s.focus === 'procs' && s.procs.typing) return procKeys(c, ev, s);
  if (ev.escape && s.focus === 'procs' && s.procs.filter) return c.setProcFilter('', false);
  if (ev.escape) return c.focus('cmd');
  if (ev.tab) return c.cycle(ev.shift ? -1 : 1);
  if (input === 'z' && !ev.ctrl) return c.toggleZoom();
  if (s.focus === 'files') return fileKeys(c, ev);
  if (s.focus === 'git') return gitKeys(c, ev);
  if (s.focus === 'procs') return procKeys(c, ev, s);
  return schedKeys(c, ev);
}

function commandKeys(c: Controller, s: State, ev: KeyEvent): void {
  const { input } = ev;
  if (s.popup) {
    if (ev.tab || ev.downArrow) return c.popupMove(ev.shift ? -1 : 1);
    if (ev.upArrow) return c.popupMove(-1);
    if (ev.escape || ev.return) return c.closePopup();
    c.closePopup(); // any other key closes the list and then does its normal job
  }
  if (ev.ctrl) {
    switch (input) {
      case 'a': return c.moveCursor('home');
      case 'e': return void (c.acceptSuggestion() || c.moveCursor('end'));
      case 'u': return c.killToStart();
      case 'w': return c.deleteWord();
      case 'l': return c.clearLog();
      case 's': return c.openFind();
      case 'y': return c.copyLast();
      case 'c': return void c.cancel().then((was) => { if (!was) c.setInput(''); });
      case 'd': if (s.running) void c.endInput(); else if (!s.input) c.quit(); return;
      default: return;
    }
  }
  if (ev.return) { const line = s.input; c.setInput(''); return void c.submit(line); }
  if (ev.upArrow) return c.historyMove(-1);
  if (ev.downArrow) return c.historyMove(1);
  if (ev.leftArrow) return c.moveCursor('left');
  if (ev.rightArrow) return void (s.cursor === s.input.length && c.acceptSuggestion() ? undefined : c.moveCursor('right'));
  if (ev.home) return c.moveCursor('home');
  if (ev.end) return void (c.acceptSuggestion() || c.moveCursor('end'));
  if (ev.pageUp) return c.scrollBy(8);
  if (ev.pageDown) return c.scrollBy(-8);
  if (ev.backspace || ev.delete) return c.backspace();
  if (ev.tab) return void c.complete();
  if (ev.escape) return;
  if (input && !ev.meta) {
    // a paste arrives as one chunk. Every line break in it runs the line before it
    const parts = input.replace(/\t/g, '    ').split(/\r\n|\r|\n/);
    parts.forEach((part, i) => {
      c.insert(part);
      if (i < parts.length - 1) { const line = c.store.get().input; c.setInput(''); void c.submit(line); }
    });
  }
}

function fileKeys(c: Controller, ev: KeyEvent): void {
  const { input } = ev;
  if (ev.upArrow || input === 'k') return c.moveFile(-1);
  if (ev.downArrow || input === 'j') return c.moveFile(1);
  if (ev.pageUp) return c.moveFile(-10);
  if (ev.pageDown) return c.moveFile(10);
  if (ev.home) return c.moveFile('home');
  if (ev.end) return c.moveFile('end');
  if (ev.leftArrow || input === 'h' || ev.backspace || ev.delete) return void c.goParent();
  if (ev.return || ev.rightArrow || input === 'l') return void c.openSelected();
  if (input === 'e') return void c.editSelected();
  if (input === 'i') return c.insertSelectedName();
  if (input === '.') return void c.toggleHidden();
  if (input === 'r') return void c.refreshFiles();
}

function procKeys(c: Controller, ev: KeyEvent, s: State): void {
  const { input } = ev;
  if (s.procs.typing) {
    if (ev.escape) return c.setProcFilter('', false);
    if (ev.return || ev.upArrow || ev.downArrow) { c.setProcFilter(s.procs.filter, false); if (ev.upArrow) c.moveProc(-1); if (ev.downArrow) c.moveProc(1); return; }
    if (ev.backspace || ev.delete) return c.setProcFilter(s.procs.filter.slice(0, -1), true);
    if (input && !ev.ctrl && !ev.meta) return c.setProcFilter(s.procs.filter + input, true);
    return;
  }
  if (input === '/') return c.setProcFilter(s.procs.filter, true);
  if (ev.upArrow || input === 'k') return c.moveProc(-1);
  if (ev.downArrow || input === 'j') return c.moveProc(1);
  if (ev.pageUp) return c.moveProc(-10);
  if (ev.pageDown) return c.moveProc(10);
  if (input === 'x') return c.askKill(false);
  if (input === 'X') return c.askKill(true);
  if (input === 's') return c.cycleSort();
}

function schedKeys(c: Controller, ev: KeyEvent): void {
  const { input } = ev;
  if (ev.upArrow || input === 'k') return c.moveSched(-1);
  if (ev.downArrow || input === 'j') return c.moveSched(1);
  if (input === 'd' || ev.delete) return c.askRemove();
  if (input === 'a') return c.prefillCron();
  if (input === 'r') return void c.runSelectedCron();
}

function paletteKeys(c: Controller, ev: KeyEvent): void {
  const { input } = ev;
  if (ev.escape || (ev.ctrl && (input === 'k' || input === 'c'))) return c.closePalette();
  if (ev.return) return void c.paletteChoose();
  if (ev.upArrow || (ev.ctrl && input === 'p')) return c.paletteMove(-1);
  if (ev.downArrow || (ev.ctrl && (input === 'n' || input === 'r'))) return c.paletteMove(1);
  if (ev.pageUp) return c.paletteMove(-8);
  if (ev.pageDown) return c.paletteMove(8);
  if (ev.backspace || ev.delete) return c.paletteBackspace();
  if (ev.ctrl || ev.meta || ev.tab || input.startsWith('\x1b')) return;
  if (input) c.paletteType(input.replace(/[\r\n]/g, ''));
}

function gitKeys(c: Controller, ev: KeyEvent): void {
  const { input } = ev;
  if (ev.upArrow || input === 'k') return void c.moveGit(-1);
  if (ev.downArrow || input === 'j') return void c.moveGit(1);
  if (ev.pageUp) return c.scrollDiff(-10);
  if (ev.pageDown) return c.scrollDiff(10);
  if (input === 's' || input === ' ') return void c.toggleStage();
  if (input === 'a') return void c.stageAll(true);
  if (input === 'u') return void c.stageAll(false);
  if (input === 'r') return void c.refreshGit();
  if (input === 'c') return c.prefill('git commit -m "', 'Type the message, close the quote, press Enter.');
  if (input === 'P') return c.prefill('git push', 'Press Enter to push.');
  if (input === 'L') return c.prefill('git pull', 'Press Enter to pull.');
}

function findKeys(c: Controller, ev: KeyEvent): void {
  const { input } = ev;
  if (ev.escape || (ev.ctrl && (input === 'c' || input === 's'))) return c.closeFind();
  if (ev.return || ev.upArrow || (ev.ctrl && input === 'n')) return c.findStep(1);
  if (ev.downArrow || (ev.ctrl && input === 'p')) return c.findStep(-1);
  if (ev.backspace || ev.delete) return c.findBackspace();
  if (ev.ctrl || ev.meta || ev.tab || input.startsWith('\x1b')) return;
  if (input) c.findType(input.replace(/[\r\n]/g, ''));
}

function envKeys(c: Controller, ev: KeyEvent): void {
  const { input } = ev;
  if (ev.escape) return c.focus('cmd');
  if (ev.tab || ev.rightArrow || input === 'l') return c.switchEnv(ev.shift ? -1 : 1);
  if (ev.leftArrow || input === 'h') return c.switchEnv(-1);
  if (ev.upArrow || input === 'k') return c.moveEnv(-1);
  if (ev.downArrow || input === 'j') return c.moveEnv(1);
  if (ev.pageUp) return c.moveEnv(-10);
  if (ev.pageDown) return c.moveEnv(10);
  if (input === 'd' || ev.delete) return void c.envDelete();
  if (input === 'e' || ev.return) return c.envEdit(false);
  if (input === 'a') return c.envEdit(true);
  if (input === 'r') return void c.refreshEnv();
}
