import { Box, Text, useInput, useStdin, useStdout } from 'ink';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { functionKey, handleFunctionKey, handleKey, isMouseReport, type KeyEvent } from './keys.js';
import { computeLayout } from './layout.js';
import { paletteFor } from './theme.js';
import { fitRow, type Row } from './text.js';
import { RowsView, RowView, frame } from './components/rows.js';
import { appFooter, commandRows, fileRows, footer, envRows, gitRows, header, helpRows, paletteRows, procRows, schedRows, tabSpans } from './components/panes.js';
import type { Tabs } from './tabs.js';

export function App({ tabs }: { tabs: Tabs }): ReactElement {
  useSyncExternalStore(tabs.subscribe, tabs.getVersion);
  const { store, controller } = tabs.current();
  const s = store.get();
  const { stdout } = useStdout();
  const [size, setSize] = useState({ cols: stdout.columns || 80, rows: stdout.rows || 24 });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const onResize = () => setSize({ cols: stdout.columns || 80, rows: stdout.rows || 24 });
    stdout.on('resize', onResize);
    return () => void stdout.off('resize', onResize);
  }, [stdout]);

  // Refresh the process list and the schedule while the screen is open. A slow reply never
  // stacks another request behind it, and a hidden panel is refreshed only now and then.
  useEffect(() => {
    let procsBusy = false;
    let schedBusy = false;
    const visible = () => computeLayout(stdout.columns || 80, stdout.rows || 24, store.get().zoom).panels;
    const procs = setInterval(() => {
      const st = store.get();
      const shown = Boolean(visible().procs) || st.zoom === 'procs';
      if (procsBusy || (!shown && Date.now() % 10000 > 2000)) return;
      procsBusy = true;
      void controller.refreshProcs().catch(() => undefined).finally(() => { procsBusy = false; });
    }, 2000);
    const clock = setInterval(() => controller.tickClock(), 5000);
    const sys = setInterval(() => void controller.refreshSys().catch(() => undefined), 3000);
    void controller.refreshSys().catch(() => undefined);
    const sched = setInterval(() => {
      if (schedBusy) return;
      schedBusy = true;
      void controller.refreshSched().catch(() => undefined).finally(() => { schedBusy = false; });
    }, 5000);
    return () => { clearInterval(procs); clearInterval(sched); clearInterval(sys); clearInterval(clock); };
  }, [controller, store, stdout]);

  // the spinner turns only while a command runs, so an idle screen draws nothing
  useEffect(() => {
    if (!s.running) return;
    const spin = setInterval(() => setTick((t) => t + 1), 150);
    return () => clearInterval(spin);
  }, [s.running]);

  // Ink drops function keys, so read the raw data it also publishes
  const dragTab = useRef<{ index: number; start: number; mode: 'size' | 'move' } | null>(null);
  const { internal_eventEmitter: raw } = useStdin();
  useEffect(() => {
    const onRaw = (data: unknown): void => {
      const text = String(data);
      const n = functionKey(text);
      if (n !== null) handleFunctionKey(controller, n);
      const spansNow = (): Array<[number, number]> => tabSpans(tabs.sessions.map((_, i) => tabs.labelOf(i)), tabs.sessions.map((_, i) => tabs.widthOf(i)));
      const tabAt = (col: number): number => spansNow().findIndex(([a, b]) => col >= a && col <= b);
      for (const m of text.matchAll(/\x1b\[<0;(\d+);1([Mm])/g)) {
        const col = Number(m[1]);
        const at = tabAt(col);
        if (m[2] === 'M') {
          dragTab.current = null;
          if (at < 0) continue;
          const [a, b] = spansNow()[at] as [number, number];
          tabs.go(at);
          if (col === b) dragTab.current = { index: at, start: a, mode: 'size' }; // the last column grabs the tab
          else if (col >= b - 2) controller.openTabMenu(); // the dots open the tab menu
          else dragTab.current = { index: at, start: a, mode: 'move' }; // the body drags the tab to a new place
        } else if (dragTab.current) {
          const { index, start, mode } = dragTab.current;
          dragTab.current = null;
          if (mode === 'size') { if (col > start) tabs.setWidth(index, col - start + 1); }
          else { const to = tabAt(col); if (to >= 0) tabs.moveTo(index, to); }
        }
      }
      for (const m of text.matchAll(/\x1b\[<1;(\d+);1M/g)) { // a middle click closes a tab
        const at = tabAt(Number(m[1]));
        if (at >= 0 && tabs.sessions.length > 1) tabs.sessions[at]?.close();
      }
      // moving the mouse over the header shows the dots of the tab under it
      for (const m of text.matchAll(/\x1b\[<(3[2-9]|[4-6]\d);(\d+);(\d+)M/g)) {
        if (m[1] === '35') tabs.setHover(Number(m[3]) === 1 ? tabAt(Number(m[2])) : -1);
      }
      for (const m of text.matchAll(/\x1b\[<(\d+);(\d+);(\d+)([Mm])/g)) {
        if (Number(m[1]) >= 32 && Number(m[1]) < 64) continue; // motion, not a click or a wheel turn
        const cur = tabs.current();
        const cc = stdout.columns || 80;
        const lay = computeLayout(cc, stdout.rows || 24, null);
        const region = lay.tooSmall ? null : lay.panels.cmd;
        const left0 = lay.tooSmall ? 0 : (lay.panels.files?.width ?? 0);
        const mx = Number(m[2]), my = Number(m[3]), mb = Number(m[1]);
        if (tabs.pair && region && !cur.store.get().palette.open && !cur.store.get().zoom && mx - 1 >= left0 && mx - 1 < left0 + region.width && my >= 2 && my <= (stdout.rows || 24) - 1) {
          // two panes side by side: a click picks a pane, the wheel scrolls it, a program gets its own mouse
          const half = Math.floor(region.width / 2);
          const pane = mx - 1 - left0 < half ? 0 : 1;
          const target = tabs.pair[pane];
          const paneLeft = left0 + (pane === 0 ? 0 : half);
          if (mb === 0 && m[4] === 'M') tabs.go(tabs.sessions.indexOf(target));
          if (target.controller.app) void target.controller.mouse(mx - paneLeft, my, mb, m[4] === 'm');
          else if (mb === 64) target.controller.scrollBy(3);
          else if (mb === 65) target.controller.scrollBy(-3);
          continue;
        }
        void controller.mouse(Number(m[2]), Number(m[3]), Number(m[1]), m[4] === 'm');
      }
    };
    raw?.on('input', onRaw);
    return () => void raw?.removeListener('input', onRaw);
  }, [raw, controller, tabs]);

  useInput((input, key) => {
    if (isMouseReport(input)) return; // a mouse report, handled above
    // Ink drops the ESC of a function key sequence and sets meta, so rebuild it
    const ev: KeyEvent = {
      input, upArrow: key.upArrow, downArrow: key.downArrow, leftArrow: key.leftArrow, rightArrow: key.rightArrow,
      pageUp: key.pageUp, pageDown: key.pageDown, return: key.return, escape: key.escape, tab: key.tab,
      shift: key.shift, ctrl: key.ctrl, meta: key.meta,
      // Ink reports the Backspace key as "delete". Forward delete is rare, so both erase backwards.
      backspace: key.backspace || key.delete,
    };
    handleKey(controller, store.get(), ev);
  });

  const p = paletteFor(s.theme);
  const { cols, rows } = size;
  const layout = computeLayout(cols, rows, s.zoom);
  if (layout.tooSmall) {
    return <Text>myshell needs at least 40 columns and 10 rows. Make the window bigger.</Text>;
  }
  const g = layout.panels;
  const blocks: Record<string, ReactElement | null> = {};
  const mk = (name: 'cmd' | 'files' | 'procs' | 'cron' | 'git' | 'env', title: string, hint: string, build: (w: number, h: number, f: boolean) => Row[]) => {
    const box = g[name];
    if (!box) return null;
    const f = s.focus === name;
    const inner = build(box.width - 2, box.height - 2, f);
    const shown = s.help && name === 'cmd' ? helpRows(s, p, box.width - 2, box.height - 2) : inner;
    return <RowsView key={name} width={box.width} rows={frame(shown, box.width, box.height, s.help && name === 'cmd' ? 'Keys' : title, f, p, hint)} />;
  };
  blocks.cmd = mk('cmd', 'Commands', s.running ? 'running' : '', (w, h, f) => commandRows(s, controller, p, w, h, f, tick));
  blocks.files = mk('files', 'Files', s.files.hidden ? 'hidden shown' : '', (w, h, f) => fileRows(s, p, w, h, f));
  blocks.procs = mk('procs', 'Processes', `sort ${s.procs.sort}`, (w, h, f) => procRows(s, controller, p, w, h, f));
  blocks.git = mk('git', 'Git', 'Esc back', (w, h, f) => gitRows(s, p, w, h, f));
  blocks.env = mk('env', 'Aliases and variables', 'Esc back', (w, h, f) => envRows(s, controller, p, w, h, f));
  blocks.cron = mk('cron', 'Schedule', '', (w, h, f) => schedRows(s, controller, p, w, h, f));

  const right = g.procs && g.cron && !s.zoom;
  const app = controller.app;
  const bar = (row: Row): Row => fitRow(row, cols, { t: ' ', bg: p.appBg });
  return (
    <Box flexDirection="column" width={cols} height={rows}>
      <RowView row={bar(header(s, p, cols, { labels: tabs.sessions.map((_, i) => tabs.labelOf(i)), active: tabs.active, widths: tabs.sessions.map((_, i) => tabs.widthOf(i)), hover: tabs.hover }))} />
      <Box flexDirection="row" width={cols} height={rows - 2}>
        {app && !tabs.pair ? (
          <RowsView width={cols} rows={frame(app.rows(p, cols - 2, rows - 4), cols, rows - 2, app.title(), true, p, app.hint())} />
        ) : s.palette.open ? (
          <RowsView width={cols} rows={frame(paletteRows(s, p, cols - 2, rows - 4), cols, rows - 2, s.palette.mode === 'history' ? 'History' : s.palette.mode === 'theme' ? 'Theme' : 'Search', true, p, 'Enter use  Esc close')} />
        ) : s.zoom ? blocks[s.zoom] : tabs.pair ? (
          <>
            {blocks.files}
            <Box flexDirection="row">
              {tabs.pair.map((sess, k) => {
                const total = g.cmd?.width ?? cols;
                const w = k === 0 ? Math.floor(total / 2) : total - Math.floor(total / 2);
                const idx = tabs.sessions.indexOf(sess);
                const st = sess.store.get();
                const on = sess === tabs.current();
                const sp = paletteFor(st.theme);
                const pa = sess.controller.app;
                const body = pa ? pa.rows(sp, w - 2, rows - 4) : commandRows(st, sess.controller, sp, w - 2, rows - 4, on, tick);
                const title = pa ? `${idx + 1} ${pa.title()}` : `${idx + 1} ${tabs.labelOf(idx)}`;
                return <RowsView key={k} width={w} rows={frame(body, w, rows - 2, title, on, p, pa ? pa.hint() : st.running ? 'running' : '')} />;
              })}
            </Box>
            {right ? <Box flexDirection="column">{blocks.procs}{blocks.cron}</Box> : null}
          </>
        ) : (
          <>
            {blocks.files}
            {blocks.cmd}
            {right ? <Box flexDirection="column">{blocks.procs}{blocks.cron}</Box> : null}
          </>
        )}
      </Box>
      <RowView row={bar(app ? appFooter(s, p, cols, app.keys()) : footer(s, p, cols))} />
    </Box>
  );
}
