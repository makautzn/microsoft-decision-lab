import type { LlmRequest } from '@shared/index';
import type { ScreeningReading } from './chain';

/**
 * The request for the optional investigator summary: a chat model writes a short case summary for an order that
 * reached the investigator queue. Pure: no React, no DOM, nothing from `web/`.
 */

export const SUMMARY_MAX_OUTPUT_TOKENS = 400;

// The request schema allows 200,000 characters per message; a booking text is a few hundred.
const MAX_BOOKING_CHARACTERS = 20_000;

export const SUMMARY_SYSTEM_PROMPT = [
  'You write a short case summary for a freight fraud investigator. Work from the booking text only.',
  '',
  '- Add no facts that are not in the booking text.',
  '- Do not say whether the order is fraud.',
  '- List what looks unusual in at most five short bullets.',
  '- Then say what the investigator could check first.',
  '- If the booking text is too thin to say anything useful, say so and stop.',
  '',
  'The readings from the screening steps are context from an automated check. They are not facts about the booking.',
].join('\n');

/** The booking text an order's state holds: the text itself, or the state as JSON when it is not text. */
export function bookingTextOf(state: unknown): string {
  if (typeof state === 'string') return state;
  try {
    return JSON.stringify(state, null, 2) ?? '';
  } catch {
    return '';
  }
}

export interface SummaryInput {
  bookingText: string;
  /** The readings of the screening steps, in the order the stages ran. */
  readings: readonly ScreeningReading[];
  orderId?: string;
}

export function buildSummaryRequest(input: SummaryInput): LlmRequest {
  const text = input.bookingText.trim();
  const booking =
    text.length > MAX_BOOKING_CHARACTERS
      ? `${text.slice(0, MAX_BOOKING_CHARACTERS)} [cut here]`
      : text;
  const readings =
    input.readings.length > 0
      ? [
          'Readings from the screening steps:',
          ...input.readings.map((reading) => `- ${reading.name}: ${reading.value}`),
        ]
      : ['Readings from the screening steps: none.'];
  return {
    messages: [
      { role: 'system', content: SUMMARY_SYSTEM_PROMPT },
      {
        role: 'user',
        content: ['Booking text:', booking === '' ? '(empty)' : booking, '', ...readings].join(
          '\n',
        ),
      },
    ],
    maxOutputTokens: SUMMARY_MAX_OUTPUT_TOKENS,
    meta: {
      label: input.orderId ? `Investigator summary for ${input.orderId}` : 'Investigator summary',
    },
  };
}
