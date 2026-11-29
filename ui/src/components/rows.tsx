import { Box, Text } from 'ink';
import type { ReactElement } from 'react';
import type { Palette } from '../theme.js';
import { cells, fitRow, type Row, type Seg } from '../text.js';

/** Draw one row of segments. */
export function RowView({ row }: { row: Row }): ReactElement {
  return (
    <Text wrap="truncate">
      {row.map((s, i) => (
        <Text key={i} color={s.c} backgroundColor={s.bg} bold={s.b} underline={s.u} inverse={s.i}>
          {s.t}
        </Text>
      ))}
    </Text>
  );
}

export function RowsView({ rows, width }: { rows: Row[]; width: number }): ReactElement {
  return (
    <Box flexDirection="column" width={width}>
      {rows.map((r, i) => (
        <RowView key={i} row={r} />
      ))}
    </Box>
  );
}

/** Wrap inner rows in a rounded frame with a title. The frame brightens when the panel has focus. */
export function frame(inner: Row[], width: number, height: number, title: string, focused: boolean, p: Palette, hint = ''): Row[] {
  const bc = focused ? p.accent : p.border;
  const edge = (t: string): Seg => ({ t, c: bc, bg: p.panelBg });
  const iw = Math.max(1, width - 2);
  const ih = Math.max(1, height - 2);
  const label = ` ${title} `;
  const tail = hint ? ` ${hint} ` : '';
  const dashes = Math.max(0, iw - 1 - cells(label) - cells(tail));
  const top: Row = [
    edge('╭─'),
    { t: label, c: focused ? p.accent : p.muted, bg: p.panelBg, b: focused },
    edge('─'.repeat(Math.max(0, dashes - 1))),
    { t: tail, c: p.muted, bg: p.panelBg },
    edge('╮'),
  ];
  const rows: Row[] = [fitRow(top, width, edge(' '))];
  const fill: Seg = { t: ' ', bg: p.panelBg };
  for (let i = 0; i < ih; i++) {
    rows.push([edge('│'), ...fitRow(inner[i] ?? [], iw, fill), edge('│')]);
  }
  rows.push([edge('╰' + '─'.repeat(iw) + '╯')]);
  return rows;
}
