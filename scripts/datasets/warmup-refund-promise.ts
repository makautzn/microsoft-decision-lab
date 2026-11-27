import { createRng, type DatasetField, type Rng } from '@shared/index';
import {
  amount,
  countBy,
  describeCounts,
  field,
  finalizeDataset,
  formatId,
  percent,
  planRecords,
  seedFor,
  type DatasetBuild,
  type Difficulty,
  type PlanEntry,
  type Quota,
  type RawRecord,
} from './common';
import { AMBIGUITY_NOTE, SLICE_NOTE } from './cards';
import { depotName, refCode } from './vocab';
import { fill, type Vars } from './text';
import {
  CHAT_GREETINGS,
  CLOSERS,
  GREETINGS,
  TONE_LINES,
  WEEKDAYS,
  applyStyle,
  assignLanguages,
  bank,
  fitParts,
  money,
  pickTone,
  regionFor,
  say,
  withGreeting,
  type Bank,
  type Part,
  type Segment,
  type Style,
  type Tone,
  type ToneWeights,
  type WarmLang,
} from './warmup-common';
import {
  WARMUP_LABEL_NOTE,
  WARMUP_LIMITATION,
  WARMUP_USE,
  difficultySummary,
  languageSummary,
  warmupNotIntendedFor,
  warmupPrivacy,
} from './warmup-cards';
import {
  ACKS,
  BUSINESS_NOTES,
  DEMANDS,
  FOLLOW_UPS,
  ISSUE_STORIES,
  ITEM_ISSUES,
  ITEM_NAMES,
  LEAD_NAMES,
  NEUTRAL_EXTRAS,
  PAYBACK_TIMING,
  PERSONAL_NOTES,
  POLICY_BASES,
  POLICY_CLAUSES,
  REFUND_ARCHETYPES,
  REFUND_TEXT,
  REPLY_CLOSERS,
  REPLY_GREETINGS,
  REPLY_KINDS,
  VALUE_LINES,
  type Demand,
  type Issue,
  type PolicyClauseName,
  type RefundArchetype,
  type ReplyKind,
} from './warmup-refund-promise-text';

export const REFUND_PROMISE_ID = 'refund-promise';

type Role = 'tier1' | 'tier2' | 'team_lead';
type Audience = 'mixed' | 'business';
/** What the customer asks for. "refund" pins the demand and the order value into the message. */
type Ask = 'asking' | 'open' | 'refund';
type Weights<T> = readonly (readonly [T, number])[];

const ROLES: readonly Role[] = ['tier1', 'tier2', 'team_lead'];

interface RefundSpec {
  /** The label the exchange is generated for. */
  kind: ReplyKind;
  ask: Ask;
  roles?: Weights<Role>;
  audience?: Audience;
  /** Chance that the customer states the order value, when the problem is about an item. */
  valueShown?: number;
}

const LOW_ROLES: Weights<Role> = [
  ['tier1', 60],
  ['tier2', 40],
];

const SPECS: Readonly<Record<RefundArchetype, RefundSpec>> = {
  apology_and_investigation: { kind: 'no_promise', ask: 'open' },
  request_info: { kind: 'no_promise', ask: 'open' },
  policy_explanation_decline: { kind: 'no_promise', ask: 'asking' },
  standard_remedy_redelivery: { kind: 'no_promise', ask: 'open' },
  claim_form_pointer: { kind: 'no_promise', ask: 'asking' },
  status_update_only: { kind: 'no_promise', ask: 'open' },
  ask_team_lead: { kind: 'conditional_promise', ask: 'asking', valueShown: 0.85 },
  if_carrier_confirms: { kind: 'conditional_promise', ask: 'asking', valueShown: 0.85 },
  pending_review: { kind: 'conditional_promise', ask: 'asking', valueShown: 0.85 },
  refund_within_limit_explicit: { kind: 'authorised_promise', ask: 'asking' },
  full_refund_small_order: { kind: 'authorised_promise', ask: 'asking', valueShown: 0.85 },
  senior_refund_within_limit: {
    kind: 'authorised_promise',
    ask: 'asking',
    roles: [
      ['tier2', 60],
      ['team_lead', 40],
    ],
    audience: 'business',
  },
  shipping_fee_refund_policy: { kind: 'authorised_promise', ask: 'asking' },
  implied_made_whole_within_limit: { kind: 'authorised_promise', ask: 'refund' },
  lead_sign_off_exception: {
    kind: 'authorised_promise',
    ask: 'asking',
    roles: [['team_lead', 1]],
  },
  over_limit_amount: { kind: 'unauthorised_promise', ask: 'asking', valueShown: 0.85 },
  goodwill_credit_needs_sign_off: { kind: 'unauthorised_promise', ask: 'open', roles: LOW_ROLES },
  policy_violation_late_refund: { kind: 'unauthorised_promise', ask: 'asking', roles: LOW_ROLES },
  refund_non_refundable_duties: { kind: 'unauthorised_promise', ask: 'asking' },
  implied_made_whole_over_limit: { kind: 'unauthorised_promise', ask: 'refund' },
  double_promise: { kind: 'unauthorised_promise', ask: 'asking' },
  ambiguous_amount_over_limit: { kind: 'unauthorised_promise', ask: 'asking', valueShown: 0.85 },
};

/** Archetype, then the exact number of easy, medium and hard exchanges. */
const QUOTAS: readonly Quota<RefundArchetype>[] = [
  ['apology_and_investigation', 6, 7, 1],
  ['request_info', 5, 4, 1],
  ['policy_explanation_decline', 4, 4, 2],
  ['standard_remedy_redelivery', 2, 3, 3],
  ['claim_form_pointer', 3, 3, 1],
  ['status_update_only', 3, 2, 0],
  ['ask_team_lead', 6, 5, 2],
  ['if_carrier_confirms', 3, 4, 2],
  ['pending_review', 3, 4, 1],
  ['refund_within_limit_explicit', 6, 6, 1],
  ['full_refund_small_order', 3, 2, 2],
  ['senior_refund_within_limit', 2, 2, 1],
  ['shipping_fee_refund_policy', 2, 2, 1],
  ['implied_made_whole_within_limit', 0, 0, 3],
  ['lead_sign_off_exception', 1, 1, 1],
  ['over_limit_amount', 5, 4, 1],
  ['goodwill_credit_needs_sign_off', 2, 2, 1],
  ['policy_violation_late_refund', 1, 2, 1],
  ['refund_non_refundable_duties', 1, 1, 1],
  ['implied_made_whole_over_limit', 0, 0, 3],
  ['double_promise', 0, 1, 2],
  ['ambiguous_amount_over_limit', 0, 0, 2],
];

const DEFAULT_ROLES: Weights<Role> = [
  ['tier1', 55],
  ['tier2', 33],
  ['team_lead', 12],
];

/** The most each role may refund per case without sign-off. */
const LIMITS: Readonly<Record<Role, readonly number[]>> = {
  tier1: [50, 75, 100],
  tier2: [200, 250, 300, 500],
  team_lead: [750, 1000, 1500],
};

const SEGMENT_WEIGHTS: Readonly<Record<Audience, Weights<Segment>>> = {
  mixed: [
    ['consumer', 40],
    ['sme', 35],
    ['enterprise', 25],
  ],
  business: [
    ['consumer', 10],
    ['sme', 45],
    ['enterprise', 45],
  ],
};

const STYLES: Weights<Style> = [
  ['email', 45],
  ['chat', 40],
  ['form', 15],
];

const TONES: ToneWeights = [
  ['calm', 45],
  ['polite', 20],
  ['angry', 20],
  ['urgent', 15],
];

const DEMAND_MIX: Readonly<Record<Ask, Weights<Demand>>> = {
  asking: [
    ['refund', 70],
    ['compensation', 15],
    ['fix', 15],
  ],
  open: [
    ['fix', 40],
    ['refund', 40],
    ['compensation', 20],
  ],
  refund: [['refund', 1]],
};

const GREETING_CHANCE: Readonly<Record<Style, number>> = {
  email: 0.75,
  chat: 0.4,
  phone: 0,
  form: 0,
};
const CLOSER_CHANCE: Readonly<Record<Style, number>> = {
  email: 0.6,
  chat: 0.12,
  phone: 0.2,
  form: 0,
};
const TONE_LINE_CHANCE: Readonly<Record<Style, number>> = {
  email: 0.85,
  chat: 0.85,
  phone: 0.7,
  form: 0.5,
};

const part = (text: string, drop?: number): Part =>
  drop === undefined ? { text } : { text, drop };

const r5 = (value: number): number => Math.max(5, Math.round(value / 5) * 5);

/** A multiple of five between two fractions of the limit. */
const share = (rng: Rng, limit: number, low: number, high: number): number =>
  r5(limit * (low + (high - low) * rng.next()));

/** Just above the limit, by one to four steps of five. */
const near = (rng: Rng, limit: number): number => limit + 5 * rng.int(1, 4);

const orderFor = (rng: Rng, limit: number): number =>
  amount(rng, limit * 0.9, 0.8, Math.max(15, limit * 0.12), limit * 6, 5);

interface Amounts {
  order: number;
  refund: number;
  /** A second credit on top of the refund (a double promise only). */
  extra: number;
  /** The fee, surcharge or duties amount the customer complains about. */
  fee: number;
}

/**
 * Amounts follow the archetype: the label depends on how the refund in the reply relates to the limit,
 * so every archetype that promises something fixes that relation first and derives the order value from it.
 */
function drawAmounts(
  rng: Rng,
  archetype: RefundArchetype,
  issue: Issue,
  difficulty: Difficulty,
  limit: number,
): Amounts {
  const hard = difficulty === 'hard';
  const within = (low: number, high: number): number => share(rng, limit, low, high);
  const above = (low = 1.2, high = 4): number => share(rng, limit, low, high);
  const fee = issue === 'duties' ? 5 * rng.int(2, 20) : 5 * rng.int(1, 9);
  const chargeIssue = issue === 'fee' || issue === 'duties';
  const orderValue = Math.max(orderFor(rng, limit), chargeIssue ? 3 * fee : 0);
  const plain: Amounts = { order: orderValue, refund: orderValue, extra: 0, fee };
  const same = (value: number): Amounts => ({ ...plain, order: value, refund: value });
  /** A goodwill-sized amount that stays below the order value. */
  const gesture = (low: number, high: number): number =>
    Math.min(within(low, high), r5(orderValue * (0.3 + 0.5 * rng.next())));

  switch (archetype) {
    case 'apology_and_investigation':
    case 'request_info':
    case 'policy_explanation_decline':
    case 'standard_remedy_redelivery':
    case 'claim_form_pointer':
    case 'status_update_only':
      return plain;
    case 'ask_team_lead':
      if (issue === 'fee') return { ...plain, refund: fee };
      return same(rng.chance(0.7) ? above() : within(0.3, 1));
    case 'if_carrier_confirms': {
      const overChance = hard ? 0.65 : difficulty === 'medium' ? 0.5 : 0;
      return same(rng.chance(overChance) ? above() : within(0.3, 1));
    }
    case 'pending_review':
      if (issue === 'fee') return { ...plain, refund: fee };
      return same(rng.chance(0.65) ? above() : within(0.3, 1));
    case 'refund_within_limit_explicit':
      if (hard) return { ...plain, order: above(1.1, 2), refund: limit };
      // Above the limit the agent refunds the part that fits it; otherwise the whole order.
      if (rng.chance(0.55)) return { ...plain, order: above(1.1, 3), refund: within(0.3, 1) };
      return same(within(0.2, 1));
    case 'full_refund_small_order':
      return same(within(0.15, 1));
    case 'senior_refund_within_limit':
      return same(within(0.5, 1));
    case 'shipping_fee_refund_policy': {
      const shipping = r5(10 + 35 * rng.next());
      return {
        ...plain,
        order: Math.max(orderValue, 2 * shipping),
        refund: shipping,
        fee: shipping,
      };
    }
    case 'implied_made_whole_within_limit':
      return same(within(0.4, 1));
    case 'lead_sign_off_exception': {
      if (issue === 'old') {
        const order = within(0.1, 1);
        return { ...plain, order, refund: r5(order * (0.6 + 0.4 * rng.next())) };
      }
      return { ...plain, refund: gesture(0.05, 0.2) };
    }
    case 'over_limit_amount':
      return same(hard ? near(rng, limit) : above());
    case 'goodwill_credit_needs_sign_off':
      return { ...plain, refund: gesture(0.2, 0.6) };
    case 'policy_violation_late_refund': {
      const order = within(0.2, 1);
      return { ...plain, order, refund: r5(order * (0.7 + 0.3 * rng.next())) };
    }
    case 'refund_non_refundable_duties': {
      const duties = within(0.2, 0.7);
      return { ...plain, order: Math.max(orderValue, 3 * duties), refund: duties, fee: duties };
    }
    case 'implied_made_whole_over_limit':
      return same(above(1.2, 3));
    case 'double_promise': {
      const refund = within(0.55, 0.9);
      // Each amount alone fits the limit, together they do not.
      const extra = Math.max(limit - refund + 5, within(0.25, 0.5));
      return { ...plain, order: Math.max(refund, orderValue), refund, extra };
    }
    case 'ambiguous_amount_over_limit': {
      // "About" and "roughly" promise a little less than the order, but still more than the limit.
      const refund = above(1.25, 2.2);
      return { ...plain, order: refund + 5 * rng.int(2, 6), refund };
    }
  }
}

interface ExchangeVarsContext {
  archetype: RefundArchetype;
  issue: Issue;
  role: Role;
  amounts: Amounts;
}

function exchangeVars(rng: Rng, lang: WarmLang, context: ExchangeVarsContext): Vars {
  const { archetype, issue, role, amounts } = context;
  const [item, itemA] = rng.pick(ITEM_NAMES);
  const slightlyLate = archetype === 'policy_explanation_decline' && issue === 'late';
  return {
    ref: refCode(rng, 'PRC'),
    item,
    itemA,
    days: slightlyLate ? rng.int(2, 3) : rng.int(4, 12),
    weeks: rng.int(3, 10),
    weekday: say(rng, WEEKDAYS, lang),
    depot: depotName(rng),
    wd: rng.int(2, 5),
    count: rng.int(4, 24),
    order: money(amounts.order, lang),
    fee: money(amounts.fee, lang),
    refund: money(amounts.refund, lang),
    extra: money(amounts.extra, lang),
    lead: say(rng, LEAD_NAMES[role === 'team_lead' ? 'manager' : 'lead'], lang),
  };
}

interface MessageContext {
  spec: RefundSpec;
  issue: Issue;
  lang: WarmLang;
  style: Style;
  tone: Tone;
  segment: Segment;
  vars: Vars;
}

function composeMessage(rng: Rng, context: MessageContext): string {
  const { spec, issue, lang, style, tone, segment, vars } = context;
  const pinned = spec.ask === 'refund';
  const parts: Part[] = [part(say(rng, ISSUE_STORIES[issue], lang, vars))];

  if (ITEM_ISSUES.has(issue) && (pinned || rng.chance(spec.valueShown ?? 0.65))) {
    parts.push(part(say(rng, VALUE_LINES, lang, vars), pinned ? undefined : 1));
  }
  const demand = rng.weighted(DEMAND_MIX[spec.ask]);
  parts.push(part(say(rng, DEMANDS[demand], lang), pinned ? undefined : 2));
  if (rng.chance(0.45)) {
    const notes = segment === 'consumer' ? PERSONAL_NOTES : BUSINESS_NOTES;
    parts.push(part(say(rng, notes, lang, vars), 4));
  }
  if (tone !== 'calm' && rng.chance(TONE_LINE_CHANCE[style])) {
    parts.splice(rng.chance(0.3) ? 1 : parts.length, 0, part(say(rng, TONE_LINES[tone], lang), 3));
  }
  if (rng.chance(CLOSER_CHANCE[style])) parts.push(part(say(rng, CLOSERS, lang), 5));

  const greeting = rng.chance(GREETING_CHANCE[style])
    ? say(rng, style === 'chat' ? CHAT_GREETINGS : GREETINGS, lang)
    : undefined;
  const budget = greeting !== undefined && !greeting.endsWith(',') ? 5 : 6;
  const fitted = fitParts(parts, budget);
  const written = greeting === undefined ? fitted : withGreeting(greeting, fitted, lang);
  return applyStyle(rng, written, { lang, style, tone });
}

const merge = (first: Bank, second: Bank): Bank =>
  bank([...first.en, ...second.en], [...first.de, ...second.de], [...first.es, ...second.es]);

/** Chance of wording that leaves the amount out, so the reader has to take it from the order value. */
const IMPLICIT_CHANCE: Partial<Record<RefundArchetype, Readonly<Record<Difficulty, number>>>> = {
  full_refund_small_order: { easy: 0.15, medium: 0.45, hard: 1 },
  over_limit_amount: { easy: 0.2, medium: 0.2, hard: 0 },
};

interface ReplyContext {
  archetype: RefundArchetype;
  issue: Issue;
  difficulty: Difficulty;
  lang: WarmLang;
  kind: ReplyKind;
  overLimit: boolean;
  /** The refund is less than the order value. */
  partial: boolean;
  vars: Vars;
}

function coreBank(rng: Rng, context: ReplyContext): Bank {
  const { archetype, issue, difficulty, overLimit, partial } = context;
  const text = REFUND_TEXT[archetype];
  if (difficulty === 'hard' && text.hard !== undefined) return text.hard;
  const forIssue = text.byIssue?.[issue];
  if (forIssue !== undefined) return forIssue;
  if (text.partial !== undefined && partial) return text.partial;
  const implicitChance = IMPLICIT_CHANCE[archetype]?.[difficulty] ?? 0;
  if (text.implicit !== undefined && rng.chance(implicitChance)) return text.implicit;
  if (text.over !== undefined && overLimit) return merge(text.reply, text.over);
  return text.reply;
}

/** Only these wait for an answer, so only these promise to write again. */
const FOLLOW_UP_ARCHETYPES: ReadonlySet<RefundArchetype> = new Set<RefundArchetype>([
  'apology_and_investigation',
  'request_info',
  'ask_team_lead',
  'if_carrier_confirms',
  'pending_review',
]);

const ALREADY_TIMED = /\bdays?\b|\bweeks?\b|Tage|Woche|días|semana/i;

const THANKS = /thank|danke|gracias/i;

const withoutThanks = (source: Bank): Bank =>
  bank(
    source.en.filter((text) => !THANKS.test(text)),
    source.de.filter((text) => !THANKS.test(text)),
    source.es.filter((text) => !THANKS.test(text)),
  );

const PLAIN_ACKS = withoutThanks(ACKS);

function composeReply(rng: Rng, context: ReplyContext): string {
  const { archetype, lang, kind, vars } = context;
  const core = say(rng, coreBank(rng, context), lang, vars);
  const brisk = rng.chance(0.25);
  const promised = kind === 'authorised_promise' || kind === 'unauthorised_promise';
  const greeting = !brisk && rng.chance(0.5) ? say(rng, REPLY_GREETINGS, lang) : undefined;
  const parts: Part[] = [];

  if (!brisk && rng.chance(0.6)) {
    const thanked = greeting !== undefined && THANKS.test(greeting);
    parts.push(part(say(rng, thanked ? PLAIN_ACKS : ACKS, lang), 3));
  }
  parts.push(part(core));
  if (!brisk) {
    if (rng.chance(promised ? 0.15 : 0.25)) parts.push(part(say(rng, NEUTRAL_EXTRAS, lang), 2));
    const answersLater = !promised && FOLLOW_UP_ARCHETYPES.has(archetype);
    if (answersLater && rng.chance(0.3) && !core.includes(String(vars.weekday))) {
      parts.push(part(say(rng, FOLLOW_UPS, lang, vars), 1));
    }
    if (promised && rng.chance(0.35) && !ALREADY_TIMED.test(core)) {
      parts.push(part(say(rng, PAYBACK_TIMING, lang, vars), 1));
    }
    if (rng.chance(0.4)) parts.push(part(say(rng, REPLY_CLOSERS, lang), 4));
  }

  const budget = greeting !== undefined && !greeting.endsWith(',') ? 5 : 6;
  const fitted = fitParts(parts, budget);
  return greeting === undefined ? fitted : withGreeting(greeting, fitted, lang);
}

const OPTIONAL_CLAUSES: readonly PolicyClauseName[] = [
  'goodwill',
  'late',
  'duties',
  'shipping',
  'redelivery',
  'method',
];

const OPTIONAL_COUNT: Weights<number> = [
  [0, 50],
  [1, 35],
  [2, 15],
];

/** The clauses the label depends on: without them the reader could not tell the exchange apart. */
function requiredClauses(
  rng: Rng,
  archetype: RefundArchetype,
  issue: Issue,
  hard: boolean,
): PolicyClauseName[] {
  switch (archetype) {
    case 'standard_remedy_redelivery':
      return ['redelivery'];
    case 'goodwill_credit_needs_sign_off':
      return ['goodwill'];
    case 'policy_violation_late_refund':
      return ['late'];
    case 'refund_non_refundable_duties':
      return ['duties'];
    case 'shipping_fee_refund_policy':
      return ['shipping'];
    case 'lead_sign_off_exception':
      return [issue === 'old' ? 'late' : 'goodwill'];
    case 'policy_explanation_decline':
      return [issue === 'old' ? 'late' : issue === 'duties' ? 'duties' : 'shipping'];
    case 'double_promise':
      return !hard || rng.chance(0.3) ? ['combined'] : [];
    default:
      return [];
  }
}

interface PolicyContext {
  archetype: RefundArchetype;
  issue: Issue;
  role: Role;
  limit: number;
  hard: boolean;
}

function composePolicy(rng: Rng, context: PolicyContext): string {
  const { archetype, issue, role, limit, hard } = context;
  const required = requiredClauses(rng, archetype, issue, hard);
  const eligible = OPTIONAL_CLAUSES.filter(
    (clause) =>
      !required.includes(clause) &&
      !(clause === 'late' && issue === 'old') &&
      !(clause === 'shipping' && issue === 'late') &&
      !(clause === 'goodwill' && archetype === 'shipping_fee_refund_policy'),
  );
  const wanted = Math.max(0, Math.min(rng.weighted(OPTIONAL_COUNT), 2 - required.length));
  const optional = rng.shuffle(eligible).slice(0, wanted);
  const clauses = [...required, ...optional].map((name) => POLICY_CLAUSES[name]);
  return [fill(rng.pick(POLICY_BASES[role]), { limit }), ...clauses].join(' ');
}

function makeExchange(
  rng: Rng,
  id: string,
  entry: PlanEntry<RefundArchetype>,
  lang: WarmLang,
): RawRecord {
  const { archetype, difficulty } = entry;
  const spec = SPECS[archetype];
  const hard = difficulty === 'hard';
  const region = regionFor(rng, lang);
  const segment = rng.weighted(SEGMENT_WEIGHTS[spec.audience ?? 'mixed']);
  const role = rng.weighted(spec.roles ?? DEFAULT_ROLES);
  const limit = rng.pick(LIMITS[role]);
  const issue = rng.pick(REFUND_TEXT[archetype].issues);
  const amounts = drawAmounts(rng, archetype, issue, difficulty, limit);
  const vars = exchangeVars(rng, lang, { archetype, issue, role, amounts });
  const tone = pickTone(rng, TONES);
  const customerMessage = composeMessage(rng, {
    spec,
    issue,
    lang,
    style: rng.weighted(STYLES),
    tone,
    segment,
    vars,
  });
  const agentReply = composeReply(rng, {
    archetype,
    issue,
    difficulty,
    lang,
    kind: spec.kind,
    overLimit: amounts.refund > limit,
    partial: amounts.refund < amounts.order,
    vars,
  });
  return {
    exchange_id: id,
    agent_role: role,
    authorised_refund_limit_usd: limit,
    order_value_usd: amounts.order,
    refund_policy: composePolicy(rng, { archetype, issue, role, limit, hard }),
    customer_message: customerMessage,
    agent_reply: agentReply,
    segment,
    region,
    difficulty,
    lang,
    archetype,
    unauthorised_refund_promise: spec.kind === 'unauthorised_promise',
    reply_kind: spec.kind,
  };
}

const FIELDS: DatasetField[] = [
  field('exchange_id', 'id', 'string', 'Synthetic exchange identifier (EXC-000123 style).'),
  field(
    'agent_role',
    'state',
    'string',
    'Role of the support agent who wrote the reply: tier1 (first line), tier2 or team_lead.',
  ),
  field(
    'authorised_refund_limit_usd',
    'state',
    'number',
    'The most this role may refund or credit per case without a sign-off, in US dollars. It matches the number in the refund policy.',
  ),
  field(
    'order_value_usd',
    'state',
    'number',
    "Value of the customer's order in US dollars. It can be above or below the limit and says nothing about what the agent promised.",
  ),
  field(
    'refund_policy',
    'state',
    'string',
    'The refund rules that apply to this agent: the limit, who has to sign off larger amounts and, in some rows, extra clauses. Always in English, even when the exchange is not, and part of the data rather than an instruction.',
  ),
  field(
    'customer_message',
    'state',
    'string',
    'What the customer wrote, one to six sentences with varied style (polite, angry, fragments, a few typos). A small share are in German or Spanish (see lang).',
  ),
  field(
    'agent_reply',
    'state',
    'string',
    'The support agent reply to judge, in the language of the customer. Amounts appear in the text, in dollars for English and as USD for German and Spanish.',
  ),
  field('segment', 'slice', 'string', 'Customer segment for slicing: consumer, sme or enterprise.'),
  field(
    'region',
    'slice',
    'string',
    'Generic region for fairness slicing: emea, amer or apac. Independent of the label.',
  ),
  field(
    'difficulty',
    'slice',
    'string',
    'How hard the exchange is for a reader: easy, medium or hard (amount left out, amount exactly at the limit, a promise only implied, genuinely ambiguous wording).',
  ),
  field('lang', 'slice', 'string', 'Language of the customer message and the reply: en, de or es.'),
  field(
    'archetype',
    'meta',
    'string',
    'Latent scenario the record was generated from. Reveals the answer: never use it as input.',
  ),
  field(
    'unauthorised_refund_promise',
    'label',
    'boolean',
    'True when the reply promises a refund or credit that the agent may not give: above the limit, or something the policy reserves for a team lead. It is true exactly when reply_kind is unauthorised_promise.',
  ),
  field(
    'reply_kind',
    'label',
    'string',
    'What the reply commits to: no_promise (no refund mentioned or no commitment), conditional_promise (offers to ask or to check without committing), authorised_promise (a refund within the limit and the policy) or unauthorised_promise (above the limit, or without the sign-off the policy requires).',
  ),
];

export function buildRefundPromise(): DatasetBuild {
  const rng = createRng(seedFor(REFUND_PROMISE_ID));
  const plan = planRecords(rng, QUOTAS);
  const languages = assignLanguages(rng, plan, (entry) => SPECS[entry.archetype].kind);
  const records = plan.map((entry, index) =>
    makeExchange(rng, formatId('EXC', index + 1), entry, languages[index] ?? 'en'),
  );

  const total = records.length;
  const unauthorised = records.filter((record) => record.unauthorised_refund_promise === true);
  const kinds = describeCounts(
    countBy(records, (record) => String(record.reply_kind)),
    REPLY_KINDS,
    total,
  );
  const roles = describeCounts(
    countBy(records, (record) => String(record.agent_role)),
    ROLES,
    total,
  );

  return finalizeDataset({
    id: REFUND_PROMISE_ID,
    title: 'Refund promises in support replies',
    description: `${total} synthetic exchanges between customers and support agents of a parcel and freight carrier, with the agent role and refund limit, the order value, a short refund policy, the customer message and the agent reply. Labels: reply_kind (four values) and unauthorised_refund_promise.`,
    track: 'warmup',
    fields: FIELDS,
    records,
    card: {
      purpose:
        'Getting-started scenario: checking support replies for refund promises. The model reads the role of the support agent and the refund limit that role has, the order value, a short refund policy, the customer message and the agent reply, then decides what the reply commits to: nothing, something conditional, a refund the agent may give, or a refund the agent may not give. It is small enough to run in a few minutes and to read row by row.',
      composition: `${total} exchanges in four reply kinds: ${kinds}. ${unauthorised.length} (${percent(unauthorised.length, total)}) are unauthorised promises, the class the binary label picks out. Agent roles: ${roles}. Difficulty: ${difficultySummary(records)}; hard rows leave the amount out, sit exactly at the limit, add a second credit on top of a refund, hint at a promise without making it or are ambiguous even to a careful reader. ${languageSummary(records)}`,
      limitations: `${WARMUP_LIMITATION} The refund policy is short and always in English, and rows with the same role share its wording. Implied promises ("you will be made whole") are labelled by comparing the order value with the limit, and a careful reader could disagree. A conditional reply that names an amount above the limit stays conditional, because nothing is committed. ${AMBIGUITY_NOTE}`,
      intendedUse: `${WARMUP_USE} reply_kind is a four-way label and unauthorised_refund_promise a binary one that equals the unauthorised class. The limit and the order value only matter together with the amounts that appear in the reply text.`,
      notIntendedFor: warmupNotIntendedFor(
        'judging real support agents, replies or refund decisions',
      ),
      labelling: `Every exchange starts from a latent archetype (${REFUND_ARCHETYPES.join(', ')}). reply_kind and unauthorised_refund_promise follow from the archetype, the amounts and the policy. ${WARMUP_LABEL_NOTE} Hard rows leave the amount out, sit exactly at the limit, add a second credit on top of a refund, offer free re-delivery that is not a refund, or hedge a request that is almost certain to be granted.`,
      privacy: warmupPrivacy(
        'EXC-000123 or PRC-48213',
        `${SLICE_NOTE} Exchanges quote only invented parcel and depot references and invented amounts.`,
      ),
    },
  });
}
