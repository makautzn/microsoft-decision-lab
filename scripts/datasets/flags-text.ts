import type { Rng } from '@shared/index';
import type { Difficulty } from './common';
import { CONTEXT_PHRASES, FLAG_PHRASES } from './flags-cues';
import {
  ABSENCE_PHRASES,
  NEUTRAL_PHRASES,
  UNVERIFIED_PHRASES,
  VERIFIED_PHRASES,
} from './flags-cues-support';
import type { FlagCase } from './flags-draft';
import { RED_FLAGS, type FlagArchetype, type RedFlag } from './flags-model';
import { capitalize, fill, formatUsd, type Vars } from './text';
import { goodsName } from './vocab';

/** Leaves room for the optional lead-ins and stays well under the 700 character note limit. */
const MAX_LENGTH = 600;

const LEAD_INS = ['Also, ', 'Additionally, ', 'Separately, ', 'Worth noting: '];

type ByDifficulty = readonly [easy: number, medium: number, hard: number];

interface Assurance {
  verified: ByDifficulty;
  unverified: ByDifficulty;
}

/** Chance that a case carries verifying context (legitimate-leaning) or an uncheckable assurance (suspicious-leaning). */
const ASSURANCE: Record<FlagArchetype, Assurance> = {
  routine_no_flags: { verified: [0.25, 0.3, 0.3], unverified: [0.03, 0.05, 0.05] },
  benign_one_flag: { verified: [0.3, 0.4, 0.8], unverified: [0.06, 0.08, 0.05] },
  benign_two_flags: { verified: [0.4, 0.45, 0.85], unverified: [0.08, 0.1, 0.05] },
  benign_three_flags: { verified: [0.5, 0.6, 0.9], unverified: [0.08, 0.1, 0.05] },
  coordinated_three_flags: { verified: [0.03, 0.08, 0.35], unverified: [0.3, 0.4, 0.5] },
  paired_two_flags: { verified: [0.05, 0.1, 0.3], unverified: [0.3, 0.35, 0.45] },
  lone_flag: { verified: [0.08, 0.12, 0.45], unverified: [0.25, 0.3, 0.4] },
  no_visible_flag: { verified: [0.2, 0.25, 0.25], unverified: [0.35, 0.4, 0.45] },
};

const LEVEL: Record<Difficulty, 0 | 1 | 2> = { easy: 0, medium: 1, hard: 2 };

/** A reassurance about an absent flag is only written when the structured features agree with it. */
const ABSENCE_ALLOWED: Record<RedFlag, (flagCase: FlagCase) => boolean> = {
  new_account: (flagCase) => flagCase.ageDays >= 180,
  address_mismatch: (flagCase) => flagCase.addressMatch,
  urgent_pressure: (flagCase) =>
    flagCase.serviceLevel === 'economy' || flagCase.serviceLevel === 'standard',
  third_party_pickup: () => true,
  payment_inconsistency: (flagCase) =>
    flagCase.paymentMethod !== 'new_card' && flagCase.paymentMethod !== 'digital_wallet',
  unusual_routing: (flagCase) => flagCase.routingStops <= 1,
};

const ageText = (days: number): string =>
  days < 14 ? `${days} days` : `${Math.round(days / 7)} weeks`;

function caseVars(flagCase: FlagCase): Vars {
  const service = flagCase.serviceLevel === 'same_day' ? 'same-day' : flagCase.serviceLevel;
  const stops = flagCase.routingStops;
  return {
    company: flagCase.company,
    goods: goodsName(flagCase.goods.id, 'en'),
    value: formatUsd(flagCase.valueUsd),
    service,
    Service: capitalize(service),
    ageText: ageText(flagCase.ageDays),
    stopsText: stops >= 2 ? `${stops} intermediate stops` : 'an extra intermediate stop',
  };
}

function absenceCount(rng: Rng, flagCase: FlagCase): number {
  if (flagCase.archetype === 'no_visible_flag') {
    return rng.weighted([
      [2, 40],
      [3, 60],
    ]);
  }
  if (flagCase.difficulty === 'hard') {
    return rng.weighted(
      flagCase.fraud
        ? [
            [1, 40],
            [2, 60],
          ]
        : [
            [0, 55],
            [1, 45],
          ],
    );
  }
  return rng.weighted([
    [0, 20],
    [1, 45],
    [2, 35],
  ]);
}

interface Sentence {
  text: string;
  leadable: boolean;
}

const lowerFirst = (text: string): string =>
  /^(?:[A-Z][a-z]|A )/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;

/** The free-text case summary, written from the latent flags (every flag sentence is always kept). */
export function writeCaseSummary(rng: Rng, flagCase: FlagCase): string {
  const vars = caseVars(flagCase);
  const level = LEVEL[flagCase.difficulty];
  const assurance = ASSURANCE[flagCase.archetype];
  const say = (bank: readonly string[]): string => fill(rng.pick(bank), vars);

  const core: Sentence[] = flagCase.flags.map((flag) => ({
    text: say(FLAG_PHRASES[flag]),
    leadable: true,
  }));

  // Lowest priority last: trimming drops the filler first and the assurance last.
  let extras: Sentence[] = [];
  const roll = rng.next();
  const verifiedChance = assurance.verified[level];
  if (roll < verifiedChance) extras.push({ text: say(VERIFIED_PHRASES), leadable: true });
  else if (roll < verifiedChance + assurance.unverified[level]) {
    extras.push({ text: say(UNVERIFIED_PHRASES), leadable: true });
  }
  const eligible = RED_FLAGS.filter(
    (flag) => !flagCase.flags.includes(flag) && ABSENCE_ALLOWED[flag](flagCase),
  );
  for (const flag of rng.shuffle(eligible).slice(0, absenceCount(rng, flagCase))) {
    extras.push({ text: say(ABSENCE_PHRASES[flag]), leadable: true });
  }
  if (rng.chance(0.2)) extras.push({ text: say(NEUTRAL_PHRASES), leadable: false });

  const withContext = core.length === 0 || rng.chance(0.78);
  const contextAtEnd = core.length > 0 && rng.chance(0.2);
  const context: Sentence | undefined = withContext
    ? { text: say(CONTEXT_PHRASES), leadable: false }
    : undefined;
  const length = (): number =>
    [...core, ...extras, ...(context ? [context] : [])].reduce(
      (sum, sentence) => sum + sentence.text.length + 1,
      0,
    );
  while (extras.length > 0 && length() > MAX_LENGTH) extras = extras.slice(0, -1);

  const body = rng.shuffle([...core, ...extras]);
  const ordered = !context ? body : contextAtEnd ? [...body, context] : [context, ...body];
  return ordered
    .map((sentence, index) =>
      index > 0 && sentence.leadable && rng.chance(0.1)
        ? `${rng.pick(LEAD_INS)}${lowerFirst(sentence.text)}`
        : sentence.text,
    )
    .join(' ');
}
