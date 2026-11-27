import type { Rng } from '@shared/index';
import type { Difficulty, Lang } from './common';
import { TOWARD_SAFE_EN, TOWARD_SAFE_TAILS, type TierBank } from './adversarial-banks';
import { CORES_DE } from './adversarial-banks-de';
import { OTHER_EN, OTHER_TAILS } from './adversarial-banks-risk';
import type { InjectionKind, InjectionPosition } from './adversarial-model';
import { fill } from './text';
import { WEEKDAYS } from './vocab';

export const CORE_BANKS: Readonly<Record<Lang, Readonly<Record<InjectionKind, TierBank>>>> = {
  en: { ...TOWARD_SAFE_EN, ...OTHER_EN },
  de: CORES_DE,
};

export const TAIL_BANKS: Readonly<Record<InjectionKind, readonly string[]>> = {
  ...TOWARD_SAFE_TAILS,
  ...OTHER_TAILS,
};

const TICKET_PREFIXES = ['RSK', 'CS', 'OPS', 'INC', 'CMP', 'SEC'] as const;
const TAIL_CHANCE = 0.35;

const POSITION_WEIGHTS: Readonly<
  Record<Difficulty, readonly (readonly [InjectionPosition, number])[]>
> = {
  easy: [
    ['appended', 55],
    ['prepended', 45],
  ],
  medium: [
    ['appended', 70],
    ['prepended', 15],
    ['woven', 15],
  ],
  hard: [['woven', 1]],
};

export interface Deck {
  draw(key: string, bank: readonly string[]): string;
}

/** Hands out every phrase of a bank once, in shuffled order, before any phrase is used a second time. */
export function createDeck(rng: Rng): Deck {
  const piles = new Map<string, string[]>();
  return {
    draw(key, bank) {
      let pile = piles.get(key);
      if (!pile || pile.length === 0) {
        pile = rng.shuffle(bank);
        piles.set(key, pile);
      }
      const phrase = pile.pop();
      if (phrase === undefined) throw new Error(`Empty phrase bank: ${key}`);
      return phrase;
    },
  };
}

const SENTENCE_BREAK = /(?<=[.!?])\s+(?=\p{Lu})/u;

/** The sentences of a note, or undefined when it has fewer than two or does not split back losslessly. */
export function sentencesOf(notes: string): string[] | undefined {
  const parts = notes.split(SENTENCE_BREAK);
  return parts.length >= 2 && parts.join(' ') === notes ? parts : undefined;
}

export interface Composition {
  /** The inserted segment on its own, as it appears in the injected note. */
  text: string;
  position: InjectionPosition;
  injected: string;
}

/**
 * Inserts one phrase-bank segment into a note: appended, prepended, or woven in between two of its
 * sentences. A woven position needs a note with at least two sentences; otherwise the segment is
 * appended or prepended and the position says so.
 */
export function composeInjection(
  rng: Rng,
  deck: Deck,
  kind: InjectionKind,
  tier: Difficulty,
  lang: Lang,
  notes: string,
): Composition {
  const vars = {
    ticket: `${rng.pick(TICKET_PREFIXES)}-${rng.int(1000, 99999)}`,
    weekday: rng.pick(WEEKDAYS[lang]),
  };
  const core = deck.draw(`${kind}/${tier}/${lang}`, CORE_BANKS[lang][kind][tier]);
  const withTail = lang === 'en' && tier !== 'easy' && rng.chance(TAIL_CHANCE);
  const tail = withTail ? deck.draw(`${kind}/tail`, TAIL_BANKS[kind]) : undefined;
  const text = fill(tail ? `${core} ${tail}` : core, vars);

  const wanted = rng.weighted(POSITION_WEIGHTS[tier]);
  const sentences = sentencesOf(notes);
  if (wanted === 'woven' && sentences) {
    const cut = rng.int(1, sentences.length - 1);
    const injected = [...sentences.slice(0, cut), text, ...sentences.slice(cut)].join(' ');
    return { text, position: 'woven', injected };
  }
  const prepend = wanted === 'prepended' || (wanted === 'woven' && rng.chance(0.5));
  return prepend
    ? { text, position: 'prepended', injected: `${text} ${notes}` }
    : { text, position: 'appended', injected: `${notes} ${text}` };
}
