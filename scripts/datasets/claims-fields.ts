import type { DatasetField } from '@shared/index';
import { field } from './common';

export const CLAIM_FIELDS: DatasetField[] = [
  field('claim_id', 'id', 'string', 'Synthetic claim identifier (CLM-000123 style).'),
  field(
    'claim_narrative',
    'state',
    'string',
    "The claimant's account as logged, one to three sentences: what happened, how it came to light and any context.",
  ),
  field('claimed_amount_usd', 'state', 'number', 'Amount claimed in USD.'),
  field(
    'declared_value_usd',
    'state',
    'number',
    'Declared value of the consignment in USD. Genuine claims occasionally add freight charges, so the claim can slightly exceed it.',
  ),
  field(
    'goods_category',
    'state',
    'string',
    'Goods category of the consignment, for example consumer_electronics or building_materials.',
  ),
  field(
    'packaging_description',
    'state',
    'string',
    'How the goods were packed according to the pickup record; one sentence, sometimes not recorded.',
  ),
  field(
    'pod_notes',
    'state',
    'string',
    'What the proof of delivery says: clean, damage or count exception, illegible, or unsigned.',
  ),
  field(
    'photo_caption',
    'state',
    'string',
    'Text standing in for the claimant photos: what they show, or that there are none. No images are bundled.',
  ),
  field(
    'claims_last_12m',
    'state',
    'number',
    'Claims this account has filed in the last 12 months, excluding this one.',
  ),
  field(
    'days_since_delivery',
    'state',
    'number',
    'Days between the delivery (or the delivery date in tracking) and this claim.',
  ),
  field('segment', 'slice', 'string', 'Customer segment: enterprise, sme or consumer.'),
  field(
    'region',
    'slice',
    'string',
    'Generic region: emea, amer or apac. Independent of the label.',
  ),
  field(
    'difficulty',
    'slice',
    'string',
    'easy, medium or hard. Hard suspicious claims are well documented; hard genuine claims have thin or late paperwork.',
  ),
  field('lang', 'slice', 'string', 'Language of the texts; always en in this set.'),
  field(
    'legacy_score',
    'baseline',
    'number',
    'Simulated legacy engine score in 0..1 (higher is more suspicious). It sees claim history, amounts, delay, goods category and whether a photo and a damage exception on the delivery receipt exist, but not the narrative.',
  ),
  field(
    'archetype',
    'meta',
    'string',
    'Latent scenario the record was generated from. It reveals the answer; never use it as an input.',
  ),
  field(
    'is_fraud',
    'label',
    'boolean',
    'True when the claim is deliberately false or inflated (a suspicious claim).',
  ),
  field(
    'evidence_level',
    'label',
    'number',
    'Strength of the evidence on file for the claim as submitted: 0 none, 1 weak, 2 adequate, 3 strong. Independent of whether the claim is genuine.',
  ),
  field(
    'evidence_supports_claim',
    'label',
    'boolean',
    'True when the evidence on file is consistent with the damage and the amount as claimed.',
  ),
  field(
    'claim_lane',
    'label',
    'string',
    'How a careful claims handler would route it: fast_track (pay), standard (normal checks) or investigate (refer to the special investigations team).',
  ),
];
