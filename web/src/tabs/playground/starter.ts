import type { DecisionRequest } from '@shared/index';

/** Describes the request the Playground is currently showing, for the "About this example" section. */
export interface ExampleInfo {
  id: string;
  title: string;
  summary: string;
  whatToNotice: string[];
}

export const STARTER_ID = 'starter';

export const STARTER_INFO: ExampleInfo = {
  id: STARTER_ID,
  title: 'Starter: a booking from the portal',
  summary:
    'One freight booking with a few unusual details, asked three ways: yes/no, choice and score.',
  whatToNotice: [
    'The yes/no question returns a probability, not a verdict. Move its threshold to see where the reading flips.',
    'The choice question gives every option its own probability, including the "cannot_tell" option that lets the model decline.',
    'The score question returns a probability for each level, summarised as one number along the scale.',
  ],
};

/**
 * A built-in logistics request that works before the scenario library has loaded. It uses behaviour only
 * (account age, payment, documents), never where a party is located.
 */
export const STARTER_REQUEST: DecisionRequest = {
  state: [
    'Booking BK-20418, received at 02:14 UTC through the self-service portal.',
    'Shipper: Northwind Parts Ltd. The account was opened 3 days ago and this is its first booking.',
    'Cargo: 12 pallets of consumer electronics, declared value EUR 184,000, 2,300 kg.',
    "Route: Rotterdam to a freight forwarder's warehouse in Gdańsk.",
    'Consignee: Fabrikam Traders. The delivery contact was changed twice after the booking was confirmed.',
    "Payment: prepaid card. The billing name is different from the shipper's name.",
    'Shipper note: "Urgent. Please release the cargo without waiting for the signed bill of lading."',
  ].join('\n'),
  questions: {
    fraud_risk: {
      type: 'noul',
      instructions:
        'Is this booking likely to be fraudulent, so that a person should review it before the cargo is released?',
      criteria: {
        true: 'Several independent signals suggest the booking is not what it claims to be, such as a new account, a payer who is not the shipper, or pressure to skip documents.',
        false:
          'The booking looks like ordinary freight business: the parties, payment and documents are consistent and nothing needs checking before release.',
      },
    },
    typology: {
      type: 'choice',
      instructions: 'Which kind of problem, if any, does this booking most resemble?',
      criteria: {
        payment_mismatch:
          'The payer is not the shipper, or the payment method does not fit the account.',
        cargo_diversion: 'Delivery details or contacts are being changed to redirect the goods.',
        fake_identity:
          'The shipper or consignee looks like a newly created or impersonated business.',
        document_tampering: 'Documents are missing, altered or being bypassed.',
        no_pattern: 'The booking looks routine and matches none of the patterns above.',
        cannot_tell: 'The situation does not contain enough information to choose.',
      },
    },
    severity: {
      type: 'score',
      instructions:
        'How urgently should a person review this booking before the cargo is released?',
      criteria: [
        'Routine: no review needed',
        'Low: review when convenient',
        'High: review before release',
        'Critical: hold the cargo and review now',
      ],
    },
  },
};
