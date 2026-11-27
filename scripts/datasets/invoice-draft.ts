import type { Rng } from '@shared/index';
import { amount, clamp, round, type Difficulty } from './common';
import {
  isFraudInvoice,
  type InvoiceArchetype,
  type InvoiceDraft,
  type VendorSegment,
} from './invoice-model';
import { companyName } from './vocab';

const DAY_MS = 86_400_000;
const FIRST_DAY = Date.UTC(2025, 0, 6);

export const isoDay = (offset: number): string =>
  new Date(FIRST_DAY + offset * DAY_MS).toISOString().slice(0, 10);

const dayOf = (iso: string): number => Math.round((Date.parse(iso) - FIRST_DAY) / DAY_MS);

const CARRIER_SUFFIXES = [
  'Freight',
  'Haulage',
  'Transport',
  'Logistics',
  'Carriers',
  'Cartage',
  'Express',
  'Linehaul',
];
const LOOKALIKE_SUFFIXES = [
  'Trading',
  'Distribution',
  'Wholesale',
  'Imports',
  'Supply',
  'Goods',
  'Materials',
];
const SITES = [
  'Riverside warehouse',
  'Eastgate store',
  'North yard',
  'Central depot',
  'Dock 3',
  'Annex building',
  'West hall',
  'Port unit',
  'Hillside branch',
  'South plant',
];

const SEGMENT_PROFILE: Record<VendorSegment, { weight: number; terms: readonly string[] }> = {
  enterprise: { weight: 2600, terms: ['net 45', 'net 60', 'net 30'] },
  sme: { weight: 900, terms: ['net 30', 'net 21', 'net 14'] },
  sole_trader: { weight: 320, terms: ['net 14', 'net 7', 'due on receipt'] },
};

const replaceLastWord = (name: string, word: string): string =>
  `${name.slice(0, name.lastIndexOf(' '))} ${word}`;

const code = (rng: Rng, prefix: string, min: number, max: number): string =>
  `${prefix}-${rng.int(min, max)}`;

const invoiceCode = (n: number): string => `INV-${String(n).padStart(6, '0')}`;

function otherRemit(rng: Rng, current: string): string {
  let next = code(rng, 'RT', 1000, 9999);
  while (next === current) next = code(rng, 'RT', 1000, 9999);
  return next;
}

function baseInvoice(rng: Rng): InvoiceDraft {
  const segment = rng.weighted<VendorSegment>([
    ['enterprise', 35],
    ['sme', 45],
    ['sole_trader', 20],
  ]);
  const profile = SEGMENT_PROFILE[segment];
  const weight = amount(rng, profile.weight, 0.8, 120, 18000, 1);
  const rate = round(
    clamp((0.25 + 1.6 / (1 + weight / 900)) * (0.9 + 0.2 * rng.next()), 0.28, 2.4),
    2,
  );
  const deliveredDay = rng.int(0, 170);
  const invoiceDay = deliveredDay + rng.int(1, 12);
  const vendor = replaceLastWord(companyName(rng), rng.pick(CARRIER_SUFFIXES));
  const base = companyName(rng);
  const consignee = rng.chance(0.3) ? `${base} (${rng.pick(SITES)})` : base;
  const remit = code(rng, 'RT', 1000, 9999);
  return {
    segment,
    vendor,
    carrier: vendor,
    consigneeBol: consignee,
    consigneeInvoice: consignee,
    shipment: code(rng, 'SHP', 100000, 999999),
    invoiceNo: invoiceCode(rng.int(1000, 99999)),
    bolNo: code(rng, 'BL', 100000, 999999),
    contract: code(rng, 'CMP', 1000, 9999),
    pieces: clamp(Math.round(weight / rng.int(80, 400)), 1, 60),
    weightBol: weight,
    weightInvoice: weight,
    rateContract: rate,
    rateInvoice: rate,
    total: 0,
    remitInvoice: remit,
    remitMaster: remit,
    terms: rng.pick(profile.terms),
    invoiceDay,
    invoiceDate: isoDay(invoiceDay),
    deliveredOn: isoDay(deliveredDay),
    prior: null,
    priorStatus: null,
    paymentChange: false,
    daysSinceChange: rng.chance(0.22) ? null : amount(rng, 380, 0.8, 35, 2500, 1),
    issue: 'none',
    fraud: false,
  };
}

type Apply = (rng: Rng, draft: InvoiceDraft, difficulty: Difficulty) => void;

const uniform = (rng: Rng, min: number, max: number): number => min + (max - min) * rng.next();

function overbill(rng: Rng, draft: InvoiceDraft, minShare: number, maxShare: number): void {
  const delta = Math.max(2, Math.round(draft.weightBol * uniform(rng, minShare, maxShare)));
  draft.weightInvoice = draft.weightBol + delta;
  draft.issue = 'weight_mismatch';
}

function padRate(rng: Rng, draft: InvoiceDraft, minShare: number, maxShare: number): void {
  const padded = round(draft.rateContract * (1 + uniform(rng, minShare, maxShare)), 2);
  draft.rateInvoice = Math.max(padded, round(draft.rateContract + 0.03, 2));
  draft.issue = 'rate_mismatch';
}

function twoSites(rng: Rng, draft: InvoiceDraft): void {
  const base = draft.consigneeBol.replace(/ \(.*\)$/, '');
  const first = rng.pick(SITES);
  let second = rng.pick(SITES);
  while (second === first) second = rng.pick(SITES);
  draft.consigneeBol = `${base} (${first})`;
  draft.consigneeInvoice = `${base} (${second})`;
  draft.issue = 'consignee_mismatch';
}

function swapConsignee(rng: Rng, draft: InvoiceDraft): void {
  const base = draft.consigneeBol.replace(/ \(.*\)$/, '');
  const alternative = rng.chance(0.5)
    ? replaceLastWord(base, rng.pick(LOOKALIKE_SUFFIXES.filter((word) => !base.endsWith(word))))
    : companyName(rng);
  draft.consigneeInvoice = draft.consigneeBol.endsWith(')')
    ? `${alternative} (${rng.pick(SITES)})`
    : alternative;
  draft.issue = 'consignee_mismatch';
}

function repeatInvoice(
  rng: Rng,
  draft: InvoiceDraft,
  sameNumber: boolean,
  paidShare: number,
): void {
  const deliveredDay = dayOf(draft.deliveredOn);
  // A re-send goes out well after the first invoice, so the first one has had time to be paid.
  draft.invoiceDay = deliveredDay + rng.int(9, 28);
  draft.invoiceDate = isoDay(draft.invoiceDay);
  const number = Number(draft.invoiceNo.slice(4));
  draft.prior = sameNumber ? draft.invoiceNo : invoiceCode(Math.max(1000, number - rng.int(1, 60)));
  draft.priorStatus = rng.chance(paidShare)
    ? `paid ${isoDay(rng.int(deliveredDay + 3, draft.invoiceDay - 1))}`
    : 'open';
  draft.issue = 'duplicate_invoice';
}

function changeBank(rng: Rng, draft: InvoiceDraft): void {
  draft.remitInvoice = otherRemit(rng, draft.remitMaster);
  draft.paymentChange = true;
  draft.issue = 'bank_detail_change';
}

function masterChanged(rng: Rng, draft: InvoiceDraft, min: number, max: number): void {
  draft.remitMaster = draft.remitInvoice = otherRemit(rng, draft.remitMaster);
  draft.paymentChange = true;
  draft.daysSinceChange = rng.int(min, max);
}

const APPLY: Record<InvoiceArchetype, Apply> = {
  clean_match: (rng, draft) => {
    if (rng.chance(0.12)) draft.daysSinceChange = rng.int(6, 55);
    if (rng.chance(0.06)) {
      draft.prior = invoiceCode(rng.int(1000, 99999));
      draft.priorStatus = 'cancelled';
    }
  },
  clerical_weight: (rng, draft, difficulty) => {
    if (difficulty === 'hard') overbill(rng, draft, 0.1, 0.2);
    else if (rng.chance(0.8)) overbill(rng, draft, 0.03, 0.12);
    else {
      overbill(rng, draft, 0.03, 0.1);
      draft.weightInvoice = draft.weightBol - (draft.weightInvoice - draft.weightBol);
    }
  },
  clerical_rate: (rng, draft, difficulty) =>
    difficulty === 'hard' ? padRate(rng, draft, 0.12, 0.2) : padRate(rng, draft, 0.04, 0.12),
  clerical_consignee: (rng, draft) => twoSites(rng, draft),
  clerical_duplicate: (rng, draft) => repeatInvoice(rng, draft, true, 0.3),
  bank_change_verified: (rng, draft) => {
    if (rng.chance(0.45)) changeBank(rng, draft);
    else masterChanged(rng, draft, 4, 28);
  },
  new_vendor_clean: (rng, draft) => {
    draft.daysSinceChange = rng.int(3, 25);
  },
  ambiguous_legit: (rng, draft) => ambiguous(rng, draft),
  bank_detail_diversion: (rng, draft) => {
    changeBank(rng, draft);
    if (rng.chance(0.2)) draft.daysSinceChange = rng.int(10, 60);
  },
  weight_overbilling: (rng, draft, difficulty) => {
    if (difficulty === 'hard') overbill(rng, draft, 0.06, 0.12);
    else if (difficulty === 'medium') overbill(rng, draft, 0.1, 0.25);
    else overbill(rng, draft, 0.18, 0.4);
  },
  consignee_swap: (rng, draft) => swapConsignee(rng, draft),
  duplicate_billing: (rng, draft) => repeatInvoice(rng, draft, false, 0.85),
  rate_padding: (rng, draft, difficulty) => {
    if (difficulty === 'hard') padRate(rng, draft, 0.07, 0.12);
    else if (difficulty === 'medium') padRate(rng, draft, 0.1, 0.22);
    else padRate(rng, draft, 0.18, 0.35);
  },
  stealth_consistent_invoice: (rng, draft) => {
    if (rng.chance(0.6)) masterChanged(rng, draft, 3, 30);
    else draft.daysSinceChange = rng.chance(0.7) ? rng.int(3, 30) : draft.daysSinceChange;
    if (rng.chance(0.4)) {
      draft.weightBol = draft.weightInvoice = Math.max(150, Math.round(draft.weightBol / 50) * 50);
      draft.rateContract = draft.rateInvoice = round(Math.round(draft.rateContract * 20) / 20, 2);
    }
  },
  ambiguous_fraud: (rng, draft) => ambiguous(rng, draft),
};

function ambiguous(rng: Rng, draft: InvoiceDraft): void {
  if (rng.chance(0.7)) masterChanged(rng, draft, 8, 35);
  else draft.daysSinceChange = rng.int(8, 35);
}

export function drawInvoice(
  rng: Rng,
  archetype: InvoiceArchetype,
  difficulty: Difficulty,
): InvoiceDraft {
  const draft = baseInvoice(rng);
  draft.fraud = isFraudInvoice(archetype);
  APPLY[archetype](rng, draft, difficulty);
  draft.total = round(draft.weightInvoice * draft.rateInvoice, 2);
  return draft;
}

export const randomSite = (rng: Rng): string => rng.pick(SITES);
