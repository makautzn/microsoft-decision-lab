import type { DatasetField } from '@shared/index';
import { field } from './common';

export const INVOICE_FIELDS: DatasetField[] = [
  field('doc_id', 'id', 'string', 'Synthetic document-pair identifier (DOC-000123 style).'),
  field(
    'invoice_text',
    'state',
    'string',
    'One-line summary of the vendor invoice: number, vendor, shipment, consignee, date, billed weight, rate, total, remit-to reference, payment terms and the vendor remarks when there are any.',
  ),
  field(
    'bol_text',
    'state',
    'string',
    'One-line summary of the bill of lading and the records the invoice is matched against: carrier, consignee, pieces, gross weight, contract rate, remit-to held in the vendor master, delivery date, earlier invoices for the shipment and the receiving note when there is one.',
  ),
  field(
    'payment_instruction_change',
    'state',
    'boolean',
    "True when the vendor's payment instructions changed recently: the invoice names a different remit-to than the vendor master, or the master was updated lately.",
  ),
  field(
    'days_since_last_vendor_change',
    'state',
    'number',
    'Days since the vendor master record was last changed (bank details, contact or address). null when no change is on record.',
  ),
  field(
    'segment',
    'slice',
    'string',
    'Vendor segment: enterprise, sme or sole_trader. Independent of the label.',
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
    'easy, medium or hard. Hard fraud has consistent-looking documents; hard legitimate invoices have honest mismatches or verified bank changes.',
  ),
  field('lang', 'slice', 'string', 'Language of the texts; always en in this set.'),
  field(
    'legacy_score',
    'baseline',
    'number',
    'Simulated legacy matching engine score in 0..1 (higher is more suspicious). It compares remit-to, weight, rate, consignee, earlier invoices, recent vendor-master changes and invoice size, but cannot read the remarks or the receiving note.',
  ),
  field(
    'archetype',
    'meta',
    'string',
    'Latent scenario the record was generated from. It reveals the answer; never use it as an input.',
  ),
  field(
    'has_discrepancy',
    'label',
    'boolean',
    'True when the invoice and the matching records disagree on at least one point (issue_type is not none). Honest errors and verified bank changes count; so does fraud, but fraud can also look perfectly consistent.',
  ),
  field(
    'issue_type',
    'label',
    'string',
    'The first disagreement a careful matcher would raise: none, bank_detail_change, weight_mismatch, consignee_mismatch, duplicate_invoice or rate_mismatch.',
  ),
  field(
    'is_fraud',
    'label',
    'boolean',
    'True when the invoice is deliberate fraud (payment diversion, overbilling, double billing or a look-alike consignee). Not the same as has_discrepancy: honest clerical errors are legitimate.',
  ),
];
