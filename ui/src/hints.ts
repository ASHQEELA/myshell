import type { State } from './store.js';

/** Pip's tip for what you are typing right now. An empty string means no tip. */
export function pipHint(s: State): string {
  const t = s.input;
  const word = t.trimStart().split(/\s+/)[0] ?? '';
  const quotes = (t.match(/"/g) ?? []).length;
  const single = (t.match(/'/g) ?? []).length;
  if (quotes % 2 === 1 || single % 2 === 1) return 'A quote is still open. Close it with the same mark.';
  if (s.running) return 'The command is running. Type a line to answer it. Ctrl+C stops it.';
  if (!t) {
    if (s.status !== 0 && s.log.some((e) => e.kind === 'cmd')) return 'The last command failed. Ctrl+R finds an earlier one.';
    if (s.history.length === 0) return 'New here? Type guide to learn with examples.';
    return '';
  }
  if (/\|\s*$/.test(t)) return 'After a pipe, type the command that reads the output.';
  if (t.includes(' | ')) return 'A pipe sends the output on the left to the command on the right.';
  if (t.includes(' >> ')) return '>> adds to the end of a file.';
  if (t.includes(' > ')) return '> writes the output to a file and replaces it.';
  switch (word) {
    case 'cd': return 'Tab completes folder names. cd .. goes up. cd - goes back.';
    case 'ls': return 'ls -l shows sizes and dates. ls -a shows hidden files.';
    case 'rm': return 'rm deletes for good. Check the name first.';
    case 'git': return 'Ctrl+B shows changes, stages files and shows the diff.';
    case 'kill': return 'Ctrl+P opens the processes. Press x to stop the selected one.';
    case 'cron': case 'at': return 'Ctrl+T shows the schedule.';
    case 'alias': case 'export': return 'Ctrl+O lists your aliases and variables.';
    case 'grep': return 'grep -i ignores case. grep -r searches folders.';
    case 'echo': return 'Put the text in quotes to keep spaces and symbols as they are.';
    case 'theme': return 'Ctrl+K, then Pick a theme, shows colors before you choose.';
    default: return '';
  }
}
