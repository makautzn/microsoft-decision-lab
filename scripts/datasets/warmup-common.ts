import type { Rng } from '@shared/index';
import { REGION_WEIGHTS, allocate, type Region } from './common';
import { fill, type Vars } from './text';

/** The warm-up sets add Spanish to the English and German of the fraud sets. */
export type WarmLang = 'en' | 'de' | 'es';

export interface Bank {
  readonly en: readonly string[];
  readonly de: readonly string[];
  readonly es: readonly string[];
}

export const bank = (
  en: readonly string[],
  de: readonly string[],
  es: readonly string[],
): Bank => ({ en, de, es });

/** One seeded phrase from a bank, with its placeholders filled. */
export const say = (rng: Rng, source: Bank, lang: WarmLang, vars: Vars = {}): string =>
  fill(rng.pick(source[lang]), vars);

export const join = (...parts: readonly (string | undefined)[]): string =>
  parts.filter((part): part is string => part !== undefined && part !== '').join(' ');

export const SEGMENTS = ['consumer', 'sme', 'enterprise'] as const;
export type Segment = (typeof SEGMENTS)[number];

export const WARM_ROWS = 150;
export const GERMAN_ROWS = 12;
export const SPANISH_ROWS = 10;

/**
 * Chooses the German and Spanish rows group by group (usually per label), so the language slice
 * stays independent of the label.
 */
export function assignLanguages<T>(
  rng: Rng,
  items: readonly T[],
  groupOf: (item: T) => string,
  counts: { de: number; es: number } = { de: GERMAN_ROWS, es: SPANISH_ROWS },
): WarmLang[] {
  const groups = new Map<string, number[]>();
  items.forEach((item, index) => {
    const key = groupOf(item);
    groups.set(key, [...(groups.get(key) ?? []), index]);
  });
  const sizes = [...groups].map(([key, members]) => [key, members.length] as const);
  const german = new Map(allocate(counts.de, sizes));
  const spanish = new Map(allocate(counts.es, sizes));
  const languages: WarmLang[] = items.map(() => 'en');
  for (const [key, members] of groups) {
    const shuffled = rng.shuffle(members);
    const de = german.get(key) ?? 0;
    const es = Math.min(spanish.get(key) ?? 0, Math.max(0, shuffled.length - de));
    shuffled.slice(0, de).forEach((index) => {
      languages[index] = 'de';
    });
    shuffled.slice(de, de + es).forEach((index) => {
      languages[index] = 'es';
    });
  }
  return languages;
}

const SPANISH_SPEAKING_REGIONS = REGION_WEIGHTS.filter(([region]) => region !== 'apac');

export function regionFor(rng: Rng, lang: WarmLang): Region {
  if (lang === 'de') return 'emea';
  if (lang === 'es') return rng.weighted(SPANISH_SPEAKING_REGIONS);
  return rng.weighted(REGION_WEIGHTS);
}

export const WEEKDAYS: Bank = bank(
  ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
  ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag'],
  ['lunes', 'martes', 'miércoles', 'jueves', 'viernes'],
);

export const COUNT_WORDS: Bank = bank(
  ['two', 'three', 'four', 'five'],
  ['zwei', 'drei', 'vier', 'fünf'],
  ['dos', 'tres', 'cuatro', 'cinco'],
);

/** 1200 -> "$1,200" (en) or "1.200 USD" (de, es), without relying on the runtime locale. */
export function money(value: number, lang: WarmLang): string {
  const digits = String(Math.round(Math.abs(value)));
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'en' ? ',' : '.');
  return lang === 'en' ? `$${grouped}` : `${grouped} USD`;
}

export type Tone = 'calm' | 'polite' | 'angry' | 'urgent';
export type ToneWeights = readonly (readonly [Tone, number])[];

export const TONE_LINES: Readonly<Record<Exclude<Tone, 'calm'>, Bank>> = {
  polite: bank(
    [
      'Thanks for your help.',
      'I would really appreciate a quick look.',
      'Sorry to bother you with this.',
      'No rush, but an update would be great.',
      'Thank you for taking care of this.',
      'Much appreciated.',
      'Sorry for the trouble.',
      'I appreciate any help you can give.',
      'Thank you for your patience.',
      'Hope you can help.',
      'Thanks so much for looking into it.',
    ],
    [
      'Vielen Dank für Ihre Hilfe.',
      'Entschuldigen Sie die Umstände.',
      'Ich wäre für eine kurze Rückmeldung dankbar.',
      'Danke schon einmal für Ihre Mühe.',
      'Es eilt nicht, aber über eine Antwort würde ich mich freuen.',
      'Ich hoffe, Sie können mir helfen.',
    ],
    [
      'Gracias por su ayuda.',
      'Perdonen las molestias.',
      'Les agradecería una respuesta cuando puedan.',
      'No hay prisa, pero agradecería una respuesta.',
      'Gracias de antemano por su paciencia.',
      'Espero que puedan ayudarme.',
    ],
  ),
  angry: bank(
    [
      'This is ridiculous.',
      'I am really annoyed at this point.',
      'Honestly this is the worst service I have had in a long time.',
      'How hard can it be?',
      'Unacceptable.',
      'I am fed up with this.',
      'I expected much better from you.',
      'This keeps happening.',
      'Not good enough.',
      'Seriously?',
      'What a mess.',
      'I have had enough of this.',
    ],
    [
      'Das ist wirklich ärgerlich.',
      'Ich bin ehrlich gesagt ziemlich verärgert.',
      'So geht das nicht.',
      'Das passiert nicht zum ersten Mal.',
      'Ich hätte mehr von Ihnen erwartet.',
      'Langsam reicht es mir.',
    ],
    [
      'Esto es una vergüenza.',
      'Todo esto me parece muy mal.',
      'No es aceptable.',
      'Esto pasa una y otra vez.',
      'Esperaba mucho más de ustedes.',
      'Ya no puedo más con esto.',
    ],
  ),
  urgent: bank(
    [
      'Please answer today.',
      'I need this sorted as soon as possible.',
      'This is urgent.',
      'I need an answer before the end of the day.',
      'Please get back to me quickly.',
      'Time is short.',
      'This cannot wait much longer.',
      'Please prioritise this one.',
      'Every hour counts here.',
      'I need to know today.',
    ],
    [
      'Bitte antworten Sie noch heute.',
      'Das ist dringend.',
      'Ich brauche so schnell wie möglich eine Antwort.',
      'Das kann nicht mehr lange warten.',
      'Bitte kümmern Sie sich vorrangig darum.',
      'Es zählt jede Stunde.',
    ],
    [
      'Por favor, respondan hoy.',
      'Es urgente.',
      'Necesito una respuesta lo antes posible.',
      'Esto no puede esperar mucho más.',
      'Por favor, denle prioridad.',
      'Cada hora cuenta.',
    ],
  ),
};

export const GREETINGS: Bank = bank(
  [
    'Hi!',
    'Hello.',
    'Hi there.',
    'Good morning.',
    'Dear support team,',
    'Hello team,',
    'Hey,',
    'Hi,',
    'Good afternoon,',
    'Good evening.',
    'Hi all,',
    'Greetings,',
    'Hello support,',
    'Dear customer service,',
  ],
  [
    'Hallo!',
    'Guten Tag.',
    'Sehr geehrte Damen und Herren,',
    'Hallo zusammen.',
    'Guten Morgen.',
    'Liebes Support-Team,',
    'Moin,',
    'Guten Abend.',
  ],
  [
    'Hola.',
    'Buenos días.',
    'Estimado equipo,',
    'Hola, buenas tardes.',
    'Buenas.',
    'Hola a todos,',
    'Buenas tardes.',
    'Saludos,',
  ],
);

export const CLOSERS: Bank = bank(
  [
    'Thanks.',
    'Thank you.',
    'Thanks in advance.',
    'Regards.',
    'Cheers.',
    'Many thanks.',
    'Thank you for your help.',
    'Best regards.',
    'Kind regards.',
    'Thanks a lot.',
    'Appreciate it.',
    'Thank you in advance.',
    'With thanks.',
    'Speak soon.',
    'Warm regards.',
    'Have a good day.',
  ],
  [
    'Danke.',
    'Vielen Dank.',
    'Danke im Voraus.',
    'Freundliche Grüße.',
    'Viele Grüße.',
    'Beste Grüße.',
    'Mit freundlichen Grüßen.',
    'Danke für Ihre Hilfe.',
  ],
  [
    'Gracias.',
    'Muchas gracias.',
    'Gracias de antemano.',
    'Saludos.',
    'Un saludo.',
    'Quedo a la espera.',
    'Gracias por su ayuda.',
    'Atentamente.',
  ],
);

export const CHAT_GREETINGS: Bank = bank(
  ['Hi!', 'Hello!', 'Hey there.', 'Hi,', 'Hello,', 'Hey,', 'Hi there!', 'Hiya,'],
  ['Hallo!', 'Hi,', 'Guten Tag!', 'Hallo,', 'Moin!'],
  ['¡Hola!', 'Hola,', '¡Buenas!', 'Buenas,', 'Hola, buenas.'],
);

/** German capitalises nouns, so only these function words may lose their capital after a comma. */
const GERMAN_STARTERS =
  /^(Ich|Wir|Mein|Meine|Meiner|Unser|Unsere|Ihr|Ihre|Bitte|Könnten|Könnte|Können|Kann|Wo|Wann|Warum|Wie|Es|Seit|Nach|Gestern|Heute|Die|Der|Das|Dies|Diese|Ist|Hat|Habe|Haben|Wurde|Leider|Noch|Schon|Außerdem|Dann|Beim|Bei|Im|In|Auf|Aus|Zum|Zur|Vor|Per|Nur|Für|Was|Wer|Wenn|Weil|Kein|Keine|Und|Aber|Falls|Ein|Eine|Einige|Alle|Jede|Jeder|Jedes|Nichts|Niemand|Trotzdem|Mehrere|Viele|Bisher|Von|Etwa|Aktuell|Hier|Ohne|Mit|Zwei|Drei|Vier|Fünf|Sehr|Gerade|Immer|Da|Dort|Auch|Jetzt|Inzwischen|Offenbar|Anscheinend|Vermutlich)(?=\s)/;
const KEEP_CAPITAL = new Set([
  'I',
  'Depot',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
]);

/** "Hi," + "Where is it?" reads better as "Hi, where is it?"; names and German nouns keep their capital. */
export function withGreeting(greeting: string, text: string, lang: WarmLang): string {
  if (!greeting.endsWith(',')) return `${greeting} ${text}`;
  const lowered =
    lang === 'de'
      ? text.replace(GERMAN_STARTERS, (word) => word.toLowerCase())
      : text
          .replace(/^[A-ZÁÉÍÓÚÑ][a-záéíóúñü']*(?=\s)/, (word) =>
            KEEP_CAPITAL.has(word) || word.startsWith("I'") ? word : word.toLowerCase(),
          )
          .replace(/^¿([A-ZÁÉÍÓÚ])/, (_match, letter: string) => `¿${letter.toLowerCase()}`);
  return `${greeting} ${lowered}`;
}

export interface Part {
  readonly text: string;
  /** A part with a rank can be shed when the message runs past the sentence budget; highest rank goes first. */
  readonly drop?: number;
}

export const sentenceCount = (text: string): number =>
  text.split(/(?<=[.!?])\s+/).filter((sentence) => sentence.trim() !== '').length;

/** Joins the parts in order, shedding ranked ones until the message fits the sentence budget. */
export function fitParts(parts: readonly Part[], maxSentences = 6): string {
  const kept = parts.filter((part) => part.text !== '');
  const render = (): string => kept.map((part) => part.text).join(' ');
  while (sentenceCount(render()) > maxSentences) {
    let target = -1;
    let rank = -1;
    kept.forEach((part, index) => {
      if (part.drop !== undefined && part.drop >= rank) {
        rank = part.drop;
        target = index;
      }
    });
    if (target < 0) break;
    kept.splice(target, 1);
  }
  return render();
}

const FILLERS: Record<WarmLang, readonly string[]> = {
  en: ['um', 'uh', 'so', 'yeah', 'like'],
  de: ['äh', 'also', 'ja', 'ähm'],
  es: ['eh', 'bueno', 'pues', 'este'],
};

const OPENERS: Record<WarmLang, readonly string[]> = {
  en: ['hi', 'hello', 'yeah hi', 'um hi', 'good morning', 'hi there'],
  de: ['hallo', 'ja hallo', 'guten tag', 'äh hallo'],
  es: ['hola', 'buenas', 'hola buenos días', 'eh hola'],
};

/** Fillers go before function words, where a speaker would pause, never inside a noun phrase. */
const PAUSE_BEFORE: Record<WarmLang, ReadonlySet<string>> = {
  en: new Set(
    'the a an it is i we my our can could please and but so because if when that they there this was has have not also nobody what where how do does'.split(
      ' ',
    ),
  ),
  de: new Set(
    'der die das ich wir mein ist und aber weil wenn bitte kann können es nicht auch ob wo wann wie was hat'.split(
      ' ',
    ),
  ),
  es: new Set(
    'el la los las mi es y pero porque si cuando que no ya por hay yo necesito puedo pueden qué dónde cómo'.split(
      ' ',
    ),
  ),
};

/** Speech-to-text look: lower case, no punctuation, a few fillers. */
export function asTranscript(rng: Rng, text: string, lang: WarmLang): string {
  const words = text
    .toLowerCase()
    .replace(/[,!?;:¿¡]|(?<!\d)\.|\.(?!\d)/g, '')
    .split(/\s+/)
    .filter((word) => word !== '');
  const out: string[] = [rng.pick(OPENERS[lang])];
  words.forEach((word, index) => {
    if (index > 2 && PAUSE_BEFORE[lang].has(word) && rng.chance(0.14)) {
      out.push(rng.pick(FILLERS[lang]));
    }
    out.push(word);
  });
  return out.join(' ');
}

/** Chat style: sentence-initial capitals dropped, no final full stop. */
export const casual = (text: string): string =>
  text
    .replace(
      /(^|[.!?]\s+)([A-ZÄÖÜ])(?=[a-zäöüß])/g,
      (_match, lead: string, letter: string) => `${lead}${letter.toLowerCase()}`,
    )
    .replace(/\.$/, '');

/** One transposed, dropped or doubled letter inside a plain lower-case word. */
export function typo(rng: Rng, text: string): string {
  const words = text.split(' ');
  const candidates = words.flatMap((word, index) => (/^[a-z]{5,}$/.test(word) ? [index] : []));
  if (candidates.length === 0) return text;
  const index = rng.pick(candidates);
  const word = words[index] ?? '';
  const at = rng.int(1, word.length - 3);
  const kind = rng.int(0, 2);
  const changed =
    kind === 0
      ? `${word.slice(0, at)}${word.charAt(at + 1)}${word.charAt(at)}${word.slice(at + 2)}`
      : kind === 1
        ? `${word.slice(0, at)}${word.slice(at + 1)}`
        : `${word.slice(0, at)}${word.charAt(at)}${word.slice(at)}`;
  words[index] = changed;
  return words.join(' ');
}

/** How a message was written down: formal mail, chat, call transcript or a portal form. */
export type Style = 'email' | 'chat' | 'phone' | 'form';

export function applyStyle(
  rng: Rng,
  text: string,
  options: { lang: WarmLang; style: Style; tone: Tone },
): string {
  const { lang, style, tone } = options;
  if (style === 'phone') return asTranscript(rng, text, lang);
  let result = style === 'chat' && rng.chance(0.55) ? casual(text) : text;
  if (tone === 'angry' && style !== 'form' && rng.chance(style === 'chat' ? 0.25 : 0.1)) {
    return result.toUpperCase();
  }
  if (rng.chance(style === 'chat' ? 0.16 : 0.07)) result = typo(rng, result);
  return result;
}

export function pickTone(rng: Rng, weights: ToneWeights): Tone {
  return rng.weighted(weights);
}

/** Capitalised first letter, for sentences assembled from lower-case parts. */
export const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export const plural = (count: number, one: string, many: string): string =>
  count === 1 ? one : many;
