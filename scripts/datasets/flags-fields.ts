import type { DatasetField } from '@shared/index';
import { field } from './common';

export const FLAG_FIELDS: DatasetField[] = [
  field('case_id', 'id', 'string', 'Synthetic case identifier (CASE-000123 style).'),
  field(
    'case_summary',
    'state',
    'string',
    'Free-text reviewer summary of the booking, written from the red flags the case has. It states each flag in its own words, often adds reassuring or unverifiable context, and may mention the order, service level, goods and declared value.',
  ),
  field('account_age_days', 'state', 'number', 'Days since the customer account was registered.'),
  field('service_level', 'state', 'string', 'economy, standard, express or same_day.'),
  field(
    'goods_category',
    'state',
    'string',
    'Goods category of the shipment (industrial_parts, apparel, consumer_electronics and so on).',
  ),
  field('declared_value_usd', 'state', 'number', 'Declared value of the goods in USD.'),
  field(
    'routing_stops',
    'state',
    'number',
    'Planned intermediate stops or transfers between pickup and delivery (most lanes need 0 or 1).',
  ),
  field(
    'payment_method',
    'state',
    'string',
    'invoice_terms, card_on_file, new_card, bank_transfer or digital_wallet.',
  ),
  field(
    'billing_shipping_match',
    'state',
    'boolean',
    'True when the delivery address matches the billing address on the account.',
  ),
  field(
    'segment',
    'slice',
    'string',
    'Customer segment: enterprise, sme or consumer. Independent of the label.',
  ),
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
    'easy, medium or hard. Hard fraud shows few or oblique flags; hard legitimate cases show several flags that are explained by verifying context.',
  ),
  field('lang', 'slice', 'string', 'Language of the texts; always en in this set.'),
  field(
    'legacy_score',
    'baseline',
    'number',
    'Simulated legacy rules engine score in 0..1 (higher is more suspicious). It adds up account age, service level, routing stops, payment method, address match, declared value and goods risk; it cannot read case_summary, so it never sees third-party pickup or any context in the text.',
  ),
  field(
    'archetype',
    'meta',
    'string',
    'Latent scenario the record was generated from. It reveals the answer; never use it as an input.',
  ),
  field(
    'flags_present',
    'label',
    'string[]',
    'Red flags present in the case: any of new_account, address_mismatch, urgent_pressure, third_party_pickup, payment_inconsistency and unusual_routing, in that order. Empty when the case has none. The summary and the structured features were generated from this list.',
  ),
  field(
    'is_fraud',
    'label',
    'boolean',
    'True when the case is a deliberate attempt to obtain goods or services dishonestly. It tends to go with more red flags but is not determined by them: honest customers trip flags and some fraud shows none.',
  ),
];
