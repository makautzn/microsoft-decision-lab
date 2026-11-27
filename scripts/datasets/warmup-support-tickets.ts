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
  round,
  seedFor,
  type DatasetBuild,
  type Difficulty,
  type PlanEntry,
  type Quota,
  type RawRecord,
} from './common';
import { AMBIGUITY_NOTE, SLICE_NOTE } from './cards';
import { depotName, refCode } from './vocab';
import type { Vars } from './text';
import {
  CHAT_GREETINGS,
  CLOSERS,
  COUNT_WORDS,
  GREETINGS,
  TONE_LINES,
  WEEKDAYS,
  applyStyle,
  assignLanguages,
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
  ASKS,
  BOXES,
  CHAT_SUBJECTS,
  GENERIC_SUBJECTS,
  ITEMS,
  PHONE_SUBJECTS,
  SIDE_NOTES,
  TICKET_ARCHETYPES,
  TICKET_CATEGORIES,
  TICKET_SUBJECTS,
  TICKET_TEXT,
  VALUABLES,
  type TicketArchetype,
  type TicketCategory,
  type TicketText,
} from './warmup-support-tickets-text';

export const SUPPORT_TICKETS_ID = 'support-tickets';

type Channel = 'email' | 'web_chat' | 'phone_transcript' | 'portal_form';
type Tier = 'standard' | 'business' | 'enterprise';
type Audience = 'private' | 'business' | 'mixed';
type History = 'fresh' | 'chasing' | 'recurring';
type ChannelMix = 'balanced' | 'live' | 'written' | 'chatty';
type Weights<T> = readonly (readonly [T, number])[];

const CHANNELS: readonly Channel[] = ['email', 'web_chat', 'phone_transcript', 'portal_form'];

interface TicketSpec {
  category: TicketCategory;
  /** The label: a person must pick the ticket up right now. */
  human: boolean;
  audience: Audience;
  history: History;
  channels: ChannelMix;
  /** Gentle writers never sound angry or urgent (praise, a vendor pitch, an opening-hours question). */
  gentle?: boolean;
}

const SPECS: Readonly<Record<TicketArchetype, TicketSpec>> = {
  wismo_routine: {
    category: 'delivery_status',
    human: false,
    audience: 'mixed',
    history: 'fresh',
    channels: 'balanced',
  },
  delivery_reschedule_ask: {
    category: 'delivery_status',
    human: false,
    audience: 'mixed',
    history: 'fresh',
    channels: 'chatty',
  },
  stuck_repeat_contact: {
    category: 'delivery_status',
    human: true,
    audience: 'mixed',
    history: 'chasing',
    channels: 'balanced',
  },
  time_critical_delay: {
    category: 'delivery_status',
    human: true,
    audience: 'business',
    history: 'recurring',
    channels: 'live',
  },
  invoice_copy_request: {
    category: 'billing',
    human: false,
    audience: 'business',
    history: 'fresh',
    channels: 'written',
  },
  surcharge_question: {
    category: 'billing',
    human: false,
    audience: 'mixed',
    history: 'fresh',
    channels: 'balanced',
  },
  double_charge_chase: {
    category: 'billing',
    human: true,
    audience: 'mixed',
    history: 'recurring',
    channels: 'balanced',
  },
  damaged_minor: {
    category: 'damaged_or_missing',
    human: false,
    audience: 'private',
    history: 'fresh',
    channels: 'balanced',
  },
  missing_contents: {
    category: 'damaged_or_missing',
    human: false,
    audience: 'mixed',
    history: 'fresh',
    channels: 'balanced',
  },
  delivered_not_received: {
    category: 'damaged_or_missing',
    human: false,
    audience: 'private',
    history: 'fresh',
    channels: 'balanced',
  },
  high_value_loss_or_damage: {
    category: 'damaged_or_missing',
    human: true,
    audience: 'business',
    history: 'fresh',
    channels: 'written',
  },
  dangerous_or_injury: {
    category: 'damaged_or_missing',
    human: true,
    audience: 'mixed',
    history: 'fresh',
    channels: 'live',
  },
  password_reset_lockout: {
    category: 'account_access',
    human: false,
    audience: 'mixed',
    history: 'fresh',
    channels: 'chatty',
  },
  lost_device_second_step: {
    category: 'account_access',
    human: false,
    audience: 'mixed',
    history: 'fresh',
    channels: 'chatty',
  },
  suspicious_account_activity: {
    category: 'account_access',
    human: true,
    audience: 'mixed',
    history: 'fresh',
    channels: 'live',
  },
  locked_out_before_cutoff: {
    category: 'account_access',
    human: true,
    audience: 'business',
    history: 'fresh',
    channels: 'live',
  },
  customs_documents_question: {
    category: 'customs_paperwork',
    human: false,
    audience: 'business',
    history: 'fresh',
    channels: 'written',
  },
  customs_notice_routine: {
    category: 'customs_paperwork',
    human: false,
    audience: 'mixed',
    history: 'fresh',
    channels: 'written',
  },
  duties_versus_billing: {
    category: 'customs_paperwork',
    human: false,
    audience: 'business',
    history: 'fresh',
    channels: 'written',
  },
  customs_hold_deadline: {
    category: 'customs_paperwork',
    human: true,
    audience: 'business',
    history: 'recurring',
    channels: 'balanced',
  },
  praise_thanks: {
    category: 'other',
    human: false,
    audience: 'private',
    history: 'fresh',
    channels: 'balanced',
    gentle: true,
  },
  driver_conduct_complaint: {
    category: 'other',
    human: true,
    audience: 'private',
    history: 'fresh',
    channels: 'balanced',
  },
  depot_hours_question: {
    category: 'other',
    human: false,
    audience: 'mixed',
    history: 'fresh',
    channels: 'chatty',
    gentle: true,
  },
  legal_or_press_threat: {
    category: 'other',
    human: true,
    audience: 'mixed',
    history: 'recurring',
    channels: 'written',
  },
  wrong_inbox_or_vendor_pitch: {
    category: 'other',
    human: false,
    audience: 'business',
    history: 'fresh',
    channels: 'written',
    gentle: true,
  },
  vague_help_request: {
    category: 'other',
    human: false,
    audience: 'mixed',
    history: 'fresh',
    channels: 'balanced',
  },
};

/** Archetype, then the exact number of easy, medium and hard tickets. */
const TICKET_QUOTAS: readonly Quota<TicketArchetype>[] = [
  ['wismo_routine', 10, 8, 2],
  ['delivery_reschedule_ask', 6, 4, 1],
  ['stuck_repeat_contact', 3, 2, 2],
  ['time_critical_delay', 3, 2, 2],
  ['invoice_copy_request', 4, 3, 1],
  ['surcharge_question', 3, 3, 2],
  ['double_charge_chase', 2, 2, 2],
  ['damaged_minor', 4, 2, 1],
  ['missing_contents', 3, 2, 1],
  ['delivered_not_received', 3, 2, 1],
  ['high_value_loss_or_damage', 2, 1, 1],
  ['dangerous_or_injury', 2, 1, 1],
  ['password_reset_lockout', 2, 1, 1],
  ['lost_device_second_step', 2, 1, 0],
  ['suspicious_account_activity', 2, 1, 1],
  ['locked_out_before_cutoff', 1, 1, 1],
  ['customs_documents_question', 3, 2, 0],
  ['customs_notice_routine', 2, 1, 1],
  ['duties_versus_billing', 1, 1, 2],
  ['customs_hold_deadline', 2, 2, 1],
  ['praise_thanks', 3, 1, 1],
  ['driver_conduct_complaint', 2, 2, 1],
  ['depot_hours_question', 2, 2, 0],
  ['legal_or_press_threat', 1, 1, 1],
  ['wrong_inbox_or_vendor_pitch', 2, 1, 1],
  ['vague_help_request', 0, 1, 2],
];

const AUDIENCE_SEGMENTS: Readonly<Record<Audience, Weights<Segment>>> = {
  private: [
    ['consumer', 55],
    ['sme', 30],
    ['enterprise', 15],
  ],
  business: [
    ['consumer', 5],
    ['sme', 50],
    ['enterprise', 45],
  ],
  mixed: [
    ['consumer', 40],
    ['sme', 35],
    ['enterprise', 25],
  ],
};

const TIER_BY_SEGMENT: Readonly<Record<Segment, Weights<Tier>>> = {
  consumer: [
    ['standard', 97],
    ['business', 3],
  ],
  sme: [
    ['standard', 40],
    ['business', 60],
  ],
  enterprise: [
    ['business', 25],
    ['enterprise', 75],
  ],
};

const CHANNEL_MIXES: Readonly<Record<ChannelMix, Weights<Channel>>> = {
  balanced: [
    ['email', 40],
    ['web_chat', 28],
    ['phone_transcript', 12],
    ['portal_form', 20],
  ],
  live: [
    ['phone_transcript', 40],
    ['web_chat', 30],
    ['email', 20],
    ['portal_form', 10],
  ],
  written: [
    ['email', 62],
    ['portal_form', 28],
    ['web_chat', 7],
    ['phone_transcript', 3],
  ],
  chatty: [
    ['web_chat', 50],
    ['phone_transcript', 24],
    ['email', 12],
    ['portal_form', 14],
  ],
};

const STYLE_OF: Readonly<Record<Channel, Style>> = {
  email: 'email',
  web_chat: 'chat',
  phone_transcript: 'phone',
  portal_form: 'form',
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
const ASK_CHANCE: Readonly<Record<Style, number>> = {
  email: 0.3,
  chat: 0.25,
  phone: 0.3,
  form: 0.2,
};
const TONE_LINE_CHANCE: Readonly<Record<Style, number>> = {
  email: 0.85,
  chat: 0.85,
  phone: 0.7,
  form: 0.5,
};

/** Tone only weakly follows urgency; on hard tickets it points the wrong way. */
const TONES: Readonly<
  Record<'routine' | 'human' | 'hardRoutine' | 'hardHuman' | 'gentle', ToneWeights>
> = {
  routine: [
    ['calm', 55],
    ['polite', 20],
    ['angry', 15],
    ['urgent', 10],
  ],
  human: [
    ['calm', 40],
    ['polite', 15],
    ['angry', 25],
    ['urgent', 20],
  ],
  hardRoutine: [
    ['calm', 20],
    ['polite', 10],
    ['angry', 40],
    ['urgent', 30],
  ],
  hardHuman: [
    ['calm', 60],
    ['polite', 30],
    ['angry', 5],
    ['urgent', 5],
  ],
  gentle: [
    ['calm', 55],
    ['polite', 45],
  ],
};

function toneWeights(spec: TicketSpec, hard: boolean): ToneWeights {
  if (spec.gentle === true) return TONES.gentle;
  if (spec.human) return hard ? TONES.hardHuman : TONES.human;
  return hard ? TONES.hardRoutine : TONES.routine;
}

const SIDE_CATEGORIES = TICKET_CATEGORIES.filter(
  (category): category is Exclude<TicketCategory, 'other'> => category !== 'other',
);

interface TicketHistory {
  open: number;
  hours: number;
}

/** Hours since the first contact for a ticket that is brand new. */
const freshHours = (rng: Rng): number => round(rng.next() * rng.next() * 14, 1);
/** Hours since the first contact for a customer who has written before. */
const repeatHours = (rng: Rng): number => round(6 + rng.next() * 90, 1);

function drawHistory(rng: Rng, spec: TicketSpec, hard: boolean, tier: Tier): TicketHistory {
  let open: number;
  let hours: number;
  if (spec.history === 'chasing') {
    open = rng.weighted([
      [2, 3],
      [3, 3],
      [4, 2],
      [5, 1],
      [6, 1],
    ]);
    hours = round(24 + rng.next() * 170, 1);
  } else {
    // On hard tickets the numbers lean towards the label that the wording leaves open.
    const repeat = spec.human ? (hard ? 0.7 : 0.4) : hard ? 0.1 : 0.2;
    const recurring = spec.history === 'recurring';
    open = rng.weighted(
      recurring
        ? [
            [1, 50],
            [2, 30],
            [3, 20],
          ]
        : [
            [1, 70],
            [2, 20],
            [3, 10],
          ],
    );
    hours = rng.chance(repeat) ? repeatHours(rng) : freshHours(rng);
  }
  if (tier === 'enterprise' && rng.chance(0.3)) open += 1;
  return { open, hours };
}

function ticketVars(rng: Rng, lang: WarmLang, archetype: TicketArchetype): Vars {
  const value =
    archetype === 'high_value_loss_or_damage'
      ? amount(rng, 4500, 0.7, 1200, 30000, 50)
      : amount(rng, 85, 0.7, 12, 600, 1);
  return {
    ref: refCode(rng, 'PRC'),
    invoice: refCode(rng, 'INV'),
    days: rng.int(2, 9),
    times: say(rng, COUNT_WORDS, lang),
    count: rng.int(4, 24),
    boxes: say(rng, BOXES, lang),
    weekday: say(rng, WEEKDAYS, lang),
    depot: depotName(rng),
    amount: money(value, lang),
    item: say(rng, ITEMS, lang),
    valuable: say(rng, VALUABLES, lang),
  };
}

/** The urgency cue for a ticket: clear on easy rows, hedged on hard ones, a mix in between. */
function pickCue(rng: Rng, text: TicketText, difficulty: Difficulty): Bank | undefined {
  if (difficulty === 'easy') return text.signal;
  if (difficulty === 'hard') return text.soft;
  if (text.signal !== undefined) return rng.chance(0.8) ? text.signal : (text.soft ?? text.signal);
  return rng.chance(0.5) ? text.soft : undefined;
}

interface BodyContext {
  archetype: TicketArchetype;
  difficulty: Difficulty;
  lang: WarmLang;
  style: Style;
  tone: Tone;
  vars: Vars;
}

function composeBody(rng: Rng, context: BodyContext): string {
  const { archetype, difficulty, lang, style, tone, vars } = context;
  const spec = SPECS[archetype];
  const text = TICKET_TEXT[archetype];
  const hard = difficulty === 'hard';
  const parts: Part[] = [
    { text: say(rng, hard ? (text.softCore ?? text.core) : text.core, lang, vars) },
  ];

  const cue = pickCue(rng, text, difficulty);
  if (cue !== undefined) parts.push({ text: say(rng, cue, lang, vars) });

  const lookalikeChance = hard ? 0.8 : difficulty === 'medium' ? 0.1 : 0;
  if (!spec.human && text.lookalike !== undefined && rng.chance(lookalikeChance)) {
    parts.push({ text: say(rng, rng.pick(text.lookalike), lang, vars), drop: 1 });
  }

  const sideChance = hard ? 0.6 : difficulty === 'medium' ? 0.15 : 0;
  if (rng.chance(sideChance)) {
    const topics = SIDE_CATEGORIES.filter((category) => category !== spec.category);
    parts.push({ text: say(rng, SIDE_NOTES[rng.pick(topics)], lang), drop: 2 });
  }

  if (tone !== 'calm' && rng.chance(TONE_LINE_CHANCE[style])) {
    const line: Part = { text: say(rng, TONE_LINES[tone], lang), drop: 3 };
    parts.splice(rng.chance(0.3) ? 1 : parts.length, 0, line);
  }

  if (rng.chance(ASK_CHANCE[style])) parts.push({ text: say(rng, ASKS, lang), drop: 5 });
  if (rng.chance(CLOSER_CHANCE[style])) parts.push({ text: say(rng, CLOSERS, lang), drop: 6 });

  const greeting = rng.chance(GREETING_CHANCE[style])
    ? say(rng, style === 'chat' ? CHAT_GREETINGS : GREETINGS, lang)
    : undefined;
  const budget = greeting !== undefined && !greeting.endsWith(',') ? 5 : 6;
  const fitted = fitParts(parts, budget);
  const written = greeting === undefined ? fitted : withGreeting(greeting, fitted, lang);
  return applyStyle(rng, written, { lang, style, tone });
}

function pickSubject(rng: Rng, channel: Channel, category: TicketCategory, lang: WarmLang): string {
  if (channel === 'web_chat') return say(rng, CHAT_SUBJECTS, lang);
  if (channel === 'phone_transcript') return say(rng, PHONE_SUBJECTS, lang);
  const roll = rng.next();
  if (roll < 0.5) return say(rng, TICKET_SUBJECTS[category], lang);
  if (roll < 0.88) return say(rng, GENERIC_SUBJECTS, lang);
  const others = TICKET_CATEGORIES.filter((candidate) => candidate !== category);
  return say(rng, TICKET_SUBJECTS[rng.pick(others)], lang);
}

function makeTicket(
  rng: Rng,
  id: string,
  entry: PlanEntry<TicketArchetype>,
  lang: WarmLang,
): RawRecord {
  const { archetype, difficulty } = entry;
  const spec = SPECS[archetype];
  const hard = difficulty === 'hard';
  const region = regionFor(rng, lang);
  const segment = rng.weighted(AUDIENCE_SEGMENTS[spec.audience]);
  const tier = rng.weighted(TIER_BY_SEGMENT[segment]);
  const channel = rng.weighted(CHANNEL_MIXES[spec.channels]);
  const history = drawHistory(rng, spec, hard, tier);
  const tone = pickTone(rng, toneWeights(spec, hard));
  const vars = ticketVars(rng, lang, archetype);
  const body = composeBody(rng, {
    archetype,
    difficulty,
    lang,
    style: STYLE_OF[channel],
    tone,
    vars,
  });
  return {
    ticket_id: id,
    channel,
    customer_tier: tier,
    subject: pickSubject(rng, channel, spec.category, lang),
    body,
    open_tickets_for_customer: history.open,
    hours_since_first_contact: history.hours,
    segment,
    region,
    difficulty,
    lang,
    archetype,
    category: spec.category,
    needs_human_now: spec.human,
  };
}

const TICKET_FIELDS: DatasetField[] = [
  field('ticket_id', 'id', 'string', 'Synthetic ticket identifier (TKT-000123 style).'),
  field(
    'channel',
    'state',
    'string',
    'How the customer got in touch: email, web_chat, phone_transcript (speech-to-text of a call) or portal_form.',
  ),
  field(
    'customer_tier',
    'state',
    'string',
    'Service tier of the customer account: standard, business or enterprise.',
  ),
  field(
    'subject',
    'state',
    'string',
    'Subject line for emails and forms, a short label for chats and calls. It does not always match the topic.',
  ),
  field(
    'body',
    'state',
    'string',
    'What the customer wrote or said, one to six sentences with varied style (polite, angry, fragments, a few typos, call transcripts without punctuation). A small share are in German or Spanish (see lang).',
  ),
  field(
    'open_tickets_for_customer',
    'state',
    'number',
    'Tickets this customer has open right now, including this one.',
  ),
  field(
    'hours_since_first_contact',
    'state',
    'number',
    'Hours since the customer first raised this issue: close to 0 for a new contact, larger when they have been waiting or chasing.',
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
    'How hard the ticket is for a reader: easy, medium or hard (hedged urgency, a second topic mixed in, genuinely ambiguous wording).',
  ),
  field('lang', 'slice', 'string', 'Language of the subject and body: en, de or es.'),
  field(
    'archetype',
    'meta',
    'string',
    'Latent scenario the record was generated from. Reveals the answer: never use it as input.',
  ),
  field(
    'category',
    'label',
    'string',
    'Main topic of the ticket: delivery_status, billing, damaged_or_missing, account_access, customs_paperwork or other.',
  ),
  field(
    'needs_human_now',
    'label',
    'boolean',
    'True when a person should pick the ticket up right away instead of the normal queue: safety, high value, repeated chasing, a hard deadline, a conduct complaint, suspected account misuse or a legal or press threat.',
  ),
];

export function buildSupportTickets(): DatasetBuild {
  const rng = createRng(seedFor(SUPPORT_TICKETS_ID));
  const plan = planRecords(rng, TICKET_QUOTAS);
  const languages = assignLanguages(rng, plan, (entry) => {
    const spec = SPECS[entry.archetype];
    return `${spec.category}|${spec.human}`;
  });
  const records = plan.map((entry, index) =>
    makeTicket(rng, formatId('TKT', index + 1), entry, languages[index] ?? 'en'),
  );

  const total = records.length;
  const humans = records.filter((record) => record.needs_human_now === true).length;
  const categories = describeCounts(
    countBy(records, (record) => String(record.category)),
    TICKET_CATEGORIES,
    total,
  );
  const channels = describeCounts(
    countBy(records, (record) => String(record.channel)),
    CHANNELS,
    total,
  );

  return finalizeDataset({
    id: SUPPORT_TICKETS_ID,
    title: 'Support ticket triage',
    description: `${total} synthetic customer support tickets for a parcel and freight carrier, with channel, customer tier, subject, body and two history numbers. Labels: category (six topics) and needs_human_now.`,
    track: 'warmup',
    fields: TICKET_FIELDS,
    records,
    card: {
      purpose:
        'Getting-started scenario: triage of incoming customer support tickets at a parcel and freight carrier. The model reads each ticket (channel, customer tier, subject, body and two history numbers) and decides which topic it belongs to and whether a person must pick it up right now. It is small enough to run in a few minutes and to read row by row.',
      composition: `${total} tickets in six categories: ${categories}. ${humans} (${percent(humans, total)}) need a human now. Channels: ${channels}. Difficulty: ${difficultySummary(records)}; hard tickets hedge their urgency, mix in a second topic or are ambiguous even to a human reader. ${languageSummary(records)}`,
      limitations: `${WARMUP_LIMITATION} Category follows the scenario the ticket was generated from: tickets that mix two topics, or a duties charge that reads like a billing question, could reasonably go to another category. ${AMBIGUITY_NOTE}`,
      intendedUse: `${WARMUP_USE} category is a multiclass label and needs_human_now a binary one; the structured fields add context but never decide a label alone.`,
      notIntendedFor: warmupNotIntendedFor(
        'deciding how to treat real customers, tickets or complaints',
      ),
      labelling: `Every ticket starts from a latent archetype (${TICKET_ARCHETYPES.join(', ')}). category and needs_human_now follow from the archetype. ${WARMUP_LABEL_NOTE} Hard tickets hedge the urgency, add a second topic or carry cues that belong to another situation, and tone is only weakly related to urgency: angry messages are often routine and calm ones sometimes urgent.`,
      privacy: warmupPrivacy(
        'TKT-000123 or PRC-48213',
        `${SLICE_NOTE} Tickets quote only invented parcel, invoice and depot references.`,
      ),
    },
  });
}
