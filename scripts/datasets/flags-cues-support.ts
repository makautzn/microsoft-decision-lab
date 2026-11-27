import type { RedFlag } from './flags-model';

/** Reassuring statements about a flag that is NOT present; each is only used when the features agree. */
export const ABSENCE_PHRASES: Record<RedFlag, readonly string[]> = {
  new_account: [
    'Established account with a long shipping history.',
    'The customer has shipped with us for years.',
    'The account is well established, with regular monthly volumes.',
    'Long-standing customer with a clean delivery record.',
    'Repeat shipper with many completed orders.',
    'A regular customer; this order looks like the earlier ones.',
    'The account has a steady pattern of bookings.',
    'Plenty of completed deliveries on this account.',
  ],
  address_mismatch: [
    'Billing and delivery addresses are the same.',
    'Delivery goes to the registered company address.',
    'The ship-to address matches the account on file.',
    'Address details line up with previous orders.',
    'Destination is a regular drop-off point for this customer.',
    'No change in delivery address compared with earlier bookings.',
    'The delivery location is unchanged from the last shipment.',
    'Ship-to is the usual warehouse for this account.',
  ],
  urgent_pressure: [
    'Standard lead time, no rush requested.',
    'The customer is happy with the normal transit time.',
    'No deadline pressure; regular schedule.',
    'The booking was made well ahead of the requested date.',
    'The pickup window is flexible.',
    'The delivery date is not time-critical.',
    'The requester was relaxed about timing.',
    'Ordinary schedule with room for the usual checks.',
  ],
  third_party_pickup: [
    "Pickup will be done by the customer's own driver.",
    "The account holder's staff will hand over the goods.",
    'Collection is by the usual contact on the account.',
    'Handover is to the registered contact person at the dock.',
    'The pickup contact is the same as the booking contact.',
    'Regular carrier slot; the usual driver is expected.',
    'Goods will be released to the authorised pickup contact.',
    'Dock handover is by the named staff member listed on the account.',
  ],
  payment_inconsistency: [
    'Payment is on the usual terms for this account.',
    'The payer matches the account holder.',
    'Payment details agree with the account.',
    'Settlement uses the regular details already on file.',
    'The payment method is the one used on previous bookings.',
    'There is no change to the payment details on the account.',
    'Billing details are consistent with the account.',
    'Payment came through on the first attempt in the usual way.',
  ],
  unusual_routing: [
    'The route is the normal direct lane.',
    'Standard routing with no extra transfers.',
    'The planned lane is the regular one for this origin and destination.',
    'Routing is direct with a single linehaul.',
    'No unusual stops on the planned route.',
    'The shipment follows the usual hub-to-hub path.',
    'A single carrier from pickup to delivery.',
    'The transit plan matches earlier lanes for the customer.',
  ],
};

/** Verifying context: checks a reviewer would find reassuring. Legitimate cases carry it more often. */
export const VERIFIED_PHRASES: readonly string[] = [
  'The customer called back on the number held in the account and confirmed the booking.',
  'Company details match the business registry entry.',
  'There is a signed contract with this customer on file.',
  'The account manager spoke with the buyer and vouched for the order.',
  'A call-back to the registered number confirmed the shipment details.',
  'The consignee was confirmed in writing by the purchasing department.',
  "The purchase order was matched to the customer's own system reference.",
  "Accounts payable confirmed that payment comes from the customer's group treasury under a standing arrangement.",
  'Trading name and premises were checked against the registry and match.',
];

/** Assurances that cannot be checked. Suspicious cases carry them more often, but honest customers use them too. */
export const UNVERIFIED_PHRASES: readonly string[] = [
  'The requester says everything was already agreed with the account manager.',
  'Customer states that the paperwork will follow after pickup.',
  'They mention an existing arrangement but could not name the contact.',
  'The requester says the details were confirmed earlier by e-mail.',
  'The customer assures us that all documents are in order.',
  'The requester promised to send supporting documents later today.',
  'According to the requester, a colleague already cleared this order.',
  'They explain that the usual contact is away and someone else is booking.',
];

export const NEUTRAL_PHRASES: readonly string[] = [
  'Nothing else stands out on the booking.',
  'Shipping documents were uploaded with the booking.',
  'The cargo description matches the commercial invoice.',
  'Packing details were supplied in full.',
  'The booking confirmation went to the contact on the account.',
  'The pickup window is on a weekday morning.',
  'The goods are palletised and ready at the dock.',
  'Dimensions and weight were entered by the customer.',
  'A tracking reference was requested by the customer.',
];
