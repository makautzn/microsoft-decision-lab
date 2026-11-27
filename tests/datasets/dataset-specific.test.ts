import type { DatasetRecord } from '@shared/index';
import { describe, expect, it } from 'vitest';
import { ADDRESS_CHANGE_ID } from '../../scripts/datasets/address-change';
import { DAMAGE_CLAIMS_ID } from '../../scripts/datasets/damage-claims';
import { FLAG_PHRASES } from '../../scripts/datasets/flags-cues';
import { RED_FLAGS } from '../../scripts/datasets/flags-model';
import { INVOICE_BOL_ID } from '../../scripts/datasets/invoice-bol';
import { LOGISTICS_ORDERS_ID } from '../../scripts/datasets/logistics-orders';
import {
  AMBIGUOUS_FRAUD_TYPES,
  FRAUD_TYPE_OF,
  type FraudArchetype,
  type FraudType,
} from '../../scripts/datasets/orders-model';
import { RED_FLAG_ID } from '../../scripts/datasets/red-flag';
import { goodsById } from '../../scripts/datasets/vocab';
import { auc, featureAccuracies, valuesOf } from './helpers';
import { buildOf, specOf } from './specs';

const num = (record: DatasetRecord, column: string): number => Number(record[column]);

const list = (record: DatasetRecord, column: string): string[] => {
  const value = record[column];
  return Array.isArray(value) ? value : [];
};

const idsOf = (records: readonly DatasetRecord[], column: string): string[] =>
  records.map((record) => String(record[column]));

const recordsOf = (id: string): DatasetRecord[] => buildOf(specOf(id)).records;

describe(LOGISTICS_ORDERS_ID, () => {
  const records = recordsOf(LOGISTICS_ORDERS_ID);

  it('takes fraud_type from the latent archetype, and none for legitimate orders', () => {
    const wrong = records.filter((record) => {
      if (record.is_fraud !== true) return record.fraud_type !== 'none';
      const archetype = String(record.archetype);
      const type = record.fraud_type as FraudType;
      return archetype === 'ambiguous_fraud'
        ? !AMBIGUOUS_FRAUD_TYPES.includes(type)
        : type !== FRAUD_TYPE_OF[archetype as Exclude<FraudArchetype, 'ambiguous_fraud'>];
    });
    expect(idsOf(wrong, 'order_id')).toEqual([]);
  });

  it('keeps risk level and action consistent and never approves fraud or holds a legitimate order', () => {
    const wrong = records.filter((record) => {
      const risk = num(record, 'risk_level');
      const action = record.recommended_action;
      return (
        (action === 'approve' && (risk > 1 || record.is_fraud === true)) ||
        (action === 'hold' && (risk < 2 || record.is_fraud !== true))
      );
    });
    expect(idsOf(wrong, 'order_id')).toEqual([]);
  });

  it('fires each legacy rule exactly where the visible features say it should', () => {
    const rules: Record<string, (record: DatasetRecord) => boolean> = {
      NEW_ACCOUNT_HIGH_VALUE: (r) =>
        num(r, 'account_age_days') < 30 && num(r, 'declared_value_usd') >= 3000,
      VELOCITY_24H: (r) => num(r, 'orders_last_24h') >= 4,
      FORWARDER_ADDRESS: (r) =>
        ['freight_forwarder', 'storage_unit', 'hotel'].includes(String(r.address_type)),
      BILLING_SHIPPING_MISMATCH: (r) => r.billing_shipping_match === false,
      GEO_DISTANCE_HIGH: (r) => num(r, 'geo_distance_km') > 1500,
      CONTACT_CHANGE_RECENT: (r) => r.contact_changed_recently === true,
      RUSH_PICKUP: (r) => num(r, 'pickup_window_hours') <= 6,
      FIRST_USE_PAYMENT: (r) => r.payment_method === 'new_card',
      HIGH_RISK_CATEGORY: (r) => goodsById(String(r.goods_category)).highRisk,
      VALUE_ABOVE_P95: (r) => num(r, 'declared_value_usd') > 20000,
      THIRD_PARTY_PICKUP: (r) => r.third_party_pickup === true,
      SPOT_CARRIER_HIGH_VALUE: (r) =>
        r.carrier_source === 'spot_carrier' && num(r, 'declared_value_usd') >= 5000,
      BANK_TRANSFER_HIGH_VALUE: (r) =>
        r.payment_method === 'bank_transfer' && num(r, 'declared_value_usd') >= 8000,
      FULL_INSURANCE_YOUNG_ACCOUNT: (r) =>
        r.insurance_level === 'full_value' &&
        num(r, 'account_age_days') < 365 &&
        num(r, 'declared_value_usd') >= 5000,
      LOW_DECLARED_VALUE_FOR_WEIGHT: (r) =>
        num(r, 'declared_value_usd') / num(r, 'weight_kg') <
        0.4 * goodsById(String(r.goods_category)).perKg,
    };
    const problems: string[] = [];
    for (const record of records) {
      const fired = list(record, 'rule_flags');
      for (const flag of fired) {
        if (!(flag in rules)) problems.push(`${String(record.order_id)}: unknown ${flag}`);
      }
      for (const [name, applies] of Object.entries(rules)) {
        if (applies(record) !== fired.includes(name))
          problems.push(`${String(record.order_id)}: ${name}`);
      }
    }
    expect(problems.slice(0, 10)).toEqual([]);
  });

  it('writes about a tenth of the notes in German and the rest in English', () => {
    const german = records.filter((record) => record.lang === 'de');
    const marker =
      /\b(?:und|nicht|nichts|der|die|das|dem|den|ist|mit|ohne|wurde|hat|auf|zum|zur|Kunde|Konto|Sendung)\b/i;
    expect(german.length / records.length).toBeGreaterThanOrEqual(0.08);
    expect(german.length / records.length).toBeLessThanOrEqual(0.13);
    expect(german.filter((record) => !marker.test(String(record.notes)))).toEqual([]);
    const english = records.filter((record) => record.lang === 'en');
    expect(english.filter((record) => marker.test(String(record.notes)))).toEqual([]);
  });
});

describe(ADDRESS_CHANGE_ID, () => {
  const records = recordsOf(ADDRESS_CHANGE_ID);

  it('never allows fraud and never holds a legitimate request', () => {
    const wrong = records.filter(
      (record) =>
        (record.is_fraud === true && record.recommended_action === 'allow') ||
        (record.is_fraud !== true && record.recommended_action === 'hold'),
    );
    expect(idsOf(wrong, 'request_id')).toEqual([]);
  });

  it('includes legitimate requests that still need verification', () => {
    const verified = records.filter(
      (record) => record.is_fraud !== true && record.recommended_action === 'verify',
    );
    expect(verified.length).toBeGreaterThanOrEqual(10);
  });
});

describe(DAMAGE_CLAIMS_ID, () => {
  const records = recordsOf(DAMAGE_CLAIMS_ID);

  it('never supports a claim without evidence', () => {
    const wrong = records.filter(
      (record) => num(record, 'evidence_level') === 0 && record.evidence_supports_claim === true,
    );
    expect(idsOf(wrong, 'claim_id')).toEqual([]);
  });

  it('never fast-tracks a suspicious claim', () => {
    const wrong = records.filter(
      (record) => record.is_fraud === true && record.claim_lane === 'fast_track',
    );
    expect(idsOf(wrong, 'claim_id')).toEqual([]);
  });

  it('keeps documented fraud and weakly documented genuine claims', () => {
    const documentedFraud = records.filter(
      (record) => record.is_fraud === true && num(record, 'evidence_level') >= 2,
    );
    const weakGenuine = records.filter(
      (record) => record.is_fraud !== true && num(record, 'evidence_level') <= 1,
    );
    expect(documentedFraud.length).toBeGreaterThanOrEqual(10);
    expect(weakGenuine.length).toBeGreaterThanOrEqual(20);
  });
});

describe(INVOICE_BOL_ID, () => {
  const records = recordsOf(INVOICE_BOL_ID);

  it('has a discrepancy exactly when an issue type is named', () => {
    const wrong = records.filter(
      (record) => (record.has_discrepancy === true) !== (record.issue_type !== 'none'),
    );
    expect(idsOf(wrong, 'doc_id')).toEqual([]);
  });

  it('separates honest discrepancies from deliberate fraud and lets fraud look clean', () => {
    const honest = records.filter(
      (record) => record.has_discrepancy === true && record.is_fraud !== true,
    );
    const quietFraud = records.filter(
      (record) => record.is_fraud === true && record.has_discrepancy !== true,
    );
    expect(honest.length).toBeGreaterThanOrEqual(20);
    expect(quietFraud.length).toBeGreaterThanOrEqual(3);
  });

  it('marks a payment instruction change on every bank detail discrepancy', () => {
    const wrong = records.filter(
      (record) =>
        record.issue_type === 'bank_detail_change' && record.payment_instruction_change !== true,
    );
    expect(idsOf(wrong, 'doc_id')).toEqual([]);
  });
});

describe(RED_FLAG_ID, () => {
  const records = recordsOf(RED_FLAG_ID);
  const flagCount = (record: DatasetRecord): number => list(record, 'flags_present').length;
  const fraudShareAt = (count: number): number => {
    const group = records.filter((record) => flagCount(record) === count);
    return group.filter((record) => record.is_fraud === true).length / group.length;
  };

  it('lists flags once each and in canonical order', () => {
    const wrong = records.filter((record) => {
      const indexes = list(record, 'flags_present').map((flag) =>
        (RED_FLAGS as readonly string[]).indexOf(flag),
      );
      return indexes.some(
        (index, position) => index < 0 || (position > 0 && index <= (indexes[position - 1] ?? 0)),
      );
    });
    expect(idsOf(wrong, 'case_id')).toEqual([]);
  });

  it('shows every flag often enough and zero to three flags per case', () => {
    const members = records.flatMap((record) => list(record, 'flags_present'));
    for (const flag of RED_FLAGS) {
      expect(members.filter((member) => member === flag).length, flag).toBeGreaterThanOrEqual(15);
    }
    for (const count of [0, 1, 2, 3]) {
      expect(records.filter((record) => flagCount(record) === count).length).toBeGreaterThanOrEqual(
        8,
      );
    }
    expect(Math.max(...records.map(flagCount))).toBe(3);
  });

  it('correlates fraud with the number of flags without being determined by it', () => {
    expect(fraudShareAt(3)).toBeGreaterThanOrEqual(fraudShareAt(0) + 0.3);
    const quietFraud = records.filter(
      (record) => record.is_fraud === true && flagCount(record) === 0,
    );
    const loudLegit = records.filter(
      (record) => record.is_fraud !== true && flagCount(record) === 3,
    );
    expect(quietFraud.length).toBeGreaterThanOrEqual(3);
    expect(loudLegit.length).toBeGreaterThanOrEqual(3);

    const counted = records.map((record) => ({ ...record, flag_count: flagCount(record) }));
    const byCount = auc(
      counted.map((record) => record.flag_count),
      records.map((record) => record.is_fraud === true),
    );
    expect(byCount).toBeGreaterThanOrEqual(0.65);
    expect(byCount).toBeLessThanOrEqual(0.9);
    const [cut] = featureAccuracies(counted, ['flag_count'], 'is_fraud');
    expect(cut?.accuracy).toBeLessThanOrEqual(0.85);
  });

  it('states every present flag in the summary and none of the absent ones', () => {
    const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matchers = RED_FLAGS.map((flag) => ({
      flag,
      pattern: new RegExp(
        FLAG_PHRASES[flag]
          .map((template) =>
            template
              .split(/\{\w+\}/)
              .map(escape)
              .join('.+?'),
          )
          .join('|'),
        'i',
      ),
    }));
    const problems: string[] = [];
    for (const record of records) {
      const present = list(record, 'flags_present');
      for (const { flag, pattern } of matchers) {
        if (pattern.test(String(record.case_summary)) !== present.includes(flag)) {
          problems.push(`${String(record.case_id)}: ${flag}`);
        }
      }
    }
    expect(problems.slice(0, 10)).toEqual([]);
  });

  it('has a legacy score that is worse than chance on the hard slice', () => {
    const hard = records.filter((record) => record.difficulty === 'hard');
    expect(
      auc(
        valuesOf(hard, 'legacy_score').map(Number),
        hard.map((record) => record.is_fraud === true),
      ),
    ).toBeLessThan(0.5);
  });
});
