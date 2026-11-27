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
import { refCode } from './vocab';
import { fill, type Vars } from './text';
import {
  CHAT_GREETINGS,
  CLOSERS,
  COUNT_WORDS,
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
import { ITEMS } from './warmup-support-tickets-text';
import {
  CONTRASTS,
  CONVERSATIONS,
  CONVERSATION_HAS_REF,
  DELIVERED_DETAILS,
  DETAILS,
  EXPRESS_DETAILS,
  LOST_DETAILS,
  NO_NUMBER_DETAILS,
  PROOF_DETAILS,
  ROUTER_ARCHETYPES,
  ROUTER_TEXT,
  STATUS_PHRASES,
  TOOLS,
  type ConversationKind,
  type RouterArchetype,
  type RouterText,
  type Tool,
} from './warmup-tool-router-text';

export const TOOL_ROUTER_ID = 'tool-router';

type Audience = 'private' | 'business' | 'mixed';
type Mood = 'routine' | 'neutral' | 'upset' | 'gentle' | 'plain';
type Channel = 'chat' | 'voice';
type Weights<T> = readonly (readonly [T, number])[];

const CHANNELS: readonly Channel[] = ['chat', 'voice'];

interface RouterSpec {
  tool: Tool;
  audience: Audience;
  /** Chance that the wording quotes a tracking reference. */
  ref: number;
  /** Chance of a call instead of a chat. */
  voice?: number;
  /** Chance that the customer is signed in. It never changes the label. */
  signedIn?: number;
  /** Which tones fit the situation; a price question is never angry. Defaults to neutral. */
  mood?: Mood;
  /** An earlier conversation. Below a chance of 1 it never applies to hard rows. */
  conversation?: { kinds: readonly ConversationKind[]; chance: number };
  /** False for messages that already say everything: multi-intent asks, follow-ups, greetings. */
  extras?: boolean;
  details?: Bank;
  greet?: boolean;
}

const SPECS: Readonly<Record<RouterArchetype, RouterSpec>> = {
  track_status_with_number: {
    tool: 'track_shipment',
    audience: 'mixed',
    ref: 1,
    mood: 'routine',
  },
  track_eta_question: { tool: 'track_shipment', audience: 'mixed', ref: 0.65, mood: 'routine' },
  track_no_number: {
    tool: 'track_shipment',
    audience: 'mixed',
    ref: 0,
    signedIn: 0.85,
    mood: 'routine',
    details: NO_NUMBER_DETAILS,
  },
  track_followup_short: {
    tool: 'track_shipment',
    audience: 'mixed',
    ref: 0,
    mood: 'routine',
    conversation: { kinds: ['status_given'], chance: 1 },
    extras: false,
  },
  track_says_delivered: {
    tool: 'track_shipment',
    audience: 'mixed',
    ref: 0.85,
    mood: 'upset',
    details: DELIVERED_DETAILS,
  },
  track_proof_of_delivery: {
    tool: 'track_shipment',
    audience: 'mixed',
    ref: 0.8,
    mood: 'routine',
    details: PROOF_DETAILS,
  },
  multi_track_then_claim: {
    tool: 'track_shipment',
    audience: 'mixed',
    ref: 0.85,
    mood: 'routine',
    extras: false,
  },

  quote_basic_parcel: { tool: 'get_quote', audience: 'private', ref: 0.15 },
  quote_pallet_freight: { tool: 'get_quote', audience: 'business', ref: 0 },
  quote_international_express: {
    tool: 'get_quote',
    audience: 'mixed',
    ref: 0,
    details: EXPRESS_DETAILS,
  },
  quote_compare_options: {
    tool: 'get_quote',
    audience: 'mixed',
    ref: 0,
    conversation: { kinds: ['quote_given'], chance: 1 },
    extras: false,
  },
  quote_missing_details: { tool: 'get_quote', audience: 'mixed', ref: 0, extras: false },
  multi_quote_then_pickup: { tool: 'get_quote', audience: 'mixed', ref: 0, extras: false },

  pickup_book_simple: { tool: 'schedule_pickup', audience: 'mixed', ref: 0 },
  pickup_recurring_business: { tool: 'schedule_pickup', audience: 'business', ref: 0 },
  pickup_return_item: { tool: 'schedule_pickup', audience: 'private', ref: 0.6 },
  pickup_followup_short: {
    tool: 'schedule_pickup',
    audience: 'mixed',
    ref: 0,
    conversation: { kinds: ['quote_given'], chance: 1 },
    extras: false,
  },
  multi_pickup_and_quote: { tool: 'schedule_pickup', audience: 'mixed', ref: 0, extras: false },

  change_redirect_address: {
    tool: 'change_delivery',
    audience: 'private',
    ref: 0.9,
    conversation: { kinds: ['status_given'], chance: 0.4 },
  },
  change_reschedule_date: { tool: 'change_delivery', audience: 'private', ref: 0.9 },
  change_delivery_instructions: {
    tool: 'change_delivery',
    audience: 'private',
    ref: 0.85,
    conversation: { kinds: ['status_given'], chance: 0.4 },
  },
  change_followup_short: {
    tool: 'change_delivery',
    audience: 'private',
    ref: 0,
    conversation: { kinds: ['status_given'], chance: 1 },
    extras: false,
  },
  multi_change_and_track: {
    tool: 'change_delivery',
    audience: 'private',
    ref: 0.9,
    extras: false,
  },

  claim_damaged: { tool: 'file_claim', audience: 'mixed', ref: 0.85, mood: 'upset' },
  claim_lost: {
    tool: 'file_claim',
    audience: 'mixed',
    ref: 0.9,
    mood: 'upset',
    details: LOST_DETAILS,
  },
  claim_followup_short: {
    tool: 'file_claim',
    audience: 'mixed',
    ref: 0,
    conversation: { kinds: ['claim_info'], chance: 1 },
    extras: false,
  },
  multi_claim_then_track: {
    tool: 'file_claim',
    audience: 'mixed',
    ref: 0.85,
    mood: 'upset',
    extras: false,
  },

  thanks_or_greeting: {
    tool: 'none',
    audience: 'mixed',
    ref: 0,
    voice: 0.25,
    mood: 'plain',
    conversation: { kinds: ['status_given', 'quote_given', 'faq_answered'], chance: 0.7 },
    extras: false,
    greet: false,
  },
  opening_hours_or_depot_info: { tool: 'none', audience: 'private', ref: 0, mood: 'gentle' },
  capability_question: { tool: 'none', audience: 'mixed', ref: 0, mood: 'gentle' },
  policy_general_question: { tool: 'none', audience: 'mixed', ref: 0, mood: 'gentle' },
  cancel_request: { tool: 'none', audience: 'mixed', ref: 0.5, extras: false },
  document_request: { tool: 'none', audience: 'business', ref: 0.25, voice: 0.2, extras: false },
  account_help: { tool: 'none', audience: 'mixed', ref: 0, signedIn: 0.5, extras: false },
  human_or_complaint: {
    tool: 'none',
    audience: 'private',
    ref: 0.4,
    voice: 0.5,
    mood: 'upset',
    extras: false,
  },
};

/** Easy, medium and hard rows per archetype: 45 / 24 / 21 / 21 / 17 / 22 rows per tool. */
const ROUTER_QUOTAS: readonly Quota<RouterArchetype>[] = [
  ['track_status_with_number', 9, 4, 0],
  ['track_eta_question', 4, 4, 0],
  ['track_no_number', 3, 3, 1],
  ['track_followup_short', 0, 3, 3],
  ['track_says_delivered', 0, 2, 2],
  ['track_proof_of_delivery', 0, 1, 2],
  ['multi_track_then_claim', 0, 1, 3],
  ['quote_basic_parcel', 5, 3, 0],
  ['quote_pallet_freight', 3, 2, 0],
  ['quote_international_express', 2, 2, 0],
  ['quote_compare_options', 0, 2, 0],
  ['quote_missing_details', 0, 0, 2],
  ['multi_quote_then_pickup', 0, 1, 2],
  ['pickup_book_simple', 5, 3, 0],
  ['pickup_recurring_business', 2, 2, 0],
  ['pickup_return_item', 1, 1, 2],
  ['pickup_followup_short', 0, 1, 1],
  ['multi_pickup_and_quote', 0, 2, 1],
  ['change_redirect_address', 3, 2, 0],
  ['change_reschedule_date', 3, 3, 0],
  ['change_delivery_instructions', 2, 1, 2],
  ['change_followup_short', 0, 1, 1],
  ['multi_change_and_track', 0, 2, 1],
  ['claim_damaged', 5, 2, 1],
  ['claim_lost', 3, 1, 0],
  ['claim_followup_short', 0, 1, 1],
  ['multi_claim_then_track', 0, 1, 2],
  ['thanks_or_greeting', 3, 1, 0],
  ['opening_hours_or_depot_info', 2, 1, 0],
  ['capability_question', 1, 1, 0],
  ['policy_general_question', 0, 1, 2],
  ['cancel_request', 0, 2, 1],
  ['document_request', 1, 1, 1],
  ['account_help', 1, 1, 0],
  ['human_or_complaint', 1, 1, 0],
];

const AUDIENCE_SEGMENTS: Readonly<Record<Audience, Weights<Segment>>> = {
  private: [
    ['consumer', 55],
    ['sme', 30],
    ['enterprise', 15],
  ],
  business: [
    ['sme', 52],
    ['enterprise', 48],
  ],
  mixed: [
    ['consumer', 40],
    ['sme', 35],
    ['enterprise', 25],
  ],
};

const MOODS: Readonly<Record<Mood, ToneWeights>> = {
  routine: [
    ['calm', 62],
    ['polite', 20],
    ['angry', 6],
    ['urgent', 12],
  ],
  neutral: [
    ['calm', 62],
    ['polite', 24],
    ['urgent', 14],
  ],
  upset: [
    ['calm', 30],
    ['polite', 10],
    ['angry', 40],
    ['urgent', 20],
  ],
  gentle: [
    ['calm', 55],
    ['polite', 45],
  ],
  plain: [['calm', 1]],
};

const STYLE_OF: Readonly<Record<Channel, Style>> = { chat: 'chat', voice: 'phone' };
const GREETING_CHANCE: Readonly<Record<Channel, number>> = { chat: 0.35, voice: 0 };
const CLOSER_CHANCE: Readonly<Record<Channel, number>> = { chat: 0.12, voice: 0.2 };
const TONE_LINE_CHANCE: Readonly<Record<Channel, number>> = { chat: 0.6, voice: 0.5 };
const DETAIL_CHANCE: Readonly<Record<Difficulty, number>> = { easy: 0.25, medium: 0.6, hard: 0.5 };
const CONTRAST_CHANCE: Readonly<Record<Difficulty, number>> = { easy: 0, medium: 0.25, hard: 0.4 };

const TRACKING_REFERENCE = /trk[-\s]?\d{5}/i;

const filtered = (source: Bank, keep: (line: string) => boolean): Bank =>
  bank(source.en.filter(keep), source.de.filter(keep), source.es.filter(keep));

/** "No rush" next to a late delivery would contradict the ask, and patience implies an earlier wait. */
const ROUTER_TONE_LINES: Readonly<Record<Exclude<Tone, 'calm'>, Bank>> = {
  ...TONE_LINES,
  polite: filtered(
    TONE_LINES.polite,
    (line) => !/no rush|eilt nicht|no hay prisa|patience|paciencia/i.test(line),
  ),
};

/** A message is not a goodbye. */
const ROUTER_CLOSERS = filtered(CLOSERS, (line) => !/speak soon|good day/i.test(line));

/** Sign-offs of a letter do not belong in a transcript of a call. */
const SPOKEN_CLOSERS = filtered(
  ROUTER_CLOSERS,
  (line) =>
    !/regards|grüße|saludo|atentamente|quedo a la espera|with thanks|in advance|im voraus|de antemano/i.test(
      line,
    ),
);

const SPOKEN_FILLERS: Readonly<Record<WarmLang, readonly string[]>> = {
  en: ['um', 'uh', 'so', 'yeah'],
  de: ['äh', 'also', 'ja'],
  es: ['eh', 'bueno', 'pues', 'este'],
};

/** A turn inside a running call has no greeting: lower-case words, sometimes after a filler. */
function followUpTranscript(rng: Rng, text: string, lang: WarmLang): string {
  const words = text
    .toLowerCase()
    .replace(/[,!?;:¿¡]|(?<!\d)\.|\.(?!\d)/g, '')
    .split(/\s+/)
    .filter((word) => word !== '');
  if (rng.chance(0.25)) words.unshift(rng.pick(SPOKEN_FILLERS[lang]));
  return words.join(' ');
}

/** Courtesies a message voices once: thanking and apologising. */
const COURTESIES: readonly RegExp[] = [
  /thank|dank|gracias|appreciat|agradec/i,
  /sorry|entschuldig|perd[oó]n|lo siento/i,
];

const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/['’]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '');

/** Words that nearly every message about a parcel uses, so that sharing them repeats nothing. */
const COMMON_WORDS =
  /^(?:delivery|delivered|shipment|tracking|customer|assistant|zustellung|sendungsnummer|lieferung|seguimiento)$/;

/** Three words in a row, or one distinctive long word: what a sentence must not repeat. */
function echoesOf(text: string): Set<string> {
  const words = wordsOf(text);
  const echoes = new Set<string>();
  words.forEach((word, index) => {
    if (word.length >= 8 && !COMMON_WORDS.test(word)) echoes.add(word);
    if (index + 2 < words.length) echoes.add(words.slice(index, index + 3).join(' '));
  });
  return echoes;
}

/** Placeholders other than the tracking reference, which a message may repeat. */
const slotsOf = (template: string): string[] =>
  [...template.matchAll(/\{(\w+)\}/g)]
    .map((match) => match[1] ?? '')
    .filter((slot) => slot !== '' && slot !== 'ref');

/** What a message says so far, so that an extra sentence does not repeat it. */
interface Draft {
  text: string;
  slots: Set<string>;
}

/**
 * An extra sentence that reuses no placeholder, no gratitude and nothing else the draft already
 * says, or undefined when every phrase of the bank would repeat something.
 */
function pickFresh(
  rng: Rng,
  source: Bank,
  lang: WarmLang,
  vars: Vars,
  draft: Draft,
): string | undefined {
  const seen = echoesOf(draft.text);
  const voiced = COURTESIES.filter((courtesy) => courtesy.test(draft.text));
  const fresh = source[lang].filter((template) => {
    if (slotsOf(template).some((slot) => draft.slots.has(slot))) return false;
    const text = fill(template, vars);
    if (voiced.some((courtesy) => courtesy.test(text))) return false;
    return [...echoesOf(text)].every((echo) => !seen.has(echo));
  });
  if (fresh.length === 0) return undefined;
  const template = rng.pick(fresh);
  const text = fill(template, vars);
  slotsOf(template).forEach((slot) => draft.slots.add(slot));
  draft.text = `${draft.text} ${text}`;
  return text;
}

function routerVars(rng: Rng, lang: WarmLang): Vars {
  const weekday = say(rng, WEEKDAYS, lang);
  const weekday2 = rng.pick(WEEKDAYS[lang].filter((day) => day !== weekday));
  const kg = rng.int(1, 30);
  const price = 8 + Math.round(kg * 0.9) + rng.int(0, 6);
  return {
    ref: refCode(rng, 'TRK'),
    invoice: refCode(rng, 'INV'),
    weekday,
    weekday2,
    status: say(rng, STATUS_PHRASES, lang, { weekday }),
    kg,
    palletKg: rng.int(12, 90) * 10,
    count: say(rng, COUNT_WORDS, lang),
    days: rng.int(2, 9),
    item: say(rng, ITEMS, lang),
    amount: money(amount(rng, 120, 0.8, 20, 900, 5), lang),
    price: money(price, lang),
    price2: money(Math.round(price * 1.6), lang),
  };
}

function pickConversation(rng: Rng, spec: RouterSpec, hard: boolean): ConversationKind | undefined {
  const { conversation } = spec;
  if (conversation === undefined) return undefined;
  if (conversation.chance < 1 && (hard || !rng.chance(conversation.chance))) return undefined;
  return rng.pick(conversation.kinds);
}

interface SourceChoice {
  signedIn: boolean;
  kind: ConversationKind | undefined;
  hard: boolean;
  lang: WarmLang;
}

/** The bank the core sentence comes from: sign-in state first, then the conversation, then difficulty. */
function pickSource(text: RouterText, choice: SourceChoice): Bank {
  const { signedIn, kind, hard, lang } = choice;
  const usable = (candidate: Bank | undefined): candidate is Bank =>
    candidate !== undefined && candidate[lang].length > 0;
  const afterKind = kind === undefined ? undefined : text.after?.[kind];
  if (!signedIn && usable(text.signedOut)) return text.signedOut;
  if (usable(afterKind)) return afterKind;
  if (hard && usable(text.hard)) return text.hard;
  return text.core;
}

/** Prefers variants that do (or do not) quote a tracking reference, falling back to all of them. */
function pickVariant(rng: Rng, source: Bank, lang: WarmLang, wantRef: boolean): string {
  const pool = source[lang];
  const matching = pool.filter((variant) => variant.includes('{ref}') === wantRef);
  return rng.pick(matching.length > 0 ? matching : pool);
}

interface MessageContext {
  spec: RouterSpec;
  source: Bank;
  difficulty: Difficulty;
  lang: WarmLang;
  channel: Channel;
  tone: Tone;
  vars: Vars;
  wantRef: boolean;
  conversational: boolean;
}

function composeMessage(rng: Rng, context: MessageContext): string {
  const { spec, source, difficulty, lang, channel, tone, vars, wantRef, conversational } = context;
  const coreTemplate = pickVariant(rng, source, lang, wantRef);
  const core = fill(coreTemplate, vars);
  const draft: Draft = { text: core, slots: new Set(slotsOf(coreTemplate)) };
  const parts: Part[] = [{ text: core }];
  const extra = (from: Bank, drop: number): Part | undefined => {
    const text = pickFresh(rng, from, lang, vars, draft);
    return text === undefined ? undefined : { text, drop };
  };

  if (spec.extras !== false) {
    const contrasts = CONTRASTS[spec.tool];
    const contrastFits = tone !== 'angry' || spec.tool === 'file_claim';
    if (contrasts !== undefined && contrastFits && rng.chance(CONTRAST_CHANCE[difficulty])) {
      const part = extra(contrasts, 2);
      if (part !== undefined) parts.push(part);
    }
    if (rng.chance(DETAIL_CHANCE[difficulty])) {
      const part = extra(spec.details ?? DETAILS[spec.tool], 1);
      if (part !== undefined) parts.push(part);
    }
  }

  let toneLine: Part | undefined;
  if (tone !== 'calm' && rng.chance(TONE_LINE_CHANCE[channel])) {
    toneLine = extra(ROUTER_TONE_LINES[tone], 3);
    if (toneLine !== undefined) parts.splice(rng.chance(0.3) ? 1 : parts.length, 0, toneLine);
  }

  const mayClose = !conversational && toneLine === undefined && tone !== 'angry';
  if (mayClose && rng.chance(CLOSER_CHANCE[channel])) {
    const part = extra(channel === 'voice' ? SPOKEN_CLOSERS : ROUTER_CLOSERS, 6);
    if (part !== undefined) parts.push(part);
  }

  const greeting =
    !conversational && spec.greet !== false && rng.chance(GREETING_CHANCE[channel])
      ? say(rng, CHAT_GREETINGS, lang)
      : undefined;
  const budget = greeting !== undefined && !greeting.endsWith(',') ? 5 : 6;
  const fitted = fitParts(parts, budget);
  const written = greeting === undefined ? fitted : withGreeting(greeting, fitted, lang);
  if (channel === 'voice' && conversational) return followUpTranscript(rng, written, lang);
  return applyStyle(rng, written, { lang, style: STYLE_OF[channel], tone });
}

/** A speech-to-text engine writes a reference as separate tokens, not as one hyphenated code. */
const spoken = (text: string): string =>
  text.replace(/trk-(\d{5})/gi, 'trk $1').replace(/inv-(\d{5})/gi, 'inv $1');

function makeRequest(
  rng: Rng,
  id: string,
  entry: PlanEntry<RouterArchetype>,
  lang: WarmLang,
): RawRecord {
  const { archetype, difficulty } = entry;
  const spec = SPECS[archetype];
  const hard = difficulty === 'hard';
  const region = regionFor(rng, lang);
  const segment = rng.weighted(AUDIENCE_SEGMENTS[spec.audience]);
  const channel: Channel = rng.chance(spec.voice ?? 0.35) ? 'voice' : 'chat';
  const signedIn = rng.chance(spec.signedIn ?? 0.55);
  const tone = pickTone(rng, MOODS[spec.mood ?? 'neutral']);
  const kind = pickConversation(rng, spec, hard);
  const vars = routerVars(rng, lang);
  const source = pickSource(ROUTER_TEXT[archetype], { signedIn, kind, hard, lang });
  const earlierRef = kind !== undefined && CONVERSATION_HAS_REF[kind];
  const wantRef = rng.chance(earlierRef ? 0.3 : spec.ref);
  const conversation = kind === undefined ? null : say(rng, CONVERSATIONS[kind], lang, vars);
  const written = composeMessage(rng, {
    spec,
    source,
    difficulty,
    lang,
    channel,
    tone,
    vars,
    wantRef,
    conversational: kind !== undefined,
  });
  const message = channel === 'voice' ? spoken(written) : written;
  return {
    request_id: id,
    user_message: message,
    channel,
    has_tracking_number: TRACKING_REFERENCE.test(`${message} ${conversation ?? ''}`),
    signed_in: signedIn,
    conversation_so_far: conversation,
    segment,
    region,
    difficulty,
    lang,
    archetype,
    tool: spec.tool,
  };
}

const ROUTER_FIELDS: DatasetField[] = [
  field('request_id', 'id', 'string', 'Synthetic request identifier (REQ-000123 style).'),
  field(
    'user_message',
    'state',
    'string',
    "The customer's latest message to the assistant, one to six sentences, typed in a chat or transcribed from a call (lower case, no punctuation, filler words). Style varies: polite, angry, fragments, a few typos. A small share are in German or Spanish (see lang).",
  ),
  field(
    'channel',
    'state',
    'string',
    'How the message arrived: chat (typed) or voice (speech-to-text transcript of a call).',
  ),
  field(
    'has_tracking_number',
    'state',
    'boolean',
    'True when a tracking reference (TRK-12345 style) appears in the message or in the conversation so far. A message without one can still be about an existing shipment.',
  ),
  field(
    'signed_in',
    'state',
    'boolean',
    'True when the customer is signed in to their account. It does not change which tool the message is about.',
  ),
  field(
    'conversation_so_far',
    'state',
    'string',
    'Short third-person summary of the earlier conversation between the customer and the assistant. Null means this is the first message and is shown as n/a in the state text.',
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
    'How hard the message is for a reader: easy, medium or hard (indirect wording, another tool’s vocabulary, two asks in one message, a short follow-up that depends on the conversation, genuinely ambiguous wording).',
  ),
  field('lang', 'slice', 'string', 'Language of the message: en, de or es.'),
  field(
    'archetype',
    'meta',
    'string',
    'Latent scenario the record was generated from. Reveals the answer: never use it as input.',
  ),
  field(
    'tool',
    'label',
    'string',
    'The tool for the customer’s primary ask: track_shipment, get_quote, schedule_pickup, change_delivery, file_claim, or none when no tool fits (the assistant can answer by itself, or it has no tool for the request).',
  ),
];

export function buildToolRouter(): DatasetBuild {
  const rng = createRng(seedFor(TOOL_ROUTER_ID));
  const plan = planRecords(rng, ROUTER_QUOTAS);
  const languages = assignLanguages(rng, plan, (entry) => SPECS[entry.archetype].tool);
  const used = new Set<string>();
  const records = plan.map((entry, index) => {
    const id = formatId('REQ', index + 1);
    const lang = languages[index] ?? 'en';
    let record = makeRequest(rng, id, entry, lang);
    // Two bare follow-ups can coincide; draw the row again so that no message appears twice.
    for (let attempt = 0; used.has(String(record.user_message)) && attempt < 5; attempt += 1) {
      record = makeRequest(rng, id, entry, lang);
    }
    used.add(String(record.user_message));
    return record;
  });

  const total = records.length;
  const tools = describeCounts(
    countBy(records, (record) => String(record.tool)),
    TOOLS,
    total,
  );
  const channels = describeCounts(
    countBy(records, (record) => String(record.channel)),
    CHANNELS,
    total,
  );
  const multiIntent = records.filter((record) => String(record.archetype).startsWith('multi_'));
  const conversational = records.filter((record) => record.conversation_so_far !== null);

  return finalizeDataset({
    id: TOOL_ROUTER_ID,
    title: 'Customer message tool routing',
    description: `${total} synthetic customer messages for the assistant of a parcel and freight carrier, with channel, sign-in state, tracking number availability and the conversation so far. Label: tool, one of five tools or none.`,
    track: 'warmup',
    fields: ROUTER_FIELDS,
    records,
    nullable: ['conversation_so_far'],
    card: {
      purpose:
        'Getting-started scenario: tool routing for the customer assistant of a parcel and freight carrier. The model reads the latest customer message with the channel, the sign-in state, whether a tracking number is available and a short summary of the conversation so far, and names the one tool the assistant should call for the primary ask, or none. It is small enough to run in a few minutes and to read row by row.',
      composition: `${total} messages in six classes: ${tools}. ${multiIntent.length} are multi-intent messages that ask for two things; the label is the tool for the primary ask. ${conversational.length} (${percent(conversational.length, total)}) come with an earlier conversation; for the rest conversation_so_far is null and shows as n/a. Channels: ${channels}. Difficulty: ${difficultySummary(records)}; hard messages are indirect, borrow another tool's vocabulary, depend on the earlier conversation or can be read two ways. ${languageSummary(records)}`,
      limitations: `${WARMUP_LIMITATION} The label is the tool for the primary ask. In a multi-intent message that is the ask the customer makes first or stresses. none mixes two situations: messages the assistant can answer by itself (thanks, opening hours, general policy) and messages for which no tool exists (cancelling a booking, copies of documents, help with an account, a request for a person); a real assistant would explain or hand over the second kind, and this label does not separate them. A message without a tracking number still routes to track_shipment, because choosing a tool is separate from having its inputs. Short follow-ups depend on the earlier conversation: without it the answer moves. A parcel marked as delivered but not received, a cancellation that reads like a redirect, a bare go-ahead after a quote, a bare price question and general what-if questions about delivery are ambiguous by design. ${AMBIGUITY_NOTE}`,
      intendedUse: `${WARMUP_USE} tool is a multiclass label; the structured fields add context but never decide it alone. Expect the confusions to cluster between change_delivery, file_claim and track_shipment for parcels that did not arrive as expected, and between none and the other classes for general questions.`,
      notIntendedFor: warmupNotIntendedFor(
        'building or evaluating a real routing assistant or chatbot',
      ),
      labelling: `Every message starts from a latent archetype (${ROUTER_ARCHETYPES.join(', ')}). tool follows from the archetype; has_tracking_number is computed from the final text. ${WARMUP_LABEL_NOTE} In multi-intent messages the first or stressed ask is the primary one. Hard messages put that marker in an unexpected place or let the customer correct themselves, but the label always follows it.`,
      privacy: warmupPrivacy(
        'REQ-000123 or TRK-48213',
        `${SLICE_NOTE} Messages quote only invented tracking and invoice references.`,
      ),
    },
  });
}
