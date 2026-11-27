import type { Rng } from '@shared/index';
import type { Lang } from './common';

export type Vars = Readonly<Record<string, string | number>>;

/** Replaces {name} placeholders; an unknown name is a bug in a phrase bank, so it throws. */
export function fill(template: string, vars: Vars): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => {
    const value = vars[key];
    if (value === undefined) throw new Error(`Unknown placeholder {${key}} in "${template}"`);
    return String(value);
  });
}

export const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** 12345 -> "12,345" (en) or "12.345" (de), without relying on the runtime locale. */
export function formatInt(value: number, lang: Lang = 'en'): string {
  const digits = String(Math.round(Math.abs(value)));
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'de' ? '.' : ',');
  return value < 0 ? `-${grouped}` : grouped;
}

export const formatUsd = (value: number, lang: Lang = 'en'): string =>
  lang === 'de' ? `${formatInt(value, lang)} USD` : `USD ${formatInt(value, lang)}`;

export interface CueBank {
  readonly en: readonly string[];
  readonly de?: readonly string[];
}

export type CueBanks<C extends string> = Readonly<Record<C, CueBank>>;

const PREFIXES: Record<Lang, readonly string[]> = {
  en: ['Note: ', 'Also: ', 'FYI: ', 'Agent note: ', 'Remark: '],
  de: ['Hinweis: ', 'Zusatz: ', 'Notiz: ', 'Vermerk: '],
};

const DEFAULT_LENGTHS: readonly (readonly [number, number])[] = [
  [1, 28],
  [2, 46],
  [3, 26],
];

export interface ComposeOptions<C extends string> {
  vars: Vars;
  /** Used when no cue produced a sentence, and to pad short notes. */
  filler: C;
  /** The first `keep` cues are never dropped. */
  keep?: number;
  lengths?: readonly (readonly [number, number])[];
  /** Orders the sentences by this rank instead of shuffling them. */
  sortBy?: (cue: C) => number;
  /** Skips the occasional "Note:" style prefixes. */
  plain?: boolean;
}

export function phrase<C extends string>(
  rng: Rng,
  banks: CueBanks<C>,
  cue: C,
  lang: Lang,
  vars: Vars,
): string | undefined {
  const bank = lang === 'de' ? banks[cue].de : banks[cue].en;
  if (!bank || bank.length === 0) return undefined;
  return fill(rng.pick(bank), vars);
}

/** Turns an ordered list of cues (most telling first) into 1-3 sentences of free text. */
export function composeNotes<C extends string>(
  rng: Rng,
  banks: CueBanks<C>,
  lang: Lang,
  cues: readonly C[],
  options: ComposeOptions<C>,
): string {
  const keep = options.keep ?? 0;
  const target = Math.max(rng.weighted(options.lengths ?? DEFAULT_LENGTHS), keep);
  const parts: { cue: C; text: string }[] = [];
  for (const cue of cues.slice(0, target)) {
    const text = phrase(rng, banks, cue, lang, options.vars);
    if (text) parts.push({ cue, text });
  }
  if (parts.length === 0 || (parts.length < target && rng.chance(0.4))) {
    const text = phrase(rng, banks, options.filler, lang, options.vars);
    if (text && !parts.some((part) => part.cue === options.filler || part.text === text)) {
      parts.push({ cue: options.filler, text });
    }
  }
  if (parts.length === 0) throw new Error('A note needs at least one sentence');
  const { sortBy } = options;
  const arranged = sortBy
    ? [...parts].sort((a, b) => sortBy(a.cue) - sortBy(b.cue))
    : rng.shuffle(parts);
  return arranged
    .map((part, index) =>
      !options.plain && rng.chance(index === 0 ? 0.08 : 0.14)
        ? `${rng.pick(PREFIXES[lang])}${part.text}`
        : part.text,
    )
    .join(' ');
}
