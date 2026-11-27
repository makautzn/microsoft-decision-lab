import type { Rng } from '@shared/index';
import { legacyScore } from './baseline';
import type { ReceivingCue } from './invoice-cues-receiving';
import type { InvoiceRemarkCue } from './invoice-cues-remarks';
import { randomSite } from './invoice-draft';
import type { InvoiceDraft } from './invoice-model';
import { formatInt } from './text';
import { WEEKDAYS, depotName } from './vocab';

/** "12,345.60": two decimals always, so the amounts line up like they do on a real invoice. */
export function money(value: number): string {
  const cents = Math.round(value * 100);
  return `${formatInt(Math.floor(cents / 100), 'en')}.${String(cents % 100).padStart(2, '0')}`;
}

const rate = (value: number): string => `${value.toFixed(2)} USD/kg`;
const kilos = (value: number): string => `${formatInt(value, 'en')} kg`;

export function invoiceText(draft: InvoiceDraft, remarks: string | undefined): string {
  const parts = [
    draft.invoiceNo,
    `Vendor: ${draft.vendor}`,
    `Shipment: ${draft.shipment}`,
    `Consignee: ${draft.consigneeInvoice}`,
    `Dated: ${draft.invoiceDate}`,
    `Billed weight: ${kilos(draft.weightInvoice)}`,
    `Rate: ${rate(draft.rateInvoice)}`,
    `Total: ${money(draft.total)} USD`,
    `Remit to: ${draft.remitInvoice}`,
    `Terms: ${draft.terms}`,
  ];
  if (remarks) parts.push(`Remarks: ${remarks}`);
  return parts.join(' | ');
}

export function bolText(draft: InvoiceDraft, receiving: string | undefined): string {
  const prior = draft.prior ? `${draft.prior} (${draft.priorStatus ?? 'open'})` : 'none';
  const parts = [
    draft.bolNo,
    `Shipment: ${draft.shipment}`,
    `Carrier: ${draft.carrier}`,
    `Consignee: ${draft.consigneeBol}`,
    `Pieces: ${draft.pieces}`,
    `Gross weight: ${kilos(draft.weightBol)}`,
    `Contract rate: ${rate(draft.rateContract)} (${draft.contract})`,
    `Vendor master remit-to: ${draft.remitMaster}`,
    `Delivered: ${draft.deliveredOn}`,
    `Prior invoices for this shipment: ${prior}`,
  ];
  if (receiving) parts.push(`Receiving note: ${receiving}`);
  return parts.join(' | ');
}

export function invoiceVars(rng: Rng, draft: InvoiceDraft): Record<string, string | number> {
  return {
    weekday: rng.pick(WEEKDAYS.en),
    contract: draft.contract,
    prior: draft.prior ?? 'n/a',
    days: draft.daysSinceChange ?? 0,
    depot: depotName(rng),
    site: randomSite(rng),
    vendor: draft.vendor,
  };
}

/** A sentence is skipped when the structured documents next to it contradict it. */
export function allowedRemarkCue(draft: InvoiceDraft): (cue: InvoiceRemarkCue) => boolean {
  return (cue) => {
    switch (cue) {
      case 'bank_change_notice':
        return draft.paymentChange;
      case 'surcharge_note':
        return draft.rateInvoice > draft.rateContract;
      case 'reweigh_note':
        return draft.weightInvoice !== draft.weightBol;
      case 'consignee_note':
        return draft.consigneeInvoice !== draft.consigneeBol;
      case 'reissue_note':
        return draft.prior !== null;
      default:
        return true;
    }
  };
}

export function allowedReceivingCue(draft: InvoiceDraft): (cue: ReceivingCue) => boolean {
  return (cue) => {
    switch (cue) {
      case 'callback_verified':
      case 'callback_weak':
      case 'email_confirmed':
        return draft.paymentChange;
      case 'new_vendor_note':
        return !draft.paymentChange && draft.daysSinceChange !== null && draft.daysSinceChange < 45;
      case 'booking_amendment':
        return draft.consigneeInvoice !== draft.consigneeBol;
      case 'prior_invoice_note':
        return draft.prior !== null;
      default:
        return true;
    }
  };
}

/** The simulated legacy engine for invoices: field-to-field matching rules; it cannot read the free-text notes. */
export function invoiceLegacyScore(rng: Rng, draft: InvoiceDraft): number {
  const weightGap = Math.abs(draft.weightInvoice - draft.weightBol) / draft.weightBol;
  const recentChange = draft.daysSinceChange !== null && draft.daysSinceChange < 30;
  return legacyScore(rng, -3.0, 0.5, [
    [draft.paymentChange, 1.4],
    [recentChange, 0.9],
    [draft.remitInvoice !== draft.remitMaster, 1.6],
    [weightGap > 0.08, 1.5],
    [draft.rateInvoice > draft.rateContract * 1.05, 1.4],
    [draft.consigneeInvoice !== draft.consigneeBol, 1.3],
    [draft.prior !== null, 1.6],
    [draft.total > 10000, 0.4],
  ]);
}
