import { ADDRESS_CHANGE_ID, buildAddressChange } from '../../scripts/datasets/address-change';
import {
  ADDRESS_ACTIONS,
  FRAUD_ADDRESS_ARCHETYPES,
  LEGIT_ADDRESS_ARCHETYPES,
} from '../../scripts/datasets/address-model';
import {
  CLAIM_LANES,
  EVIDENCE_LEVELS,
  FRAUD_CLAIM_ARCHETYPES,
  LEGIT_CLAIM_ARCHETYPES,
} from '../../scripts/datasets/claims-model';
import type { DatasetBuild } from '../../scripts/datasets/common';
import { buildDamageClaims, DAMAGE_CLAIMS_ID } from '../../scripts/datasets/damage-claims';
import {
  FRAUD_FLAG_ARCHETYPES,
  LEGIT_FLAG_ARCHETYPES,
  RED_FLAGS,
} from '../../scripts/datasets/flags-model';
import { buildInvoiceBol, INVOICE_BOL_ID } from '../../scripts/datasets/invoice-bol';
import {
  FRAUD_INVOICE_ARCHETYPES,
  ISSUE_TYPES,
  LEGIT_INVOICE_ARCHETYPES,
} from '../../scripts/datasets/invoice-model';
import { buildLogisticsOrders, LOGISTICS_ORDERS_ID } from '../../scripts/datasets/logistics-orders';
import {
  ACTIONS,
  FRAUD_ARCHETYPES,
  FRAUD_TYPES,
  LEGIT_ARCHETYPES,
} from '../../scripts/datasets/orders-model';
import { buildRedFlag, RED_FLAG_ID } from '../../scripts/datasets/red-flag';

type Scalar = string | number | boolean;

export interface DatasetSpec {
  id: string;
  build: () => DatasetBuild;
  /** Share of positives the dataset documents (the tests allow four percentage points either way). */
  fraudShare: number;
  archetypes: readonly string[];
  fraudArchetypes: readonly string[];
  /** Allowed values of each single-valued label column. */
  labels: Record<string, readonly Scalar[]>;
  /** Label columns that hold a list drawn from a fixed set. */
  listLabels: Record<string, readonly string[]>;
  /** Free-text state columns; the first one carries the main narrative. */
  textColumns: readonly string[];
  /** Columns that may be null. */
  nullable: readonly string[];
}

const BOOLEAN = [true, false] as const;

export const SPECS: readonly DatasetSpec[] = [
  {
    id: LOGISTICS_ORDERS_ID,
    build: buildLogisticsOrders,
    fraudShare: 0.27,
    archetypes: [...LEGIT_ARCHETYPES, ...FRAUD_ARCHETYPES],
    fraudArchetypes: FRAUD_ARCHETYPES,
    labels: {
      is_fraud: BOOLEAN,
      fraud_type: ['none', ...FRAUD_TYPES],
      risk_level: [0, 1, 2, 3],
      recommended_action: ACTIONS,
    },
    listLabels: {},
    textColumns: ['notes'],
    nullable: [],
  },
  {
    id: ADDRESS_CHANGE_ID,
    build: buildAddressChange,
    fraudShare: 0.3,
    archetypes: [...LEGIT_ADDRESS_ARCHETYPES, ...FRAUD_ADDRESS_ARCHETYPES],
    fraudArchetypes: FRAUD_ADDRESS_ARCHETYPES,
    labels: { is_fraud: BOOLEAN, recommended_action: ADDRESS_ACTIONS },
    listLabels: {},
    textColumns: ['request_text'],
    nullable: [],
  },
  {
    id: DAMAGE_CLAIMS_ID,
    build: buildDamageClaims,
    fraudShare: 0.25,
    archetypes: [...LEGIT_CLAIM_ARCHETYPES, ...FRAUD_CLAIM_ARCHETYPES],
    fraudArchetypes: FRAUD_CLAIM_ARCHETYPES,
    labels: {
      is_fraud: BOOLEAN,
      evidence_level: EVIDENCE_LEVELS,
      evidence_supports_claim: BOOLEAN,
      claim_lane: CLAIM_LANES,
    },
    listLabels: {},
    textColumns: ['claim_narrative', 'packaging_description', 'pod_notes', 'photo_caption'],
    nullable: [],
  },
  {
    id: INVOICE_BOL_ID,
    build: buildInvoiceBol,
    fraudShare: 0.25,
    archetypes: [...LEGIT_INVOICE_ARCHETYPES, ...FRAUD_INVOICE_ARCHETYPES],
    fraudArchetypes: FRAUD_INVOICE_ARCHETYPES,
    labels: { has_discrepancy: BOOLEAN, issue_type: ISSUE_TYPES, is_fraud: BOOLEAN },
    listLabels: {},
    textColumns: ['invoice_text', 'bol_text'],
    nullable: ['days_since_last_vendor_change'],
  },
  {
    id: RED_FLAG_ID,
    build: buildRedFlag,
    fraudShare: 0.28,
    archetypes: [...LEGIT_FLAG_ARCHETYPES, ...FRAUD_FLAG_ARCHETYPES],
    fraudArchetypes: FRAUD_FLAG_ARCHETYPES,
    labels: { is_fraud: BOOLEAN },
    listLabels: { flags_present: RED_FLAGS },
    textColumns: ['case_summary'],
    nullable: [],
  },
];

const cache = new Map<string, DatasetBuild>();

export function buildOf(spec: DatasetSpec): DatasetBuild {
  const build = cache.get(spec.id) ?? spec.build();
  cache.set(spec.id, build);
  return build;
}

export const specOf = (id: string): DatasetSpec => {
  const spec = SPECS.find((candidate) => candidate.id === id);
  if (!spec) throw new Error(`No dataset spec named ${id}`);
  return spec;
};

/** Underscore-style identifiers that name a label or a latent archetype and must never leak into state. */
export function identifiersOf(spec: DatasetSpec): string[] {
  const values = [
    ...spec.archetypes,
    ...Object.values(spec.labels).flat(),
    ...Object.values(spec.listLabels).flat(),
  ];
  const named = values.filter(
    (value): value is string => typeof value === 'string' && value.includes('_'),
  );
  return [...new Set(named)];
}
