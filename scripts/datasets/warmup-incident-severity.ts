import { createRng, type DatasetField, type Rng } from '@shared/index';
import { AMBIGUITY_NOTE, SLICE_NOTE } from './cards';
import {
  amount,
  countBy,
  describeCounts,
  field,
  finalizeDataset,
  formatId,
  percent,
  planRecords,
  roundTo,
  seedFor,
  type DatasetBuild,
  type Difficulty,
  type PlanEntry,
  type Quota,
  type RawRecord,
} from './common';
import { fill, type Vars } from './text';
import { companyName, depotName } from './vocab';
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
  CHAT_GREETINGS,
  CLOSERS,
  GREETINGS,
  TONE_LINES,
  applyStyle,
  assignLanguages,
  fitParts,
  pickTone,
  regionFor,
  say,
  withGreeting,
  type Bank,
  type Part,
  type Style,
  type Tone,
  type ToneWeights,
  type WarmLang,
} from './warmup-common';
import {
  INCIDENT_ARCHETYPES,
  INCIDENT_TEXT,
  type IncidentArchetype,
} from './warmup-incident-severity-archetypes';
import {
  ALERT_PREFIX,
  CALM_CUES,
  COVERED_NOTES,
  CUSTOMER_SCOPE,
  DURATION_ALERT,
  DURATION_CUSTOMER,
  DURATION_OPS,
  NO_WORKAROUND,
  OPS_GREETINGS,
  OPS_LINES,
  SCALE_ALERT,
  SCALE_OPS,
  SCARY_CUES,
  SERVICE_LABEL,
  SYSTEM_EFFECT,
  TREND,
  TREND_ALERT,
  WORKAROUND_ALERT,
  WORKAROUND_GENERIC,
  type BusinessLine,
  type IncidentSource,
  type IncidentSystem,
  type IncidentText,
  type ScaleBanks,
  type Trend,
} from './warmup-incident-severity-text';

export const INCIDENT_SEVERITY_ID = 'incident-severity';

type Weights<T> = readonly (readonly [T, number])[];
type Severity = 0 | 1 | 2 | 3;

const SEVERITY_NAMES = ['minor', 'moderate', 'major', 'critical'] as const;

/** A log-normal draw for a count of customers or minutes. */
interface Dist {
  readonly median: number;
  readonly sigma: number;
  readonly min: number;
  readonly max: number;
  /** Chance that no customer impact is known at all. */
  readonly none: number;
}

const dist = (median: number, sigma: number, min: number, max: number, none = 0): Dist => ({
  median,
  sigma,
  min,
  max,
  none,
});

/** What changes on a hard row: the numbers drift towards another severity level. */
interface HardOverride {
  readonly customers?: Dist;
  readonly sites?: readonly [number, number];
  readonly minutes?: Dist;
  readonly workaround?: number;
}

interface IncidentSpec {
  readonly severity: Severity;
  /** Chance that the on-call engineer is paged. */
  readonly page: number;
  readonly systems: Weights<IncidentSystem>;
  readonly customers: Dist;
  readonly sites: readonly [number, number];
  readonly minutes: Dist;
  /** Chance that a workaround is available. */
  readonly workaround: number;
  readonly hard?: HardOverride;
  /** Replaces the severity-based defaults, so the borderline pair cannot be told apart by wording. */
  readonly trend?: Weights<Trend>;
  readonly tones?: ToneWeights;
}

const only = (system: IncidentSystem): Weights<IncidentSystem> => [[system, 1]];

const MINUTES_MINOR = dist(300, 0.9, 20, 2880);
const MINUTES_MODERATE = dist(120, 0.9, 15, 1440);
const MINUTES_MAJOR = dist(70, 0.9, 10, 720);
const MINUTES_CRITICAL = dist(40, 0.8, 8, 360);
const MINUTES_GROWING = dist(90, 0.6, 30, 300);
const MINUTES_BORDERLINE = dist(75, 0.7, 15, 600);

const BORDERLINE_SYSTEMS: Weights<IncidentSystem> = [
  ['warehouse_scanners', 60],
  ['tracking_api', 40],
];
const BORDERLINE_TREND: Weights<Trend> = [
  ['stable', 45],
  ['growing', 30],
  ['recovering', 25],
];
const BORDERLINE_TONES: ToneWeights = [
  ['calm', 50],
  ['polite', 10],
  ['urgent', 25],
  ['angry', 15],
];

const SPECS: Readonly<Record<IncidentArchetype, IncidentSpec>> = {
  cosmetic_ui_glitch: {
    severity: 0,
    page: 0,
    systems: only('customer_portal'),
    customers: dist(30, 1.2, 3, 300, 0.5),
    sites: [0, 0],
    minutes: MINUTES_MINOR,
    workaround: 0.9,
    hard: { customers: dist(3500, 0.6, 800, 9000) },
  },
  printer_jam_single: {
    severity: 0,
    page: 0,
    systems: only('label_printing'),
    customers: dist(8, 0.8, 2, 40, 0.85),
    sites: [1, 1],
    minutes: MINUTES_MINOR,
    workaround: 1,
  },
  slow_report_export: {
    severity: 0,
    page: 0,
    systems: only('customer_portal'),
    customers: dist(25, 1, 3, 200, 0.3),
    sites: [0, 0],
    minutes: MINUTES_MINOR,
    workaround: 0.7,
  },
  scanner_battery_single: {
    severity: 0,
    page: 0,
    systems: only('warehouse_scanners'),
    customers: dist(6, 0.8, 2, 30, 0.9),
    sites: [1, 1],
    minutes: MINUTES_MINOR,
    workaround: 1,
  },
  flapping_alert_noise: {
    severity: 0,
    page: 0,
    systems: [
      ['tracking_api', 40],
      ['warehouse_scanners', 40],
      ['customer_portal', 10],
      ['dispatch_app', 10],
    ],
    customers: dist(10, 1, 2, 60, 0.85),
    sites: [0, 1],
    minutes: MINUTES_MINOR,
    workaround: 0.6,
    hard: { customers: dist(2500, 0.8, 300, 9000) },
  },
  scan_sync_delay_minor: {
    severity: 1,
    page: 0,
    systems: only('warehouse_scanners'),
    customers: dist(250, 1.1, 20, 3000, 0.2),
    sites: [1, 4],
    minutes: MINUTES_MODERATE,
    workaround: 0.6,
    hard: { customers: dist(1400, 0.5, 400, 5000) },
  },
  route_planner_slow: {
    severity: 1,
    page: 0,
    systems: only('route_planner'),
    customers: dist(180, 1, 20, 1500, 0.3),
    sites: [1, 4],
    minutes: MINUTES_MODERATE,
    workaround: 0.6,
  },
  tracking_events_delayed: {
    severity: 1,
    page: 0,
    systems: only('tracking_api'),
    customers: dist(450, 1.1, 40, 5000),
    sites: [0, 0],
    minutes: MINUTES_MODERATE,
    workaround: 0.35,
    hard: { customers: dist(2500, 0.5, 800, 7000) },
  },
  portal_login_errors_some: {
    severity: 1,
    page: 0,
    systems: only('customer_portal'),
    customers: dist(150, 1.2, 15, 3000),
    sites: [0, 0],
    minutes: MINUTES_MODERATE,
    workaround: 0.75,
  },
  label_quality_site: {
    severity: 1,
    page: 0,
    systems: only('label_printing'),
    customers: dist(120, 1.1, 10, 1500, 0.15),
    sites: [1, 2],
    minutes: MINUTES_MODERATE,
    workaround: 0.85,
    hard: { customers: dist(700, 0.5, 250, 2500) },
  },
  dispatch_sync_lag: {
    severity: 1,
    page: 0,
    systems: only('dispatch_app'),
    customers: dist(300, 1.1, 20, 3000, 0.25),
    sites: [2, 5],
    minutes: MINUTES_MODERATE,
    workaround: 0.75,
  },
  portal_feature_broken: {
    severity: 1,
    page: 0,
    systems: only('customer_portal'),
    customers: dist(100, 1.2, 10, 2000),
    sites: [0, 0],
    minutes: MINUTES_MODERATE,
    workaround: 0.7,
  },
  scary_but_isolated: {
    severity: 1,
    page: 0,
    systems: only('warehouse_scanners'),
    customers: dist(300, 0.8, 30, 1500),
    sites: [1, 1],
    minutes: MINUTES_MODERATE,
    workaround: 1,
  },
  escalating_minor_capacity: {
    severity: 1,
    page: 1,
    systems: [
      ['tracking_api', 30],
      ['route_planner', 25],
      ['dispatch_app', 25],
      ['customer_portal', 20],
    ],
    customers: dist(120, 1, 15, 1200),
    sites: [0, 2],
    minutes: MINUTES_GROWING,
    workaround: 0.3,
    hard: { customers: dist(1, 1, 0, 0, 1) },
    trend: [['growing', 1]],
  },
  borderline_moderate: {
    severity: 1,
    page: 0,
    systems: BORDERLINE_SYSTEMS,
    customers: dist(900, 0.5, 400, 2000),
    sites: [2, 4],
    minutes: MINUTES_BORDERLINE,
    workaround: 0,
    trend: BORDERLINE_TREND,
    tones: BORDERLINE_TONES,
  },
  scanners_down_one_hub: {
    severity: 2,
    page: 0.7,
    systems: only('warehouse_scanners'),
    customers: dist(2200, 0.9, 300, 12000, 0.1),
    sites: [1, 3],
    minutes: MINUTES_MAJOR,
    workaround: 0.3,
  },
  tracking_api_errors_elevated: {
    severity: 2,
    page: 0.65,
    systems: only('tracking_api'),
    customers: dist(4500, 1, 600, 25000),
    sites: [0, 0],
    minutes: MINUTES_MAJOR,
    workaround: 0.2,
  },
  route_planner_fails_peak: {
    severity: 2,
    page: 0.75,
    systems: only('route_planner'),
    customers: dist(2800, 1, 400, 15000, 0.08),
    sites: [3, 8],
    minutes: MINUTES_MAJOR,
    workaround: 0.3,
    hard: { customers: dist(600, 0.6, 150, 1800) },
  },
  portal_outage_region: {
    severity: 2,
    page: 0.6,
    systems: only('customer_portal'),
    customers: dist(3500, 1, 400, 20000),
    sites: [0, 0],
    minutes: MINUTES_MAJOR,
    workaround: 0.2,
  },
  label_printing_multi_site: {
    severity: 2,
    page: 0.6,
    systems: only('label_printing'),
    customers: dist(2000, 0.9, 300, 9000, 0.1),
    sites: [3, 6],
    minutes: MINUTES_MAJOR,
    workaround: 0.3,
    hard: { customers: dist(450, 0.6, 150, 1200) },
  },
  dispatch_crash_after_update: {
    severity: 2,
    page: 0.8,
    systems: only('dispatch_app'),
    customers: dist(4000, 0.9, 500, 18000, 0.08),
    sites: [4, 10],
    minutes: MINUTES_MAJOR,
    workaround: 0.25,
  },
  small_scope_critical_customer: {
    severity: 2,
    page: 0.8,
    systems: [
      ['tracking_api', 60],
      ['warehouse_scanners', 40],
    ],
    customers: dist(3, 0.5, 2, 12),
    sites: [1, 2],
    minutes: MINUTES_MAJOR,
    workaround: 0.1,
  },
  major_with_workaround: {
    severity: 2,
    page: 0,
    systems: [
      ['warehouse_scanners', 1],
      ['route_planner', 1],
      ['tracking_api', 1],
      ['customer_portal', 1],
      ['dispatch_app', 1],
    ],
    customers: dist(2500, 0.7, 600, 10000),
    sites: [3, 9],
    minutes: MINUTES_MAJOR,
    workaround: 1,
  },
  borderline_major: {
    severity: 2,
    page: 1,
    systems: BORDERLINE_SYSTEMS,
    customers: dist(900, 0.5, 400, 2000),
    sites: [2, 4],
    minutes: MINUTES_BORDERLINE,
    workaround: 0,
    trend: BORDERLINE_TREND,
    tones: BORDERLINE_TONES,
  },
  tracking_api_full_outage: {
    severity: 3,
    page: 0.95,
    systems: only('tracking_api'),
    customers: dist(14000, 0.7, 3000, 60000),
    sites: [0, 0],
    minutes: MINUTES_CRITICAL,
    workaround: 0.05,
    hard: { customers: dist(2800, 0.6, 600, 9000) },
  },
  core_system_down: {
    severity: 3,
    page: 0.95,
    systems: [
      ['warehouse_scanners', 35],
      ['route_planner', 25],
      ['dispatch_app', 25],
      ['label_printing', 15],
    ],
    customers: dist(12000, 0.8, 1500, 50000, 0.1),
    sites: [8, 20],
    minutes: MINUTES_CRITICAL,
    workaround: 0.05,
    hard: {
      customers: dist(400, 0.8, 60, 2500),
      sites: [1, 3],
      minutes: dist(10, 0.5, 3, 30),
    },
  },
  portal_outage_global: {
    severity: 3,
    page: 0.95,
    systems: only('customer_portal'),
    customers: dist(16000, 0.7, 3500, 70000),
    sites: [0, 0],
    minutes: MINUTES_CRITICAL,
    workaround: 0.08,
    hard: { customers: dist(700, 0.8, 100, 3000), minutes: dist(8, 0.5, 3, 25) },
  },
};

/** Archetype, then the exact number of easy, medium and hard incidents. */
const INCIDENT_QUOTAS: readonly Quota<IncidentArchetype>[] = [
  ['cosmetic_ui_glitch', 3, 2, 2],
  ['printer_jam_single', 4, 3, 0],
  ['slow_report_export', 3, 2, 0],
  ['scanner_battery_single', 3, 2, 0],
  ['flapping_alert_noise', 3, 3, 2],
  ['scan_sync_delay_minor', 3, 2, 1],
  ['route_planner_slow', 3, 2, 0],
  ['tracking_events_delayed', 3, 3, 1],
  ['portal_login_errors_some', 3, 3, 0],
  ['label_quality_site', 3, 2, 1],
  ['dispatch_sync_lag', 3, 3, 0],
  ['portal_feature_broken', 2, 2, 0],
  ['scary_but_isolated', 0, 1, 3],
  ['escalating_minor_capacity', 1, 1, 3],
  ['borderline_moderate', 0, 0, 3],
  ['scanners_down_one_hub', 3, 3, 0],
  ['tracking_api_errors_elevated', 3, 3, 0],
  ['route_planner_fails_peak', 3, 2, 1],
  ['portal_outage_region', 3, 2, 0],
  ['label_printing_multi_site', 3, 2, 1],
  ['dispatch_crash_after_update', 3, 2, 0],
  ['small_scope_critical_customer', 0, 1, 2],
  ['major_with_workaround', 0, 1, 3],
  ['borderline_major', 0, 0, 3],
  ['tracking_api_full_outage', 3, 2, 1],
  ['core_system_down', 5, 3, 2],
  ['portal_outage_global', 2, 2, 2],
];

const LINE_WEIGHTS: Readonly<Record<IncidentSystem, Weights<BusinessLine>>> = {
  warehouse_scanners: [
    ['warehousing', 45],
    ['parcel', 25],
    ['freight', 20],
    ['ecommerce', 10],
  ],
  route_planner: [
    ['parcel', 45],
    ['freight', 40],
    ['ecommerce', 10],
    ['warehousing', 5],
  ],
  tracking_api: [
    ['parcel', 40],
    ['ecommerce', 30],
    ['freight', 20],
    ['warehousing', 10],
  ],
  label_printing: [
    ['warehousing', 35],
    ['parcel', 30],
    ['ecommerce', 25],
    ['freight', 10],
  ],
  customer_portal: [
    ['ecommerce', 40],
    ['parcel', 30],
    ['freight', 20],
    ['warehousing', 10],
  ],
  dispatch_app: [
    ['parcel', 45],
    ['freight', 40],
    ['ecommerce', 10],
    ['warehousing', 5],
  ],
};

const TREND_WEIGHTS: Readonly<Record<Severity, Weights<Trend>>> = {
  0: [
    ['stable', 55],
    ['recovering', 40],
    ['growing', 5],
  ],
  1: [
    ['stable', 50],
    ['recovering', 25],
    ['growing', 25],
  ],
  2: [
    ['stable', 45],
    ['growing', 35],
    ['recovering', 20],
  ],
  3: [
    ['growing', 50],
    ['stable', 45],
    ['recovering', 5],
  ],
};

/** Tone only weakly follows severity; on hard rows it points the other way. */
const OPS_TONES: Readonly<Record<Severity, ToneWeights>> = {
  0: [
    ['calm', 70],
    ['polite', 15],
    ['urgent', 5],
    ['angry', 10],
  ],
  1: [
    ['calm', 55],
    ['polite', 15],
    ['urgent', 15],
    ['angry', 15],
  ],
  2: [
    ['calm', 35],
    ['polite', 5],
    ['urgent', 35],
    ['angry', 25],
  ],
  3: [
    ['calm', 30],
    ['urgent', 45],
    ['angry', 25],
  ],
};

const CUSTOMER_TONES: Readonly<Record<Severity, ToneWeights>> = {
  0: [
    ['calm', 55],
    ['polite', 30],
    ['angry', 10],
    ['urgent', 5],
  ],
  1: [
    ['calm', 50],
    ['polite', 25],
    ['angry', 15],
    ['urgent', 10],
  ],
  2: [
    ['calm', 30],
    ['polite', 10],
    ['angry', 30],
    ['urgent', 30],
  ],
  3: [
    ['calm', 25],
    ['polite', 5],
    ['angry', 35],
    ['urgent', 35],
  ],
};

const HARD_LOW_TONES: ToneWeights = [
  ['urgent', 40],
  ['angry', 40],
  ['calm', 20],
];
const HARD_HIGH_TONES: ToneWeights = [
  ['calm', 70],
  ['polite', 20],
  ['urgent', 10],
];

const OPS_STYLES: Weights<Style> = [
  ['email', 45],
  ['chat', 35],
  ['form', 20],
];
const CUSTOMER_STYLES: Weights<Style> = [
  ['email', 45],
  ['chat', 30],
  ['form', 15],
  ['phone', 10],
];

interface StyleChances {
  readonly greeting: Readonly<Record<Style, number>>;
  readonly closer: Readonly<Record<Style, number>>;
  readonly toneLine: Readonly<Record<Style, number>>;
}

const OPS_CHANCES: StyleChances = {
  greeting: { email: 0.5, chat: 0.35, phone: 0, form: 0 },
  closer: { email: 0.3, chat: 0.1, phone: 0, form: 0 },
  toneLine: { email: 0.8, chat: 0.8, phone: 0.6, form: 0.5 },
};
const CUSTOMER_CHANCES: StyleChances = {
  greeting: { email: 0.75, chat: 0.4, phone: 0, form: 0 },
  closer: { email: 0.6, chat: 0.12, phone: 0.2, form: 0 },
  toneLine: { email: 0.85, chat: 0.85, phone: 0.7, form: 0.5 },
};

const TITLE_PREFIXES: Readonly<Record<WarmLang, readonly string[]>> = {
  en: ['[Alert] ', '[Monitor] ', 'ALERT: '],
  de: ['[Alarm] ', 'ALARM: '],
  es: ['[Alerta] ', 'ALERTA: '],
};

/** Archetypes whose wording already contradicts a cue, or must read the same at both severities. */
const NO_CUES: ReadonlySet<IncidentArchetype> = new Set<IncidentArchetype>([
  'escalating_minor_capacity',
  'borderline_moderate',
  'borderline_major',
  'tracking_api_full_outage',
  'scanners_down_one_hub',
  'tracking_api_errors_elevated',
  'portal_outage_region',
  'dispatch_crash_after_update',
]);

/** Customer texts that already say when it started, so no second duration is added. */
const CUSTOMER_STATES_TIME: ReadonlySet<IncidentArchetype> = new Set<IncidentArchetype>([
  'tracking_events_delayed',
  'tracking_api_errors_elevated',
  'portal_outage_region',
  'borderline_moderate',
  'borderline_major',
  'small_scope_critical_customer',
]);

const FALLBACK_NOTE = /fallback|Ausweichl|alternativa/i;

/** Wording that would clash with a second, generated duration. */
const TIME_CLAIM =
  /\b(?:this morning|last night|yesterday|this afternoon|heute (?:früh|Morgen)|gestern|esta (?:mañana|tarde)|anoche|ayer)\b/i;
const WORKAROUND_CLAIM =
  /workaround|fallback|by hand|manual|spare|reprint|Ausweich|von Hand|manuell|Ersatz|daneben|nebenan|neu drucken|solución|alternativ|a mano|repuesto|al lado|reimprim/i;
const SCOPE_CLAIM =
  /\b(?:same|others|colleagues|everyone|everybody|several|multiple|mismo|compañeros|varios|varias|Kollegen|mehrere|alle)\b/i;

/** How many sentences a description is cut down to; the optional parts with the highest rank go first. */
const LENGTH_TARGETS: Weights<number> = [
  [1, 8],
  [2, 20],
  [3, 28],
  [4, 24],
  [5, 14],
  [6, 6],
];
const ALERT_LENGTH_TARGETS: Weights<number> = [
  [2, 10],
  [3, 34],
  [4, 32],
  [5, 18],
  [6, 6],
];

const statesTime = (text: string, vars: Vars): boolean =>
  text.includes(String(vars.duration)) || TIME_CLAIM.test(text);

/** Picks by a shared draw, so a title and a description from parallel banks always match. */
function pickAt(source: Bank, lang: WarmLang, variant: number, vars: Vars): string {
  const lines = source[lang];
  return fill(lines[Math.min(lines.length - 1, Math.floor(variant * lines.length))] ?? '', vars);
}

/** Two significant digits: an estimate, not a count. */
function roundSignificant(value: number): number {
  if (value < 100) return Math.round(value);
  const magnitude = 10 ** (Math.floor(Math.log10(value)) - 1);
  return Math.round(value / magnitude) * magnitude;
}

function drawCustomers(rng: Rng, spread: Dist): number {
  if (spread.none > 0 && rng.chance(spread.none)) return 0;
  return Math.max(
    2,
    roundSignificant(amount(rng, spread.median, spread.sigma, spread.min, spread.max, 1)),
  );
}

function groupNumber(value: number, lang: WarmLang): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'en' ? ',' : '.');
}

function sitesPhrase(count: number, lang: WarmLang): string {
  if (lang === 'de') return `${count} ${count === 1 ? 'Standort' : 'Standorte'}`;
  if (lang === 'es') return `${count} ${count === 1 ? 'centro' : 'centros'}`;
  return `${count} ${count === 1 ? 'depot' : 'depots'}`;
}

/** The phrase follows "about", "for" or "seit", so it carries no qualifier of its own. */
function durationPhrase(minutes: number, lang: WarmLang): string {
  if (minutes < 60) {
    return `${minutes} ${lang === 'en' ? 'minutes' : lang === 'de' ? 'Minuten' : 'minutos'}`;
  }
  if (minutes < 90) return lang === 'en' ? 'an hour' : lang === 'de' ? 'einer Stunde' : 'una hora';
  if (minutes < 1320) {
    const hours = Math.round(minutes / 60);
    return `${hours} ${lang === 'en' ? 'hours' : lang === 'de' ? 'Stunden' : 'horas'}`;
  }
  const days = Math.round(minutes / 1440);
  if (days <= 1) return lang === 'en' ? 'a day' : lang === 'de' ? 'einem Tag' : 'un día';
  return `${days} ${lang === 'en' ? 'days' : lang === 'de' ? 'Tagen' : 'días'}`;
}

function scaleKey(customers: number, sites: number): keyof ScaleBanks {
  if (customers > 0 && sites > 0) return 'both';
  if (customers > 0) return 'customers';
  if (sites > 0) return 'sites';
  return 'none';
}

interface Context {
  readonly archetype: IncidentArchetype;
  readonly difficulty: Difficulty;
  readonly spec: IncidentSpec;
  readonly text: IncidentText;
  readonly hard: boolean;
  readonly lang: WarmLang;
  readonly system: IncidentSystem;
  readonly source: IncidentSource;
  readonly customers: number;
  readonly sites: number;
  readonly workaround: boolean;
  /** A major or critical incident that is deliberately not paged, with the reason in the text. */
  readonly covered: boolean;
  readonly trend: Trend;
  /** One draw per row, shared by the title and the description when their banks run in parallel. */
  readonly variant: number;
  readonly vars: Vars;
}

function pickSource(rng: Rng, text: IncidentText, hard: boolean, covered: boolean): IncidentSource {
  if ((hard && text.hard !== undefined) || covered) return 'ops_report';
  const alert = text.alert !== undefined;
  const customer = text.customer !== undefined;
  if (alert && customer) {
    return rng.weighted<IncidentSource>([
      ['ops_report', 40],
      ['monitoring_alert', 30],
      ['customer_report', 30],
    ]);
  }
  if (alert) {
    return rng.weighted<IncidentSource>([
      ['ops_report', 60],
      ['monitoring_alert', 40],
    ]);
  }
  if (customer) {
    return rng.weighted<IncidentSource>([
      ['ops_report', 70],
      ['customer_report', 30],
    ]);
  }
  return 'ops_report';
}

function toneWeightsFor(
  spec: IncidentSpec,
  archetype: IncidentArchetype,
  hard: boolean,
  audience: 'ops' | 'customer',
): ToneWeights {
  if (spec.tones !== undefined) return spec.tones;
  if (hard) {
    return spec.severity >= 2 || archetype === 'escalating_minor_capacity'
      ? HARD_HIGH_TONES
      : HARD_LOW_TONES;
  }
  return (audience === 'ops' ? OPS_TONES : CUSTOMER_TONES)[spec.severity];
}

/** Why a major incident is not paged; a fallback is only offered when the row has one. */
function coveredNote(rng: Rng, lang: WarmLang, workaround: boolean): string {
  const notes = COVERED_NOTES[lang].filter((note) => workaround || !FALLBACK_NOTE.test(note));
  return rng.pick(notes);
}

/** A cue that makes a small incident sound big, or a big one sound harmless. */
function pickCue(rng: Rng, context: Context): string | undefined {
  if (NO_CUES.has(context.archetype)) return undefined;
  const chance = context.hard
    ? context.text.hard !== undefined
      ? 0.5
      : 0.9
    : context.difficulty === 'medium'
      ? 0.15
      : 0;
  if (!rng.chance(chance)) return undefined;
  return say(rng, context.spec.severity <= 1 ? SCARY_CUES : CALM_CUES, context.lang);
}

function withToneLine(rng: Rng, parts: Part[], line: Part): void {
  parts.splice(rng.chance(0.3) ? 1 : parts.length, 0, line);
}

function assemble(
  rng: Rng,
  parts: Part[],
  context: Context,
  style: Style,
  tone: Tone,
  chances: StyleChances,
  greetings: Bank,
): string {
  if (rng.chance(chances.closer[style])) {
    parts.push({ text: say(rng, CLOSERS, context.lang), drop: 7 });
  }
  const greeting = rng.chance(chances.greeting[style])
    ? say(rng, greetings, context.lang)
    : undefined;
  const target = rng.weighted(LENGTH_TARGETS);
  const budget = greeting !== undefined && !greeting.endsWith(',') ? target - 1 : target;
  const fitted = fitParts(parts, Math.max(1, budget));
  const written = greeting === undefined ? fitted : withGreeting(greeting, fitted, context.lang);
  return applyStyle(rng, written, { lang: context.lang, style, tone });
}

function composeAlert(rng: Rng, context: Context): string {
  const { lang, vars, text } = context;
  const core = say(rng, text.alert ?? text.ops, lang, vars);
  const parts: Part[] = [
    { text: rng.chance(0.6) ? `${say(rng, ALERT_PREFIX, lang)} ${core}` : core },
    {
      text: say(rng, SCALE_ALERT[scaleKey(context.customers, context.sites)], lang, vars),
      drop: 3,
    },
  ];
  if (!statesTime(core, vars) && rng.chance(0.85)) {
    parts.push({ text: say(rng, DURATION_ALERT, lang, vars), drop: 4 });
  }
  if (!WORKAROUND_CLAIM.test(core) && rng.chance(0.55)) {
    parts.push({
      text: say(rng, WORKAROUND_ALERT[context.workaround ? 'yes' : 'no'], lang),
      drop: 1,
    });
  }
  if (rng.chance(0.4)) parts.push({ text: say(rng, TREND_ALERT[context.trend], lang), drop: 5 });
  return fitParts(parts, rng.weighted(ALERT_LENGTH_TARGETS));
}

function composeOps(rng: Rng, context: Context): string {
  const { lang, vars, text, hard } = context;
  const style = rng.weighted(OPS_STYLES);
  const tone = pickTone(rng, toneWeightsFor(context.spec, context.archetype, hard, 'ops'));
  const base =
    hard && text.hard !== undefined
      ? pickAt(text.hard, lang, context.variant, vars)
      : say(rng, text.ops, lang, vars);
  const parts: Part[] = [{ text: base }];

  const effect = SYSTEM_EFFECT[context.system];
  if (
    context.archetype === 'core_system_down' &&
    !hard &&
    effect !== undefined &&
    rng.chance(0.5)
  ) {
    parts.push({ text: say(rng, effect, lang), drop: 6 });
  }
  if (rng.chance(0.7)) {
    parts.push({
      text: say(rng, SCALE_OPS[scaleKey(context.customers, context.sites)], lang, vars),
      drop: 3,
    });
  }
  if (!statesTime(base, vars) && rng.chance(0.6)) {
    parts.push({ text: say(rng, DURATION_OPS, lang, vars), drop: 4 });
  }
  const knowsWorkaround = WORKAROUND_CLAIM.test(base);
  if (context.workaround) {
    if (!knowsWorkaround && rng.chance(0.7)) {
      parts.push({ text: say(rng, text.workaround ?? WORKAROUND_GENERIC, lang, vars), drop: 1 });
    }
  } else if (!knowsWorkaround && rng.chance(0.5)) {
    parts.push({ text: say(rng, NO_WORKAROUND, lang), drop: 1 });
  }
  if (rng.chance(0.25)) parts.push({ text: say(rng, TREND[context.trend], lang), drop: 5 });
  if (context.covered || (context.archetype === 'major_with_workaround' && rng.chance(0.6))) {
    parts.push({ text: coveredNote(rng, lang, context.workaround) });
  }
  const cue = pickCue(rng, context);
  if (cue !== undefined) parts.push({ text: cue, drop: 2 });
  if (tone !== 'calm' && rng.chance(OPS_CHANCES.toneLine[style])) {
    withToneLine(rng, parts, { text: say(rng, OPS_LINES[tone], lang), drop: 6 });
  }
  return assemble(rng, parts, context, style, tone, OPS_CHANCES, OPS_GREETINGS);
}

function composeCustomer(rng: Rng, context: Context): string {
  const { lang, vars, text } = context;
  const style = rng.weighted(CUSTOMER_STYLES);
  const tone = pickTone(
    rng,
    toneWeightsFor(context.spec, context.archetype, context.hard, 'customer'),
  );
  const base = say(rng, text.customer ?? text.ops, lang, vars);
  const parts: Part[] = [{ text: base }];
  if (!CUSTOMER_STATES_TIME.has(context.archetype) && !statesTime(base, vars) && rng.chance(0.5)) {
    parts.push({ text: say(rng, DURATION_CUSTOMER, lang, vars), drop: 4 });
  }
  if (!SCOPE_CLAIM.test(base) && rng.chance(0.3)) {
    parts.push({ text: say(rng, CUSTOMER_SCOPE, lang), drop: 3 });
  }
  if (tone !== 'calm' && rng.chance(CUSTOMER_CHANCES.toneLine[style])) {
    withToneLine(rng, parts, { text: say(rng, TONE_LINES[tone], lang), drop: 5 });
  }
  const greetings = style === 'chat' ? CHAT_GREETINGS : GREETINGS;
  return assemble(rng, parts, context, style, tone, CUSTOMER_CHANCES, greetings);
}

function pickTitle(rng: Rng, context: Context): string {
  const { text, lang, vars } = context;
  const hardTitles = context.hard ? text.hardTitles : undefined;
  let title: string;
  if (hardTitles === undefined) {
    title = say(rng, text.titles, lang, vars);
  } else if (text.hard !== undefined && text.hard[lang].length === hardTitles[lang].length) {
    title = pickAt(hardTitles, lang, context.variant, vars);
  } else {
    title = say(rng, hardTitles, lang, vars);
  }
  if (context.source !== 'monitoring_alert' || !rng.chance(0.6)) return title;
  return `${rng.pick(TITLE_PREFIXES[lang])}${title}`;
}

function describe(rng: Rng, context: Context): string {
  if (context.source === 'monitoring_alert') return composeAlert(rng, context);
  if (context.source === 'customer_report') return composeCustomer(rng, context);
  return composeOps(rng, context);
}

function makeIncident(
  rng: Rng,
  id: string,
  entry: PlanEntry<IncidentArchetype>,
  lang: WarmLang,
): RawRecord {
  const { archetype, difficulty } = entry;
  const spec = SPECS[archetype];
  const text = INCIDENT_TEXT[archetype];
  const hard = difficulty === 'hard';
  const override = hard ? spec.hard : undefined;

  const system = rng.weighted(spec.systems);
  const customers = drawCustomers(rng, override?.customers ?? spec.customers);
  const [minSites, maxSites] = override?.sites ?? spec.sites;
  const sites = rng.int(minSites, maxSites);
  const spread = override?.minutes ?? spec.minutes;
  const minutes = amount(rng, spread.median, spread.sigma, spread.min, spread.max, 1);
  const workaround = rng.chance(override?.workaround ?? spec.workaround);
  const page = rng.chance(spec.page);
  const covered = spec.severity >= 2 && !page && archetype !== 'major_with_workaround';
  const source = pickSource(rng, text, hard, covered);
  const trend = rng.weighted(spec.trend ?? TREND_WEIGHTS[spec.severity]);
  const vars: Vars = {
    depot: depotName(rng),
    company: companyName(rng),
    customers: groupNumber(customers, lang),
    sites: sitesPhrase(sites, lang),
    duration: durationPhrase(minutes, lang),
    eta: roundTo(rng.int(25, 70), 5),
    service: say(rng, SERVICE_LABEL[system], lang),
  };
  const context: Context = {
    archetype,
    difficulty,
    spec,
    text,
    hard,
    lang,
    system,
    source,
    customers,
    sites,
    workaround,
    covered,
    trend,
    variant: rng.next(),
    vars,
  };
  const title = pickTitle(rng, context);
  const description = describe(rng, context);
  return {
    incident_id: id,
    source,
    system,
    title,
    description,
    affected_sites: sites,
    customers_affected_estimate: customers,
    minutes_since_start: minutes,
    workaround_available: workaround,
    segment: rng.weighted(LINE_WEIGHTS[system]),
    region: regionFor(rng, lang),
    difficulty,
    lang,
    archetype,
    severity: spec.severity,
    page_oncall: page,
  };
}

const INCIDENT_FIELDS: DatasetField[] = [
  field('incident_id', 'id', 'string', 'Synthetic incident identifier (INC-000123 style).'),
  field(
    'source',
    'state',
    'string',
    'Who raised the incident: monitoring_alert (automated and terse), ops_report (a colleague in operations) or customer_report (a customer who noticed a problem).',
  ),
  field(
    'system',
    'state',
    'string',
    'Affected system: warehouse_scanners, route_planner, tracking_api, label_printing, customer_portal or dispatch_app.',
  ),
  field('title', 'state', 'string', 'Short subject line of the incident.'),
  field(
    'description',
    'state',
    'string',
    'What was reported, one to six sentences in the style of the source (terse alert, operations note or customer message). A small share are in German or Spanish (see lang).',
  ),
  field(
    'affected_sites',
    'state',
    'number',
    'Depots or sites reported as affected; 0 when only a central or customer-facing service is hit.',
  ),
  field(
    'customers_affected_estimate',
    'state',
    'number',
    'Rough estimate of affected customers when the incident was reported; 0 when no customer impact is known. It is a guess and can be far off.',
  ),
  field(
    'minutes_since_start',
    'state',
    'number',
    'Minutes since the problem started, as known when the incident was reported.',
  ),
  field(
    'workaround_available',
    'state',
    'boolean',
    'True when staff or customers have a usable workaround when the incident is reported.',
  ),
  field(
    'segment',
    'slice',
    'string',
    'Business line affected, for slicing: parcel, freight, warehousing or ecommerce.',
  ),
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
    'How hard the incident is for a reader: easy, medium or hard (numbers or tone that point to another level, genuinely ambiguous wording).',
  ),
  field('lang', 'slice', 'string', 'Language of the title and description: en, de or es.'),
  field(
    'archetype',
    'meta',
    'string',
    'Latent scenario the record was generated from. Reveals the answer: never use it as input.',
  ),
  field(
    'severity',
    'label',
    'number',
    'Severity level 0 to 3: 0 minor (cosmetic or isolated, no real impact), 1 moderate (limited impact, a workaround exists or few customers), 2 major (significant impact on several sites or many customers, no easy workaround), 3 critical (operations stopped or a core service down for most customers).',
  ),
  field(
    'page_oncall',
    'label',
    'boolean',
    'True when the on-call engineer should be paged now because the impact is large or growing and cannot wait until working hours. Mostly true for severity 2 and 3, with exceptions the text explains (already being handled, a fallback covers it).',
  ),
];

export function buildIncidentSeverity(): DatasetBuild {
  const rng = createRng(seedFor(INCIDENT_SEVERITY_ID));
  const plan = planRecords(rng, INCIDENT_QUOTAS);
  const languages = assignLanguages(rng, plan, (entry) => String(SPECS[entry.archetype].severity));
  const records = plan.map((entry, index) =>
    makeIncident(rng, formatId('INC', index + 1), entry, languages[index] ?? 'en'),
  );

  const total = records.length;
  const levelCount = (level: number): number =>
    records.filter((record) => record.severity === level).length;
  const severities = SEVERITY_NAMES.map(
    (name, level) =>
      `${level} (${name}) ${levelCount(level)} (${percent(levelCount(level), total)})`,
  ).join(', ');
  const paged = records.filter((record) => record.page_oncall === true);
  const serious = records.filter((record) => Number(record.severity) >= 2);
  const seriousPaged = serious.filter((record) => record.page_oncall === true).length;
  const minorPaged = paged.length - seriousPaged;
  const sources = describeCounts(
    countBy(records, (record) => String(record.source)),
    ['monitoring_alert', 'ops_report', 'customer_report'],
    total,
  );
  const systems = describeCounts(
    countBy(records, (record) => String(record.system)),
    [
      'warehouse_scanners',
      'route_planner',
      'tracking_api',
      'label_printing',
      'customer_portal',
      'dispatch_app',
    ],
    total,
  );

  return finalizeDataset({
    id: INCIDENT_SEVERITY_ID,
    title: 'Incident severity and paging',
    description: `${total} synthetic IT and operations incidents at a parcel and freight carrier, with source, system, title, description and four numbers or flags. Labels: severity (0 to 3) and page_oncall.`,
    track: 'warmup',
    fields: INCIDENT_FIELDS,
    records,
    card: {
      purpose:
        'Getting-started scenario: severity triage of IT and operations incidents at a parcel and freight carrier. The model reads each incident (source, affected system, title, description, affected sites, a rough customer estimate, minutes since start and whether a workaround exists) and decides how severe it is, from minor to critical, and whether the on-call engineer must be paged now. It is small enough to run in a few minutes and to read row by row.',
      composition: `${total} incidents. Severity: ${severities}. ${paged.length} (${percent(paged.length, total)}) need a page: ${seriousPaged} of the ${serious.length} major and critical incidents, the rest being a minor-looking problem that is growing fast. Sources: ${sources}. Systems: ${systems}. Difficulty: ${difficultySummary(records)}; hard incidents carry numbers or tone that point to another level, or are ambiguous even to a human reader. ${languageSummary(records)}`,
      limitations: `${WARMUP_LIMITATION} Severity follows the scenario the incident was generated from and its four criteria. Customer counts are rough estimates that can be far off, a few incidents come in matching pairs with the same wording and numbers but different labels (moderate or major), and incidents with a working fallback, or with very few customers that are critical for a contract, could be graded differently by another reader. ${AMBIGUITY_NOTE}`,
      intendedUse: `${WARMUP_USE} severity is an ordinal label (0 to 3) and page_oncall a binary one; the numbers and flags add context but never decide a label alone.`,
      notIntendedFor: warmupNotIntendedFor(
        'setting real incident priorities, paging rules or on-call policy',
      ),
      labelling: `Every incident starts from a latent archetype (${INCIDENT_ARCHETYPES.join(', ')}). severity follows from the archetype. page_oncall is drawn per incident: mostly true for major and critical archetypes, never for cosmetic ones, and always true for the fast-growing capacity problem; a major incident that is not paged says why in its text (a team already working on it, a fallback in place). ${WARMUP_LABEL_NOTE} Hard incidents carry numbers or tone that point to another level, for example a total outage with few customers counted so far, or a harmless glitch that everybody is shouting about. ${minorPaged} minor or moderate incidents are paged because they are growing.`,
      privacy: warmupPrivacy(
        'INC-000123',
        `${SLICE_NOTE} Incidents mention only invented depot and company names; segment is the business line affected.`,
      ),
    },
  });
}
