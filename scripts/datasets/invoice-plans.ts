import type { CueRoll } from './common';
import { INVOICE_REMARK_CUES, type InvoiceRemarkCue } from './invoice-cues-remarks';
import { RECEIVING_CUES, type ReceivingCue } from './invoice-cues-receiving';
import type { InvoiceArchetype } from './invoice-model';
import type { GenericPlan, GenericPlanSet } from './plans';

export const REMARK_BANKS = INVOICE_REMARK_CUES;
export const RECEIVING_BANKS = RECEIVING_CUES;

const REMARK_ORDER: Record<InvoiceRemarkCue, number> = {
  bank_change_notice: 1,
  reweigh_note: 2,
  surcharge_note: 2,
  consignee_note: 2,
  reissue_note: 2,
  urgent_payment: 3,
  neutral_remark: 4,
};

const RECEIVING_ORDER: Record<ReceivingCue, number> = {
  new_vendor_note: 1,
  callback_verified: 1,
  callback_weak: 1,
  email_confirmed: 1,
  booking_amendment: 2,
  prior_invoice_note: 2,
  scale_ticket: 2,
  registry_match: 3,
  contract_on_file: 3,
  pod_filed: 4,
  neutral_receiving: 5,
};

export const remarkRank = (cue: InvoiceRemarkCue): number => REMARK_ORDER[cue];
export const receivingRank = (cue: ReceivingCue): number => RECEIVING_ORDER[cue];

const LENGTHS = [
  [1, 62],
  [2, 38],
] as const;

const remarks = (rolls: readonly CueRoll<InvoiceRemarkCue>[]): GenericPlan<InvoiceRemarkCue> => ({
  rolls,
  keep: 1,
  lengths: LENGTHS,
});

const receiving = (rolls: readonly CueRoll<ReceivingCue>[]): GenericPlan<ReceivingCue> => ({
  rolls,
  keep: 1,
  lengths: LENGTHS,
});

export interface InvoicePlanSet {
  remarks: GenericPlanSet<InvoiceRemarkCue>;
  receiving: GenericPlanSet<ReceivingCue>;
}

const AMBIGUOUS: InvoicePlanSet = {
  remarks: {
    hard: remarks([
      ['bank_change_notice', 0.45],
      ['urgent_payment', 0.2],
      ['neutral_remark', 0.15],
    ]),
  },
  receiving: {
    hard: receiving([
      ['callback_verified', 0.2],
      ['callback_weak', 0.2],
      ['email_confirmed', 0.25],
      ['registry_match', 0.2],
      ['new_vendor_note', 0.1],
      ['pod_filed', 0.15],
      ['contract_on_file', 0.15],
      ['neutral_receiving', 0.1],
    ]),
  },
};

export const INVOICE_PLANS: Record<InvoiceArchetype, InvoicePlanSet> = {
  clean_match: {
    remarks: {
      easy: remarks([
        ['neutral_remark', 0.3],
        ['urgent_payment', 0.06],
      ]),
      medium: remarks([
        ['neutral_remark', 0.3],
        ['urgent_payment', 0.1],
      ]),
    },
    receiving: {
      easy: receiving([
        ['pod_filed', 0.35],
        ['neutral_receiving', 0.3],
        ['contract_on_file', 0.15],
        ['scale_ticket', 0.12],
        ['registry_match', 0.05],
      ]),
      medium: receiving([
        ['pod_filed', 0.3],
        ['neutral_receiving', 0.3],
        ['contract_on_file', 0.2],
        ['scale_ticket', 0.15],
        ['registry_match', 0.08],
      ]),
    },
  },
  clerical_weight: {
    remarks: {
      easy: remarks([
        ['reweigh_note', 0.5],
        ['neutral_remark', 0.2],
        ['urgent_payment', 0.05],
      ]),
      medium: remarks([
        ['reweigh_note', 0.4],
        ['neutral_remark', 0.2],
        ['urgent_payment', 0.08],
      ]),
      hard: remarks([
        ['reweigh_note', 0.65],
        ['neutral_remark', 0.1],
      ]),
    },
    receiving: {
      easy: receiving([
        ['scale_ticket', 0.4],
        ['pod_filed', 0.2],
        ['contract_on_file', 0.1],
        ['neutral_receiving', 0.2],
      ]),
      hard: receiving([
        ['scale_ticket', 0.5],
        ['registry_match', 0.25],
        ['contract_on_file', 0.3],
        ['pod_filed', 0.2],
      ]),
    },
  },
  clerical_rate: {
    remarks: {
      easy: remarks([
        ['surcharge_note', 0.55],
        ['neutral_remark', 0.15],
        ['urgent_payment', 0.05],
      ]),
      medium: remarks([
        ['surcharge_note', 0.45],
        ['neutral_remark', 0.15],
        ['urgent_payment', 0.08],
      ]),
      hard: remarks([
        ['surcharge_note', 0.7],
        ['neutral_remark', 0.1],
      ]),
    },
    receiving: {
      easy: receiving([
        ['contract_on_file', 0.35],
        ['pod_filed', 0.2],
        ['neutral_receiving', 0.25],
        ['registry_match', 0.05],
      ]),
      hard: receiving([
        ['contract_on_file', 0.6],
        ['registry_match', 0.2],
        ['pod_filed', 0.2],
      ]),
    },
  },
  clerical_consignee: {
    remarks: {
      easy: remarks([
        ['consignee_note', 0.5],
        ['neutral_remark', 0.15],
      ]),
      medium: remarks([
        ['consignee_note', 0.4],
        ['neutral_remark', 0.15],
        ['urgent_payment', 0.06],
      ]),
    },
    receiving: {
      easy: receiving([
        ['booking_amendment', 0.45],
        ['pod_filed', 0.25],
        ['neutral_receiving', 0.2],
      ]),
      hard: receiving([
        ['booking_amendment', 0.55],
        ['pod_filed', 0.3],
        ['registry_match', 0.15],
      ]),
    },
  },
  clerical_duplicate: {
    remarks: {
      easy: remarks([
        ['reissue_note', 0.65],
        ['neutral_remark', 0.1],
        ['urgent_payment', 0.1],
      ]),
      medium: remarks([
        ['reissue_note', 0.55],
        ['neutral_remark', 0.1],
        ['urgent_payment', 0.1],
      ]),
    },
    receiving: {
      easy: receiving([
        ['prior_invoice_note', 0.55],
        ['neutral_receiving', 0.15],
        ['pod_filed', 0.15],
      ]),
      hard: receiving([
        ['prior_invoice_note', 0.5],
        ['pod_filed', 0.2],
        ['registry_match', 0.15],
      ]),
    },
  },
  bank_change_verified: {
    remarks: {
      medium: remarks([
        ['bank_change_notice', 0.7],
        ['urgent_payment', 0.08],
        ['neutral_remark', 0.1],
      ]),
      hard: remarks([
        ['bank_change_notice', 0.65],
        ['urgent_payment', 0.1],
      ]),
    },
    receiving: {
      medium: receiving([
        ['callback_verified', 0.85],
        ['email_confirmed', 0.12],
        ['callback_weak', 0.08],
        ['registry_match', 0.25],
        ['contract_on_file', 0.2],
        ['neutral_receiving', 0.1],
      ]),
      hard: receiving([
        ['callback_verified', 0.9],
        ['email_confirmed', 0.1],
        ['callback_weak', 0.08],
        ['registry_match', 0.3],
        ['contract_on_file', 0.25],
      ]),
    },
  },
  new_vendor_clean: {
    remarks: {
      medium: remarks([
        ['neutral_remark', 0.3],
        ['urgent_payment', 0.12],
      ]),
    },
    receiving: {
      medium: receiving([
        ['new_vendor_note', 0.7],
        ['registry_match', 0.4],
        ['contract_on_file', 0.3],
        ['pod_filed', 0.25],
        ['neutral_receiving', 0.1],
      ]),
      hard: receiving([
        ['new_vendor_note', 0.8],
        ['registry_match', 0.45],
        ['contract_on_file', 0.3],
        ['pod_filed', 0.25],
      ]),
    },
  },
  ambiguous_legit: AMBIGUOUS,
  bank_detail_diversion: {
    remarks: {
      easy: remarks([
        ['bank_change_notice', 0.8],
        ['urgent_payment', 0.4],
        ['neutral_remark', 0.05],
      ]),
      medium: remarks([
        ['bank_change_notice', 0.7],
        ['urgent_payment', 0.3],
        ['neutral_remark', 0.1],
      ]),
      hard: remarks([
        ['bank_change_notice', 0.5],
        ['urgent_payment', 0.2],
        ['neutral_remark', 0.15],
      ]),
    },
    receiving: {
      easy: receiving([
        ['email_confirmed', 0.3],
        ['callback_weak', 0.25],
        ['callback_verified', 0.04],
        ['registry_match', 0.06],
        ['contract_on_file', 0.1],
        ['pod_filed', 0.15],
        ['neutral_receiving', 0.15],
      ]),
      medium: receiving([
        ['email_confirmed', 0.3],
        ['callback_weak', 0.3],
        ['callback_verified', 0.08],
        ['registry_match', 0.1],
        ['contract_on_file', 0.1],
        ['pod_filed', 0.15],
      ]),
      hard: receiving([
        ['callback_verified', 0.2],
        ['callback_weak', 0.3],
        ['email_confirmed', 0.2],
        ['registry_match', 0.2],
        ['contract_on_file', 0.15],
      ]),
    },
  },
  weight_overbilling: {
    remarks: {
      easy: remarks([
        ['reweigh_note', 0.35],
        ['urgent_payment', 0.2],
        ['neutral_remark', 0.1],
      ]),
      medium: remarks([
        ['reweigh_note', 0.4],
        ['urgent_payment', 0.15],
        ['neutral_remark', 0.1],
      ]),
      hard: remarks([
        ['reweigh_note', 0.45],
        ['urgent_payment', 0.1],
      ]),
    },
    receiving: {
      easy: receiving([
        ['scale_ticket', 0.3],
        ['pod_filed', 0.2],
        ['neutral_receiving', 0.25],
        ['contract_on_file', 0.1],
      ]),
      hard: receiving([
        ['scale_ticket', 0.3],
        ['pod_filed', 0.2],
        ['contract_on_file', 0.2],
        ['registry_match', 0.1],
      ]),
    },
  },
  consignee_swap: {
    remarks: {
      easy: remarks([
        ['consignee_note', 0.4],
        ['urgent_payment', 0.2],
        ['neutral_remark', 0.1],
      ]),
      medium: remarks([
        ['consignee_note', 0.35],
        ['urgent_payment', 0.15],
        ['neutral_remark', 0.1],
      ]),
    },
    receiving: {
      easy: receiving([
        ['booking_amendment', 0.2],
        ['pod_filed', 0.2],
        ['neutral_receiving', 0.2],
      ]),
      medium: receiving([
        ['booking_amendment', 0.3],
        ['pod_filed', 0.2],
        ['neutral_receiving', 0.15],
        ['registry_match', 0.05],
      ]),
    },
  },
  duplicate_billing: {
    remarks: {
      easy: remarks([
        ['reissue_note', 0.45],
        ['urgent_payment', 0.2],
        ['neutral_remark', 0.1],
      ]),
      medium: remarks([
        ['reissue_note', 0.5],
        ['urgent_payment', 0.15],
        ['neutral_remark', 0.1],
      ]),
      hard: remarks([
        ['reissue_note', 0.5],
        ['neutral_remark', 0.15],
      ]),
    },
    receiving: {
      easy: receiving([
        ['prior_invoice_note', 0.5],
        ['neutral_receiving', 0.2],
        ['pod_filed', 0.15],
      ]),
      medium: receiving([
        ['prior_invoice_note', 0.45],
        ['neutral_receiving', 0.2],
        ['pod_filed', 0.15],
      ]),
    },
  },
  rate_padding: {
    remarks: {
      easy: remarks([
        ['surcharge_note', 0.35],
        ['urgent_payment', 0.2],
        ['neutral_remark', 0.1],
      ]),
      medium: remarks([
        ['surcharge_note', 0.4],
        ['urgent_payment', 0.15],
        ['neutral_remark', 0.1],
      ]),
      hard: remarks([
        ['surcharge_note', 0.5],
        ['neutral_remark', 0.1],
      ]),
    },
    receiving: {
      easy: receiving([
        ['contract_on_file', 0.25],
        ['neutral_receiving', 0.2],
        ['pod_filed', 0.15],
        ['registry_match', 0.05],
      ]),
      hard: receiving([
        ['contract_on_file', 0.3],
        ['pod_filed', 0.2],
        ['registry_match', 0.1],
      ]),
    },
  },
  stealth_consistent_invoice: {
    remarks: {
      hard: remarks([
        ['bank_change_notice', 0.35],
        ['urgent_payment', 0.3],
        ['neutral_remark', 0.2],
      ]),
    },
    receiving: {
      hard: receiving([
        ['email_confirmed', 0.25],
        ['callback_weak', 0.2],
        ['callback_verified', 0.12],
        ['registry_match', 0.2],
        ['pod_filed', 0.2],
        ['contract_on_file', 0.15],
        ['neutral_receiving', 0.1],
      ]),
    },
  },
  ambiguous_fraud: AMBIGUOUS,
};
