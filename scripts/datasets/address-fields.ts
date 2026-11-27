import type { DatasetField } from '@shared/index';
import { field } from './common';

export const ADDRESS_FIELDS: DatasetField[] = [
  field('request_id', 'id', 'string', 'Synthetic request identifier (ADR-000123 style).'),
  field(
    'request_channel',
    'state',
    'string',
    'Channel the change came in on: web_portal, email, phone, chat or driver_app.',
  ),
  field(
    'minutes_since_booking',
    'state',
    'number',
    'Minutes between the booking and this request.',
  ),
  field(
    'shipment_status',
    'state',
    'string',
    'Where the shipment is: booked, picked_up, in_transit, out_for_delivery or delivery_attempted.',
  ),
  field(
    'requester_role',
    'state',
    'string',
    'Who the requester claims to be: shipper, consignee or unknown (not matched to the booking).',
  ),
  field(
    'identity_verified',
    'state',
    'boolean',
    'True when the requester passed the automated identity check (authenticated login, callback match or knowledge check).',
  ),
  field(
    'new_address_type',
    'state',
    'string',
    'Type of the requested address: business_dock, residence, parcel_locker, freight_forwarder, storage_unit or hotel.',
  ),
  field(
    'distance_km_from_original',
    'state',
    'number',
    'Distance between the original and the requested delivery address in kilometres.',
  ),
  field('shipment_value_usd', 'state', 'number', 'Declared value of the shipment in USD.'),
  field(
    'prior_address_changes',
    'state',
    'number',
    'Address changes already made on this account in the last 90 days.',
  ),
  field(
    'request_text',
    'state',
    'string',
    'The request as logged, one to three sentences: the ask, the stated reason and any verification remarks.',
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
    'easy, medium or hard. Hard fraud is stealthy; hard legitimate requests look suspicious until the text explains them.',
  ),
  field('lang', 'slice', 'string', 'Language of the request text; always en in this set.'),
  field(
    'legacy_score',
    'baseline',
    'number',
    'Simulated legacy engine score in 0..1 (higher is more suspicious). It sees structured fields only, not the text.',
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
    'True when the request is an attempt to divert the shipment.',
  ),
  field(
    'recommended_action',
    'label',
    'string',
    'What a careful reviewer would do: allow, verify (confirm with the account holder first) or hold (stop the change).',
  ),
];
