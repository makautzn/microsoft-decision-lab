export interface InlinePart {
  kind: 'text' | 'code';
  text: string;
}

/** Returns the id from the `topic` parameter when it names a known entry; anything else is ignored. */
export function resolveTopic(
  param: string | null | undefined,
  entries: readonly { id: string }[],
): string | null {
  const wanted = (param ?? '').trim();
  if (wanted === '') return null;
  return entries.some((entry) => entry.id === wanted) ? wanted : null;
}

/** Splits text on `backtick` spans so commands inside prose can be set in a monospace face. */
export function splitInlineCode(text: string): InlinePart[] {
  const parts: InlinePart[] = [];
  let cursor = 0;
  for (const match of text.matchAll(/`([^`\n]+)`/g)) {
    const start = match.index ?? 0;
    if (start > cursor) parts.push({ kind: 'text', text: text.slice(cursor, start) });
    parts.push({ kind: 'code', text: match[1] ?? '' });
    cursor = start + match[0].length;
  }
  if (cursor < text.length) parts.push({ kind: 'text', text: text.slice(cursor) });
  return parts;
}
