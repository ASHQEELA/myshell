import type { PaletteItem } from './store.js';

/** The actions listed first in the Ctrl+K palette: [label, action id]. */
const ACTIONS: Array<[string, string]> = [
  ['Go to files', 'files'], ['Go to processes', 'procs'], ['Go to schedule', 'cron'], ['Go to git', 'git'], ['Aliases and variables', 'env'],
  ['Show the keys', 'help'], ['Clear the output', 'clear'], ['Search the output', 'find'], ['Copy the last output', 'copy'],
  ['Pick a theme', 'themes'], ['Run the last command again', 'rerun'], ['Mouse on or off', 'mouse'], ['New tab', 'tab-new'], ['Next tab', 'tab-next'], ['Previous tab', 'tab-prev'], ['Make the tab wider', 'tab-wider'], ['Make the tab narrower', 'tab-narrower'], ['Fit the tab to its name', 'tab-fit'], ['Split the view or close the split', 'tab-split'], ['Rename the tab', 'tab-rename'], ['Close this tab', 'quit'], ['Quit myshell', 'quit-all'],
];

export const PALETTE_ACTIONS: PaletteItem[] = ACTIONS.map(([label, value]) => ({ kind: 'action' as const, label, value, hint: 'action' }));

/** The tab menu: [label, action id]. */
export const TAB_MENU: Array<[string, string]> = [
  ['Make the tab wider', 'tab-wider'], ['Make the tab narrower', 'tab-narrower'], ['Fit the tab to its name', 'tab-fit'],
  ['Split the view or close the split', 'tab-split'], ['Rename the tab', 'tab-rename'], ['Reset every tab width', 'tab-reset'], ['Move the tab left', 'tab-left'], ['Move the tab right', 'tab-right'],
  ['New tab', 'tab-new'], ['Close this tab', 'quit'], ['Close the other tabs', 'tab-others'],
];
