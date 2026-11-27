import type { Rng } from '@shared/index';
import { rollCues, type CueRoll, type Difficulty, type Lang } from './common';
import { composeNotes, type CueBanks, type Vars } from './text';

/** Cues that may fire for one archetype and difficulty, strongest first. */
export interface GenericPlan<C extends string> {
  rolls: readonly CueRoll<C>[];
  /** Number of leading cues that are always kept when the note is shortened. */
  keep?: number;
  lengths?: readonly (readonly [number, number])[];
}

export type GenericPlanSet<C extends string> = Partial<Record<Difficulty, GenericPlan<C>>>;

const FALLBACK: Record<Difficulty, readonly Difficulty[]> = {
  easy: ['easy', 'medium', 'hard'],
  medium: ['medium', 'easy', 'hard'],
  hard: ['hard', 'medium', 'easy'],
};

export function planOf<C extends string>(
  set: GenericPlanSet<C>,
  difficulty: Difficulty,
): GenericPlan<C> {
  for (const level of FALLBACK[difficulty]) {
    const plan = set[level];
    if (plan) return plan;
  }
  throw new Error('Empty plan set');
}

export interface WriteOptions<C extends string> {
  vars: Vars;
  filler: C;
  /** A cue is skipped when the structured fields next to the text contradict it. */
  allowed?: (cue: C) => boolean;
  /** Sentence order (earlier first) for texts that should read like a message instead of a shuffled note. */
  rank?: (cue: C) => number;
}

/** Rolls the plan's cues and writes them up as one short free-text note. */
export function writeFromPlan<C extends string>(
  rng: Rng,
  banks: CueBanks<C>,
  lang: Lang,
  plan: GenericPlan<C>,
  options: WriteOptions<C>,
): string {
  const fired = rollCues(rng, plan.rolls).filter(options.allowed ?? (() => true));
  return composeFired(rng, banks, lang, plan, options, fired);
}

/** Like writeFromPlan, but returns nothing when no cue fired (for fields that are often left blank). */
export function writeOptional<C extends string>(
  rng: Rng,
  banks: CueBanks<C>,
  lang: Lang,
  plan: GenericPlan<C>,
  options: WriteOptions<C>,
): string | undefined {
  const fired = rollCues(rng, plan.rolls).filter(options.allowed ?? (() => true));
  return fired.length === 0 ? undefined : composeFired(rng, banks, lang, plan, options, fired);
}

function composeFired<C extends string>(
  rng: Rng,
  banks: CueBanks<C>,
  lang: Lang,
  plan: GenericPlan<C>,
  options: WriteOptions<C>,
  fired: C[],
): string {
  const keep = Math.min(plan.keep ?? 1, fired.length);
  const ordered = [...fired.slice(0, keep), ...rng.shuffle(fired.slice(keep))];
  const { rank } = options;
  return composeNotes(rng, banks, lang, ordered, {
    vars: options.vars,
    filler: options.filler,
    keep,
    ...(plan.lengths ? { lengths: plan.lengths } : {}),
    ...(rank ? { sortBy: rank, plain: true } : {}),
  });
}
