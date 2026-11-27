import type { CueBank } from './text';

export const INVOICE_REMARK_CUES = {
  bank_change_notice: {
    en: [
      'Our bank details have changed, please use the remit-to shown on this invoice from now on.',
      'Payment instructions updated; the remit-to above replaces the previous one.',
      'Please note the new remittance details on this invoice.',
      'We have moved to a new bank, so remit to the account referenced above for this and future invoices.',
      'Change of remittance account effective with this invoice.',
      'Kindly use the updated remit-to reference above; the old account is closed.',
      'New remittance details apply from this invoice onward.',
      'Our accounts team has switched banks, so the remit-to reference has changed.',
      'Please update your records with the remit-to shown here.',
    ],
  },
  urgent_payment: {
    en: [
      'Please settle this invoice by {weekday} to avoid delays on upcoming pickups.',
      'Early payment appreciated as we are closing our books this week.',
      'Kindly prioritise this payment, it is already past the agreed date.',
      'Payment within two days please; our cash cycle is tight this month.',
      'We would be grateful for same-week settlement.',
      'Please expedite payment, future pickups may be delayed otherwise.',
      'This invoice is due immediately; a prompt transfer would be appreciated.',
      'Please pay as soon as possible as our fuel supplier is waiting on us.',
      'Quick turnaround on payment appreciated.',
    ],
  },
  surcharge_note: {
    en: [
      'Includes fuel surcharge and tail-lift fee.',
      'Rate includes the seasonal capacity surcharge.',
      'Total reflects a fuel adjustment for the period.',
      'Additional charges: waiting time at the dock and a congestion fee.',
      'Rate shown includes a low-emission zone surcharge and a toll supplement.',
      'A residential delivery fee is included in the rate.',
      'Includes a re-delivery charge for the first failed attempt.',
      'Extra pallet-handling fee included, as usual for this lane.',
      'Rate includes a peak-season surcharge.',
    ],
  },
  reissue_note: {
    en: [
      'Resubmitted because no payment advice was received.',
      'Revised invoice, replaces the earlier one for this shipment.',
      'Re-sent as the first copy may have been lost in transit.',
      'Second copy of this invoice; please match it against the original.',
      'Reissued with a corrected reference.',
      'Issued again after our system migration.',
      'Reminder copy for the shipment above.',
      'Updated invoice following a billing run correction.',
      'Re-issued, the original number was cancelled on our side.',
    ],
  },
  reweigh_note: {
    en: [
      'Weight is the certified scale weight from our terminal.',
      'Re-weighed on arrival at the hub, figure updated.',
      'Billed on chargeable weight, which includes packaging.',
      'Weight adjusted after the dimensional weight calculation.',
      'Pallets re-weighed on our dock scale.',
      'Includes the pallet tare weight.',
      'Weight per our weighbridge ticket.',
      'Billed weight is rounded up to the next 10 kg.',
      'Weight taken from the consolidated manifest.',
    ],
  },
  consignee_note: {
    en: [
      'Delivered to the alternate receiving site as requested by the customer.',
      'Delivery address amended after booking, see revised instruction.',
      "Goods were released to the consignee's nominated agent.",
      'Drop-off moved to the secondary warehouse on the day.',
      "Consignee's receiving dock changed at short notice.",
      'Delivered to the sister branch of the consignee.',
      "Handed over at the customer's other site, signed on arrival.",
      'Recipient name per the latest delivery instruction.',
      'Delivered to {site} instead of the booked address.',
    ],
  },
  neutral_remark: {
    en: [
      'Thank you for your business.',
      'Delivered on schedule.',
      'No exceptions reported on this shipment.',
      'Please quote the invoice number with your payment.',
      'Standard terms apply.',
      'Shipment completed without issues.',
      'Invoice covers the full consignment.',
      'Please contact our billing team with any questions.',
      'Pickup and delivery completed as booked.',
    ],
  },
} as const satisfies Record<string, CueBank>;

export type InvoiceRemarkCue = keyof typeof INVOICE_REMARK_CUES;
