import type { PanelName } from './store.js';

export const MIN_COLS = 40;
export const MIN_ROWS = 10;
export const WIDE = 132;   // columns that show all four panels
export const MEDIUM = 96;  // columns that show the right-hand panels
export const FILES_W = 30;
export const RIGHT_W = 42;

export function visibleNormally(name: PanelName, cols: number): boolean {
  if (name === 'cmd') return true;
  if (name === 'git' || name === 'env') return false; // the git view always takes the whole screen
  if (name === 'files') return cols >= WIDE;
  return cols >= MEDIUM;
}

export interface Box {
  width: number;
  height: number;
}

export interface Layout {
  tooSmall: boolean;
  panels: Partial<Record<PanelName, Box>>;
}

export function computeLayout(cols: number, rows: number, zoom: PanelName | null): Layout {
  const body = Math.max(3, rows - 2); // the header and the footer take one row each
  if (cols < MIN_COLS || rows < MIN_ROWS) return { tooSmall: true, panels: {} };
  if (zoom) return { tooSmall: false, panels: { [zoom]: { width: cols, height: body } } };
  const files = visibleNormally('files', cols);
  const right = visibleNormally('procs', cols);
  const cmdW = cols - (files ? FILES_W : 0) - (right ? RIGHT_W : 0);
  const panels: Layout['panels'] = { cmd: { width: cmdW, height: body } };
  if (files) panels.files = { width: FILES_W, height: body };
  if (right) {
    const top = Math.ceil(body * 0.62);
    panels.procs = { width: RIGHT_W, height: top };
    panels.cron = { width: RIGHT_W, height: body - top };
  }
  return { tooSmall: false, panels };
}

export interface Hit {
  name: PanelName;
  /** Row inside the frame, counted from 0 at the first line under the title. -1 is the title line. */
  row: number;
  col: number;
}

/** Which panel is under a mouse position. x and y count from 1, as the terminal reports them. */
export function panelAt(cols: number, rows: number, zoom: PanelName | null, x: number, y: number): Hit | null {
  const layout = computeLayout(cols, rows, zoom);
  if (layout.tooSmall || y < 2 || y > rows - 1) return null;
  const by = y - 2;
  const at = (name: PanelName, left: number, top: number): Hit | null => {
    const box = layout.panels[name];
    if (!box || x - 1 < left || x - 1 >= left + box.width || by < top || by >= top + box.height) return null;
    return { name, row: by - top - 1, col: x - 1 - left - 1 };
  };
  if (zoom) return at(zoom, 0, 0);
  const files = layout.panels.files;
  const cmd = layout.panels.cmd;
  const right = layout.panels.procs;
  const fw = files ? files.width : 0;
  const cw = cmd ? cmd.width : 0;
  return at('files', 0, 0) ?? at('cmd', fw, 0) ?? (right ? at('procs', fw + cw, 0) ?? at('cron', fw + cw, right.height) : null);
}
