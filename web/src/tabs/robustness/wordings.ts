/**
 * Rewordings of a scenario's main question, written by hand as a starting point for the wording test.
 *
 * Each one asks the same question about the same criteria. None adds a fact, and none reads the policy more
 * softly or more strictly than the original. They are offered, not endorsed: the person running the test is
 * expected to read them, and to edit any that they would not stand behind.
 */

interface WordingPreset {
  scenarioId: string;
  question: string;
  variants: readonly string[];
}

const PRESETS: readonly WordingPreset[] = [
  {
    scenarioId: 'f1-order-risk-at-booking',
    question: 'fraud_risk',
    variants: [
      'Was this booking made to obtain goods, money or a claim payout that the shipper has no right to?',
      'Does this booking exist to get the shipper goods, money or a claim payout that they are not entitled to?',
    ],
  },
  {
    scenarioId: 'f2-typology-triage',
    question: 'fraud_type',
    variants: [
      'What kind of fraud, if any, is this booking most likely to be?',
      'Which type of fraud, if there is any, does this booking most likely represent?',
    ],
  },
  {
    scenarioId: 'f3-address-change-guard',
    question: 'diversion_risk',
    variants: [
      'Is this request trying to send the shipment to a place or person that the real shipper or consignee does not control?',
      'Does this request aim to move the shipment to a place or person outside the control of the real shipper or consignee?',
    ],
  },
  {
    scenarioId: 'f10-gate-then-llm-summary',
    question: 'needs_investigator',
    variants: [
      'Is this order probably fraud, so that an investigator should read the case before it is released?',
      'Should an investigator read this case before the order is released, because the order is likely fraud?',
    ],
  },
];

/** The hand-written rewordings for one question of one scenario. Empty when the lab has written none. */
export function presetWordings(scenarioId: string, question: string): string[] {
  const preset = PRESETS.find(
    (candidate) => candidate.scenarioId === scenarioId && candidate.question === question,
  );
  return preset ? [...preset.variants] : [];
}

/** The scenarios that have hand-written rewordings, with the question each one is for. */
export function scenariosWithWordings(): { scenarioId: string; question: string }[] {
  return PRESETS.map(({ scenarioId, question }) => ({ scenarioId, question }));
}
