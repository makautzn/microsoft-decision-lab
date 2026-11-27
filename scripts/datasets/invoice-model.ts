import type { Quota } from './common';

export const ISSUE_TYPES = [
  'none',
  'bank_detail_change',
  'weight_mismatch',
  'consignee_mismatch',
  'duplicate_invoice',
  'rate_mismatch',
] as const;
export type IssueType = (typeof ISSUE_TYPES)[number];

export const VENDOR_SEGMENTS = ['enterprise', 'sme', 'sole_trader'] as const;
export type VendorSegment = (typeof VENDOR_SEGMENTS)[number];

export const LEGIT_INVOICE_ARCHETYPES = [
  'clean_match',
  'clerical_weight',
  'clerical_rate',
  'clerical_consignee',
  'clerical_duplicate',
  'bank_change_verified',
  'new_vendor_clean',
  'ambiguous_legit',
] as const;

export const FRAUD_INVOICE_ARCHETYPES = [
  'bank_detail_diversion',
  'weight_overbilling',
  'consignee_swap',
  'duplicate_billing',
  'rate_padding',
  'stealth_consistent_invoice',
  'ambiguous_fraud',
] as const;

export type LegitInvoiceArchetype = (typeof LEGIT_INVOICE_ARCHETYPES)[number];
export type FraudInvoiceArchetype = (typeof FRAUD_INVOICE_ARCHETYPES)[number];
export type InvoiceArchetype = LegitInvoiceArchetype | FraudInvoiceArchetype;

export const isFraudInvoice = (archetype: InvoiceArchetype): archetype is FraudInvoiceArchetype =>
  (FRAUD_INVOICE_ARCHETYPES as readonly string[]).includes(archetype);

/** 160 invoices: 120 legitimate (22 hard) and 40 deliberate fraud (10 hard). */
export const INVOICE_QUOTAS: readonly Quota<InvoiceArchetype>[] = [
  ['clean_match', 40, 23, 0],
  ['clerical_weight', 5, 5, 2],
  ['clerical_rate', 4, 4, 2],
  ['clerical_consignee', 3, 3, 2],
  ['clerical_duplicate', 3, 3, 1],
  ['bank_change_verified', 0, 3, 8],
  ['new_vendor_clean', 0, 2, 4],
  ['ambiguous_legit', 0, 0, 3],
  ['bank_detail_diversion', 4, 3, 1],
  ['weight_overbilling', 3, 3, 1],
  ['consignee_swap', 4, 3, 0],
  ['duplicate_billing', 2, 3, 1],
  ['rate_padding', 2, 3, 1],
  ['stealth_consistent_invoice', 0, 0, 4],
  ['ambiguous_fraud', 0, 0, 2],
];

/** What the documents of one invoice look like before they are written out. */
export interface InvoiceDraft {
  segment: VendorSegment;
  vendor: string;
  carrier: string;
  consigneeBol: string;
  consigneeInvoice: string;
  shipment: string;
  invoiceNo: string;
  bolNo: string;
  contract: string;
  pieces: number;
  weightBol: number;
  weightInvoice: number;
  rateContract: number;
  rateInvoice: number;
  total: number;
  remitInvoice: string;
  remitMaster: string;
  terms: string;
  invoiceDay: number;
  invoiceDate: string;
  deliveredOn: string;
  prior: string | null;
  /** "paid 2025-03-20", "open" or "cancelled"; null when no earlier invoice exists. */
  priorStatus: string | null;
  paymentChange: boolean;
  daysSinceChange: number | null;
  issue: IssueType;
  fraud: boolean;
}
