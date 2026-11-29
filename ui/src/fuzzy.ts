/** Score how well a query matches a text. Higher is better, null means no match.
 *  Letters must appear in order. Matches at word starts and in a row score more. */
export function fuzzyScore(query: string, text: string): number | null {
  if (!query) return 0;
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  let score = 0;
  let at = 0;
  let prev = -2;
  for (const ch of q) {
    const i = t.indexOf(ch, at);
    if (i < 0) return null;
    score += 1;
    if (i === prev + 1) score += 3;
    if (i === 0 || ' /\\-_.'.includes(t[i - 1] as string)) score += 2;
    prev = i;
    at = i + 1;
  }
  return score - t.length * 0.01;
}

export function rank<T>(items: T[], query: string, text: (item: T) => string, limit = 200): T[] {
  if (!query) return items.slice(0, limit);
  const scored: Array<[number, T]> = [];
  for (const it of items) {
    const s = fuzzyScore(query, text(it));
    if (s !== null) scored.push([s, it]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  return scored.slice(0, limit).map((x) => x[1]);
}
