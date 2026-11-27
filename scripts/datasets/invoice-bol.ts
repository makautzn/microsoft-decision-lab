import { createRng } from '@shared/index';
import {
  AMBIGUITY_NOTE,
  LEGACY_SCORE_NOTE,
  PRIVACY_SYNTHETIC,
  SLICE_NOTE,
  SYNTHETIC_LIMITATION,
  enrichmentNote,
} from './cards';
import {
  REGION_WEIGHTS,
  countBy,
  describeCounts,
  finalizeDataset,
  formatId,
  percent,
  planRecords,
  seedFor,
  type DatasetBuild,
  type RawRecord,
} from './common';
import { drawInvoice } from './invoice-draft';
import { INVOICE_FIELDS } from './invoice-fields';
import {
  allowedReceivingCue,
  allowedRemarkCue,
  bolText,
  invoiceLegacyScore,
  invoiceText,
  invoiceVars,
} from './invoice-features';
import {
  FRAUD_INVOICE_ARCHETYPES,
  INVOICE_QUOTAS,
  ISSUE_TYPES,
  LEGIT_INVOICE_ARCHETYPES,
} from './invoice-model';
import {
  INVOICE_PLANS,
  RECEIVING_BANKS,
  REMARK_BANKS,
  receivingRank,
  remarkRank,
} from './invoice-plans';
import { planOf, writeOptional } from './plans';

export const INVOICE_BOL_ID = 'invoice-bol-consistency';

const REALISTIC_FRAUD_RATE = 0.01;

export function buildInvoiceBol(): DatasetBuild {
  const rng = createRng(seedFor(INVOICE_BOL_ID));
  const plan = planRecords(rng, INVOICE_QUOTAS);
  const records: RawRecord[] = plan.map((entry, index) => {
    const draft = drawInvoice(rng, entry.archetype, entry.difficulty);
    const region = rng.weighted(REGION_WEIGHTS);
    const plans = INVOICE_PLANS[entry.archetype];
    const vars = invoiceVars(rng, draft);
    const remarks = writeOptional(
      rng,
      REMARK_BANKS,
      'en',
      planOf(plans.remarks, entry.difficulty),
      {
        vars,
        filler: 'neutral_remark',
        allowed: allowedRemarkCue(draft),
        rank: remarkRank,
      },
    );
    const receiving = writeOptional(
      rng,
      RECEIVING_BANKS,
      'en',
      planOf(plans.receiving, entry.difficulty),
      {
        vars,
        filler: 'neutral_receiving',
        allowed: allowedReceivingCue(draft),
        rank: receivingRank,
      },
    );
    return {
      doc_id: formatId('DOC', index + 1),
      invoice_text: invoiceText(draft, remarks),
      bol_text: bolText(draft, receiving),
      payment_instruction_change: draft.paymentChange,
      days_since_last_vendor_change: draft.daysSinceChange,
      segment: draft.segment,
      region,
      difficulty: entry.difficulty,
      lang: 'en',
      legacy_score: invoiceLegacyScore(rng, draft),
      archetype: entry.archetype,
      has_discrepancy: draft.issue !== 'none',
      issue_type: draft.issue,
      is_fraud: draft.fraud,
    };
  });

  const total = records.length;
  const fraud = records.filter((record) => record.is_fraud === true);
  const hard = (isFraud: boolean): number =>
    records.filter((record) => record.difficulty === 'hard' && record.is_fraud === isFraud).length;
  const discrepant = records.filter((record) => record.has_discrepancy === true);
  const fraudConsistent = fraud.filter((record) => record.has_discrepancy === false).length;
  const honestMismatch = discrepant.filter((record) => record.is_fraud === false).length;
  const issues = describeCounts(
    countBy(records, (record) => String(record.issue_type)),
    ISSUE_TYPES,
    total,
  );
  const prevalenceNote = enrichmentNote(fraud.length, total, REALISTIC_FRAUD_RATE);

  return finalizeDataset({
    id: INVOICE_BOL_ID,
    title: 'Invoice and bill of lading consistency',
    description: `${total} synthetic freight invoices, each paired with the bill of lading, contract rate and vendor-master data it is matched against. Labels: has_discrepancy, issue_type (none, bank_detail_change, weight_mismatch, consignee_mismatch, duplicate_invoice, rate_mismatch) and is_fraud, which is deliberately not the same thing as a discrepancy.`,
    track: 'fraud',
    prevalenceNote,
    suggestedBaseRate: REALISTIC_FRAUD_RATE,
    fields: INVOICE_FIELDS,
    records,
    nullable: ['days_since_last_vendor_change'],
    card: {
      purpose:
        'Test whether a decision model can read a vendor invoice against the bill of lading, contract rate and vendor master and tell three things apart: do the documents disagree, what is the disagreement, and is it deliberate fraud or an honest mistake. Accounts payable teams need to stop payment diversion and double billing without treating every clerical error or verified bank change as fraud.',
      composition: `${total} invoice and bill of lading pairs: ${fraud.length} deliberate fraud (${percent(fraud.length, total)}) and ${total - fraud.length} legitimate. ${discrepant.length} pairs have a discrepancy, of which ${honestMismatch} are honest (clerical errors, verified bank changes) and ${discrepant.length - honestMismatch} are fraud; ${fraudConsistent} fraudulent invoices have fully consistent documents. Issue types: ${issues}. ${hard(true)} of the fraud and ${hard(false)} of the legitimate records are hard (fraud with consistent paperwork; legitimate invoices with honest mismatches, large corrections or bank changes that were verified by call-back). Each row has a one-line invoice summary, a one-line bill of lading and vendor-master summary and two structured features, all in English. days_since_last_vendor_change is null when no vendor-master change is on record.`,
      limitations: `${SYNTHETIC_LIMITATION} ${prevalenceNote} The lang slice is constant (en) here. has_discrepancy and is_fraud are deliberately different labels: honest errors and verified changes are legitimate, and some fraud leaves the documents consistent. Money amounts and weights are plausible but not calibrated to any real lane or tariff. ${AMBIGUITY_NOTE}`,
      intendedUse:
        'Binary (has_discrepancy, is_fraud) and multiclass (issue_type) evaluations on structured text; measuring whether a model separates fraud from honest discrepancies instead of flagging every mismatch; comparing against the simulated legacy_score; slicing by vendor segment, region and difficulty.',
      notIntendedFor:
        'Training or tuning production accounts-payable controls, estimating real invoice fraud losses, benchmarking a real matching engine, or deciding any real payment. The archetype column reveals the answer and must never be used as an input.',
      labelling: `Every record starts from a latent scenario (legitimate: ${LEGIT_INVOICE_ARCHETYPES.join(', ')}; fraud: ${FRAUD_INVOICE_ARCHETYPES.join(', ')}). The invoice, bill of lading and vendor-master values and the free-text remarks and receiving notes are generated from the scenario with noise, so labels are never a rule applied to visible fields. issue_type is the first disagreement a matcher would raise (none when the documents agree) and has_discrepancy is issue_type other than none. is_fraud follows the scenario's intent, so honest clerical errors and verified bank changes are not fraud. Size ranges of honest and fraudulent weight and rate errors overlap. ${LEGACY_SCORE_NOTE} In this set the engine matches fields (remit-to, weight, rate, consignee, earlier invoices, recent vendor changes) and cannot read the remarks or the receiving note.`,
      privacy: `${PRIVACY_SYNTHETIC} ${SLICE_NOTE}`,
    },
  });
}
