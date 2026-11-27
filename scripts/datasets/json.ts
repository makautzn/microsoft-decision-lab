import type { DatasetManifest, DatasetRecord } from '@shared/index';

const PRINT_WIDTH = 100;
const INDENT = '  ';

/** One flat JSON object per line, LF newlines, trailing newline, key order as given. */
export function serializeJsonl(records: readonly DatasetRecord[]): string {
  return records.map((record) => `${JSON.stringify(record)}\n`).join('');
}

const isPrimitive = (value: unknown): boolean => typeof value !== 'object' || value === null;

function render(value: unknown, level: number, prefixWidth: number, trailing: number): string {
  if (isPrimitive(value)) return JSON.stringify(value);
  const pad = INDENT.repeat(level + 1);
  const close = INDENT.repeat(level);

  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    if (value.every(isPrimitive)) {
      const flat = `[${value.map((item) => JSON.stringify(item)).join(', ')}]`;
      if (prefixWidth + flat.length + trailing <= PRINT_WIDTH) return flat;
      return `[\n${value.map((item) => pad + JSON.stringify(item)).join(',\n')}\n${close}]`;
    }
    const items = value.map((item, index) =>
      pad.concat(render(item, level + 1, pad.length, index < value.length - 1 ? 1 : 0)),
    );
    return `[\n${items.join(',\n')}\n${close}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return '{}';
  const lines = entries.map(([key, entry], index) => {
    const head = `${pad}${JSON.stringify(key)}: `;
    return head + render(entry, level + 1, head.length, index < entries.length - 1 ? 1 : 0);
  });
  return `{\n${lines.join(',\n')}\n${close}}`;
}

/** Pretty-printed exactly the way Prettier formats .json files, so `prettier --check` stays green. */
export function serializeManifest(manifest: DatasetManifest): string {
  return `${render(manifest, 0, 0, 0)}\n`;
}
