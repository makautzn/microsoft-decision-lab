import type { ImageAsset } from '@shared/index';
import type { QuestionKey } from '../../server/config';
import type { BaselineReport } from './baseline';
import { FRAUD_QUESTION, SUSPICIOUS_ORDER, bodyOf, questionBody, testImage } from './bodies';
import {
  inputTokensOf,
  judgedLine,
  makeResult,
  plural,
  stopped,
  verdictOf,
  type Expectation,
  type Verdict,
} from './helpers';
import type { Outcome, ProbeContext, ProbeResult } from './types';

export const IMAGES_ID = 'images';
export const IMAGES_TITLE = 'Images';

const NAME = 'photo';
const REF = `image:${NAME}`;
const BASE_SIDE = 320;

interface Step {
  id: string;
  label: string;
  expect: Expectation;
  outcome: Outcome;
  verdict: Verdict;
  tokens: number | null;
}

type BracketReading = 'recognised' | 'not recognised' | 'cannot tell' | 'refused' | 'unknown';

/**
 * Whether the service treats [name] as a reference to an attached image. A refusal of an unreferenced asset
 * settles it; otherwise the extra input tokens do: a recognised image adds many, an ignored one adds none.
 */
function bracketReading(
  bracket: Step | undefined,
  unreferenced: Step | undefined,
  dRef: number | null,
  dUnref: number | null,
  dBracket: number | null,
): BracketReading {
  if (!bracket) return 'unknown';
  if (bracket.verdict === 'unavailable') return 'unknown';
  if (bracket.verdict === 'rejected')
    return unreferenced?.verdict === 'accepted' ? 'refused' : 'not recognised';
  if (unreferenced?.verdict === 'rejected') return 'recognised';
  if (dRef === null || dBracket === null || dRef < 20) return 'unknown';
  if (dBracket < 0.5 * dRef) return 'not recognised';
  return dUnref !== null && dUnref < 0.5 * dRef ? 'recognised' : 'cannot tell';
}

const BRACKET_TEXT: Record<BracketReading, string> = {
  recognised: 'The service reads [name] as a reference to an attached image.',
  'not recognised':
    'The service does not read [name] as a reference; image:name is the form to use.',
  'cannot tell': 'The results do not show whether [name] is read as a reference.',
  refused: 'The service refused a request that wrote the reference as [name].',
  unknown: 'Whether [name] is read as a reference could not be told.',
};

const IMAGE_BUDGET_ADVICE =
  'Update imageBudget in shared/decision/assets.ts (and LIMITS.imageOccurrencesPerQuestion in shared/decision/limits.ts) to match the counting above, then run this check again.';

/**
 * Sends test images at the edges of the range in Microsoft's launch blog and counts references the way the lab
 * does, to see whether the lab's checks in the Images editor match the service.
 */
export async function runImages(
  ctx: ProbeContext,
  key: QuestionKey,
  baseline: Pick<BaselineReport, 'inputTokens'>,
): Promise<ProbeResult> {
  const steps: Step[] = [];
  const cache = new Map<number, ImageAsset>();
  const image = (side: number): ImageAsset => {
    let asset = cache.get(side);
    if (!asset) {
      asset = testImage(side, side, 'SMOKE');
      cache.set(side, asset);
    }
    return asset;
  };
  const questions = (text: string): Record<string, unknown> => ({
    q: questionBody('noul', key, text),
  });
  const refs = (count: number): string => Array.from({ length: count }, () => REF).join(' ');
  const inQuestion = (count: number): string => `${FRAUD_QUESTION} Evidence: ${refs(count)}`;
  const inState = (count: number): Record<string, unknown> => ({
    ...SUSPICIOUS_ORDER,
    evidence: Array.from({ length: count }, () => REF),
  });
  const request = (
    state: unknown,
    text: string,
    assets?: Record<string, ImageAsset>,
  ): Record<string, unknown> => bodyOf(ctx.deployment, state, questions(text), assets);

  const run = async (
    id: string,
    label: string,
    expect: Expectation,
    body: Record<string, unknown>,
  ): Promise<Step> => {
    const outcome = await ctx.send(body);
    const step: Step = {
      id,
      label,
      expect,
      outcome,
      verdict: verdictOf(outcome),
      tokens: inputTokensOf(outcome),
    };
    steps.push(step);
    return step;
  };
  const stepOf = (id: string): Step | undefined => steps.find((step) => step.id === id);

  const first = await run(
    'ref-in-question',
    'One image, referenced as image:name in the question',
    'accepted',
    request(SUSPICIOUS_ORDER, inQuestion(1), { [NAME]: image(BASE_SIDE) }),
  );

  let skippedRest = false;
  if (first.verdict !== 'accepted') {
    skippedRest = true;
    if (first.verdict === 'rejected' && !stopped(ctx)) {
      // If the service wants another way to reference an image, this shows it.
      await run(
        'ref-bracket',
        'The same image, referenced as [name]',
        null,
        request(SUSPICIOUS_ORDER, `${FRAUD_QUESTION} Evidence: [${NAME}]`, {
          [NAME]: image(BASE_SIDE),
        }),
      );
    }
  } else {
    const plan: {
      id: string;
      label: string;
      expect: Expectation;
      body: () => Record<string, unknown>;
    }[] = [
      {
        id: 'ref-in-state',
        label: 'One image, referenced in a value of the state',
        expect: 'accepted',
        body: () =>
          request({ ...SUSPICIOUS_ORDER, evidence: REF }, FRAUD_QUESTION, {
            [NAME]: image(BASE_SIDE),
          }),
      },
      {
        id: 'ref-bracket',
        label: 'The same image, referenced as [name]',
        expect: null,
        body: () =>
          request(SUSPICIOUS_ORDER, `${FRAUD_QUESTION} Evidence: [${NAME}]`, {
            [NAME]: image(BASE_SIDE),
          }),
      },
      {
        id: 'unreferenced',
        label: 'An image that is attached but not referenced',
        expect: null,
        body: () => request(SUSPICIOUS_ORDER, FRAUD_QUESTION, { [NAME]: image(BASE_SIDE) }),
      },
      {
        // The lab stops this request before sending whatever the service does, so it is not a rule to compare.
        id: 'missing-asset',
        label: 'A reference to an image that is not attached',
        expect: null,
        body: () => request(SUSPICIOUS_ORDER, inQuestion(1)),
      },
      {
        id: 'side-200',
        label: 'An image of 200 x 200 px',
        expect: 'rejected',
        body: () => request(SUSPICIOUS_ORDER, inQuestion(1), { [NAME]: image(200) }),
      },
      {
        id: 'side-280',
        label: 'An image of 280 x 280 px, the smallest the launch blog allows',
        expect: 'accepted',
        body: () => request(SUSPICIOUS_ORDER, inQuestion(1), { [NAME]: image(280) }),
      },
      {
        id: 'side-1568',
        label: 'An image of 1568 x 1568 px, the largest the launch blog allows',
        expect: 'accepted',
        body: () => request(SUSPICIOUS_ORDER, inQuestion(1), { [NAME]: image(1568) }),
      },
      {
        id: 'side-1600',
        label: 'An image of 1600 x 1600 px',
        expect: 'rejected',
        body: () => request(SUSPICIOUS_ORDER, inQuestion(1), { [NAME]: image(1600) }),
      },
      {
        id: 'state-8',
        label: 'The image referenced 8 times in the state',
        expect: 'accepted',
        body: () => request(inState(8), FRAUD_QUESTION, { [NAME]: image(BASE_SIDE) }),
      },
      {
        id: 'state-9',
        label: 'The image referenced 9 times in the state',
        expect: 'rejected',
        body: () => request(inState(9), FRAUD_QUESTION, { [NAME]: image(BASE_SIDE) }),
      },
      {
        id: 'question-5',
        label: 'The image referenced 5 times in the question text (counted twice each by the lab)',
        expect: 'rejected',
        body: () => request(SUSPICIOUS_ORDER, inQuestion(5), { [NAME]: image(BASE_SIDE) }),
      },
    ];
    for (const entry of plan) {
      if (stopped(ctx)) break;
      await run(entry.id, entry.label, entry.expect, entry.body());
    }

    const five = stepOf('question-5');
    if (five && !stopped(ctx)) {
      const withAsset = { [NAME]: image(BASE_SIDE) };
      if (five.verdict === 'rejected') {
        await run(
          'question-4',
          'The image referenced 4 times in the question text',
          'accepted',
          request(SUSPICIOUS_ORDER, inQuestion(4), withAsset),
        );
      } else if (five.verdict === 'accepted') {
        // Not doubled after all: find where the limit really is.
        await run(
          'question-8',
          'The image referenced 8 times in the question text',
          null,
          request(SUSPICIOUS_ORDER, inQuestion(8), withAsset),
        );
        if (!stopped(ctx)) {
          await run(
            'question-9',
            'The image referenced 9 times in the question text',
            null,
            request(SUSPICIOUS_ORDER, inQuestion(9), withAsset),
          );
        }
      }
    }
  }

  const base = baseline.inputTokens;
  const delta = (id: string): number | null => {
    const tokens = stepOf(id)?.tokens ?? null;
    return base !== null && tokens !== null ? tokens - base : null;
  };
  const dRef = delta('ref-in-question');
  const dLarge = delta('side-1568');
  const reading = bracketReading(
    stepOf('ref-bracket'),
    stepOf('unreferenced'),
    dRef,
    delta('unreferenced'),
    delta('ref-bracket'),
  );

  const details: string[] = steps.map((step) =>
    judgedLine(step.label, step.outcome, step.expect, ctx.scrub),
  );
  if (skippedRest)
    details.push('The other image checks were not run, because the first one did not work.');
  if (dRef !== null && dRef >= 20) {
    details.push(
      `An image of ${BASE_SIDE} px adds about ${dRef} input tokens${dLarge !== null && dLarge >= 20 ? `; one of 1568 px adds about ${dLarge}` : ''}. The lab's cost estimate does not count image tokens.`,
    );
  }
  if (stepOf('ref-bracket')) details.push(BRACKET_TEXT[reading]);
  const missing = stepOf('missing-asset');
  if (missing?.verdict === 'accepted') {
    const dMissing = delta('missing-asset');
    const asText = dRef !== null && dRef >= 20 && dMissing !== null && dMissing < 0.5 * dRef;
    details.push(
      `The service takes a reference to an image that is not attached${asText ? ' and reads it as plain text: it adds no image tokens' : ''}. The lab stops such a request before sending, as its own guard rail, because the answer would be made without the picture.`,
    );
  } else if (missing?.verdict === 'rejected') {
    details.push(
      'The service refuses a reference to an image that is not attached, and the lab stops such a request before sending.',
    );
  }

  const core = steps.filter((step) => step.expect !== null);
  const unexpected = core.filter(
    (step) => step.verdict !== 'unavailable' && step.verdict !== step.expect,
  );
  const unavailable = core.filter((step) => step.verdict === 'unavailable');
  const countingWrong = unexpected.some((step) => /^(state|question)-/.test(step.id));

  const data: Record<string, unknown> = {
    steps: Object.fromEntries(
      steps.map(
        (step) =>
          [
            step.id,
            {
              expected: step.expect,
              got: step.verdict,
              httpStatus: step.outcome.status,
              inputTokens: step.tokens,
            },
          ] as const,
      ),
    ),
    tokensAdded: { px320: dRef, px1568: dLarge },
    bracketForm: reading,
  };

  if (unexpected.length > 0) {
    return makeResult(
      IMAGES_ID,
      IMAGES_TITLE,
      'differs',
      `${plural(unexpected.length, 'image rule')} of the lab differ from the service.`,
      { details, advice: countingWrong ? [IMAGE_BUDGET_ADVICE] : [], data },
    );
  }
  if (unavailable.length > 0) {
    return makeResult(
      IMAGES_ID,
      IMAGES_TITLE,
      'failed',
      'The check could not finish: a request got no usable answer.',
      {
        details,
        data,
      },
    );
  }
  return makeResult(
    IMAGES_ID,
    IMAGES_TITLE,
    'ok',
    "Images work as the lab expects: image:name references, 280 to 1568 px per side, and the lab's way of counting references.",
    { details, data },
  );
}
