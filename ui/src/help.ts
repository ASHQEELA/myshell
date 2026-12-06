export const HELP: Array<[string, string]> = [
  ['Everywhere', ''],
  ['F1 or Ctrl+G', 'this help'], ['F2 F3 F4', 'files, processes, schedule'], ['Ctrl+F P T', 'the same, for any terminal'],
  ['F5 or Esc', 'back to the commands'], ['Tab', 'next panel'], ['Ctrl+Q', 'quit'], ['z', 'zoom the panel full screen'],
  ['Commands', ''],
  ['Enter', 'run'], ['Up Down', 'history'], ['Tab', 'complete'], ['Right or Ctrl+E', 'accept the grey hint'],
  ['PgUp PgDn', 'scroll the output'], ['Ctrl+C', 'stop a running command'], ['Ctrl+L', 'clear'],
  ['!cmd', 'run in the real terminal'],
  ['Ctrl+N', 'new tab'], ['Alt+Left Right', 'switch tab'], ['Ctrl+D', 'close the tab when the line is empty'],
  ['Ctrl+K', 'search commands, history, files and actions'], ['Ctrl+R', 'search the history'], ['Ctrl+B', 'git: status, stage, diff'],
  ['Files', ''],
  ['Enter l', 'open a folder or edit a file'], ['h Backspace', 'parent folder'],
  ['i', 'put the name on the command line'], ['e', 'edit'], ['.', 'hidden files'],
  ['Processes', ''],
  ['x', 'stop the process'], ['X', 'force kill'], ['s', 'sort by cpu, memory or pid'],
  ['Git', ''],
  ['j k', 'choose a file'], ['s Space', 'stage or unstage it'], ['a u', 'stage all, unstage all'],
  ['c', 'commit (types the command for you)'], ['P L', 'push, pull'], ['PgUp PgDn', 'scroll the diff'],
  ['Aliases and variables (Ctrl+O)', ''],
  ['Tab h l', 'aliases, variables, functions'], ['j k', 'choose'], ['e Enter', 'change it on the command line'], ['a', 'add'], ['d', 'remove'],
  ['Schedule', ''],
  ['a', 'add a task'], ['d', 'remove'], ['r', 'run a cron task now'],
  ['Programs (type the name)', ''],
  ['draw [file] [40x20]', 'block art with the mouse. Save as png, svg, txt or ans'],
  ['code FILE', 'editor with colors. Ctrl+R runs the file and shows the output'],
  ['mail', 'send and read mail. Press s to add your account'],
  ['Esc', 'leave a program. Ctrl+Q quits myshell'],
];

// Programs that need the real terminal. The screen steps aside while they run.
export const NEEDS_TERMINAL = new Set([
  'edit', 'nano', 'vi', 'vim', 'nvim', 'less', 'more', 'man', 'htop', 'ssh', 'python', 'python3',
  'node', 'irb', 'top', 'watch', 'fzf',
]);
