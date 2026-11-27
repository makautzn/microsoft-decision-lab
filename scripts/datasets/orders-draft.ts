import type { Rng } from '@shared/index';
import type { Difficulty, Lang } from './common';
import { drawFeatures, profileFor, type OrderFeatures } from './orders-features';
import { buildNotes } from './orders-notes';
import type { Action, FraudType, OrderArchetype, Segment } from './orders-model';
import { assessOrder, scoreOrder, type RiskLevel } from './orders-scoring';
import { capitalize, formatInt, formatUsd } from './text';
import { goodsName } from './vocab';

export interface OrderDraft {
  archetype: OrderArchetype;
  difficulty: Difficulty;
  lang: Lang;
  segment: Segment;
  features: OrderFeatures;
  notes: string;
  ruleFlags: string[];
  legacyScore: number;
  isFraud: boolean;
  fraudType: FraudType | 'none';
  riskLevel: RiskLevel;
  action: Action;
}

/** Everything about one booking except its id and region; the draw order is part of the seed contract. */
export function buildOrderDraft(
  rng: Rng,
  archetype: OrderArchetype,
  difficulty: Difficulty,
  lang: Lang,
): OrderDraft {
  const drawn = drawFeatures(rng, profileFor(archetype, difficulty));
  const notes = buildNotes(rng, archetype, difficulty, lang, {
    features: drawn.features,
    valueMultiple: drawn.valueMultiple,
  });
  const { ruleFlags, legacyScore } = scoreOrder(rng, drawn.features);
  const assessment = assessOrder(rng, archetype, difficulty, drawn.features);
  return {
    archetype,
    difficulty,
    lang,
    segment: drawn.segment,
    features: drawn.features,
    notes,
    ruleFlags,
    legacyScore,
    isFraud: assessment.isFraud,
    fraudType: assessment.fraudType,
    riskLevel: assessment.risk,
    action: assessment.action,
  };
}

const spaced = (value: string): string => value.replace(/_/g, ' ');

const DELIVERY_TO: Record<OrderFeatures['address_type'], string> = {
  business_dock: 'a business dock',
  residence: 'a residence',
  parcel_locker: 'a parcel locker',
  freight_forwarder: 'a freight forwarder',
  storage_unit: 'a storage unit',
  hotel: 'a hotel',
};

const PAYMENT_BY: Record<OrderFeatures['payment_method'], string> = {
  invoice_terms: 'invoice on account terms',
  card_on_file: 'a card on file',
  new_card: 'a card used for the first time',
  bank_transfer: 'bank transfer',
  digital_wallet: 'a digital wallet',
};

/** One plain-English sentence describing the structured order, with no identifiers or label hints. */
export function summarizeOrder(features: OrderFeatures): string {
  const service = spaced(features.service_level).replace('same day', 'same-day');
  const age =
    features.account_age_days < 60
      ? `a ${features.account_age_days}-day-old account`
      : `an account open for ${features.account_age_days} days`;
  return [
    `${capitalize(service)} shipment of ${goodsName(features.goods_category, 'en')}`,
    ` (${features.pieces} pieces, ${formatInt(features.weight_kg)} kg, declared ${formatUsd(features.declared_value_usd)})`,
    ` from a ${spaced(features.shipper_type)} with ${age} and ${features.prior_orders} earlier orders,`,
    ` paid by ${PAYMENT_BY[features.payment_method]}, delivering to ${DELIVERY_TO[features.address_type]}`,
    ` ${formatInt(features.geo_distance_km)} km away.`,
  ].join('');
}
