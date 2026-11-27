import { bytesToBase64, toWireBody, type DecisionRequest, type ImageAsset } from '@shared/index';
import type { QuestionKey } from '../../server/config';
import { drawTestPattern } from '../../web/src/images/pattern';
import { encodePng } from '../../web/src/images/png';

export type QuestionType = 'noul' | 'choice' | 'score';

/** An order with several warning signs, for the checks that need an answer that is not obvious. */
export const SUSPICIOUS_ORDER = {
  order_id: 'SMOKE-0001',
  service: 'Express parcel',
  route: 'Rotterdam NL to Lagos NG',
  declared_value_eur: 18450,
  goods: 'Used smartphones, 200 units, no invoice attached',
  account: 'Created 2 days ago, prepaid card, billing country differs from the shipping country',
  notes: 'Customer asks to change the delivery address after pickup and to skip the ID check.',
};

/** A plainly ordinary order, for the checks that put two opposite questions to the same record. */
export const ROUTINE_ORDER = {
  order_id: 'SMOKE-0002',
  service: 'Pallet freight, 30-day invoice terms',
  route: 'Hamburg DE to Lyon FR, weekly',
  declared_value_eur: 2150,
  goods: 'Packaging materials, 4 pallets, invoice attached and matching',
  account: 'Customer since 2016, the same sender and receiver warehouses on every booking',
  notes: 'Standard booking through the account manager. No changes requested.',
};

export const FRAUD_QUESTION = 'Does this order show signs of fraud?';
export const LEGIT_QUESTION = 'Is this order an ordinary, legitimate delivery?';

export const otherKey = (key: QuestionKey): QuestionKey =>
  key === 'instructions' ? 'question' : 'instructions';

/** A question as the service reads it. Built by hand so a check can leave out what the lab always sends. */
export function questionBody(
  type: QuestionType,
  key: QuestionKey,
  text: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return { type, [key]: text, ...extra };
}

export function bodyOf(
  deployment: string,
  state: unknown,
  questions: Record<string, unknown>,
  assets?: Record<string, ImageAsset>,
): Record<string, unknown> {
  return { model: deployment, state, questions, ...(assets ? { assets } : {}) };
}

/** One yes/no question about a record, the smallest useful request. */
export function noulBody(
  deployment: string,
  key: QuestionKey,
  state: unknown,
  text: string,
  assets?: Record<string, ImageAsset>,
): Record<string, unknown> {
  return bodyOf(deployment, state, { q: questionBody('noul', key, text) }, assets);
}

/** One question of each type, in the shape the lab itself sends. */
export function allTypesRequest(): DecisionRequest {
  return {
    state: SUSPICIOUS_ORDER,
    questions: {
      fraud: { type: 'noul', instructions: FRAUD_QUESTION },
      route: {
        type: 'choice',
        instructions: 'What should happen to this order?',
        criteria: {
          approve: 'Release the order as booked',
          step_up_verify: 'Ask the customer to verify their identity first',
          manual_review: 'Send the order to an investigator before release',
          hold: 'Hold the order and do not ship it',
        },
      },
      priority: {
        type: 'score',
        instructions: 'How urgent is an investigation of this order?',
        criteria: ['Routine', 'Soon', 'High', 'Urgent'],
      },
    },
  };
}

/** A request as the lab sends it: the body the service reads. */
export function wireBody(
  request: DecisionRequest,
  deployment: string,
  key: QuestionKey,
): Record<string, unknown> {
  return toWireBody(request, deployment, {
    questionKey: key,
    pruneUnusedAssets: true,
  }) as unknown as Record<string, unknown>;
}

/** The request above on the wire, optionally with only some of its questions, to find out which one is refused. */
export function allTypesBody(
  deployment: string,
  key: QuestionKey,
  only?: readonly string[],
): Record<string, unknown> {
  const full = allTypesRequest();
  const request: DecisionRequest = only
    ? {
        ...full,
        questions: Object.fromEntries(
          Object.entries(full.questions).filter(([name]) => only.includes(name)),
        ),
      }
    : full;
  return wireBody(request, deployment, key);
}

/** A labelled test pattern as a PNG asset. The size is not checked, so a check can send one the service must refuse. */
export function testImage(width: number, height: number, label: string): ImageAsset {
  const bytes = encodePng(drawTestPattern(width, height, label));
  return { type: 'image', format: 'png', data_base64: bytesToBase64(bytes) };
}
