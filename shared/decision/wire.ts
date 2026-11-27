import { pruneUnreferencedAssets } from './assets';
import type { DecisionRequest, Question } from './schema';

export interface WireOptions {
  /** Key carrying a question's natural-language definition. The Learn article documents `instructions`. */
  questionKey: 'instructions' | 'question';
  /** Drop attached images that no `image:<name>` reference points to. */
  pruneUnusedAssets: boolean;
}

export const DEFAULT_WIRE_OPTIONS: WireOptions = {
  questionKey: 'instructions',
  pruneUnusedAssets: true,
};

export interface WireContent {
  state: DecisionRequest['state'];
  questions: Record<string, Record<string, unknown>>;
  assets?: NonNullable<DecisionRequest['assets']>;
}

const text = (value: string | undefined): string | undefined =>
  value !== undefined && value.trim().length > 0 ? value : undefined;

function toWireQuestion(question: Question, options: WireOptions): Record<string, unknown> {
  const instructions = text(question.instructions);
  const wire: Record<string, unknown> = { type: question.type };
  if (instructions !== undefined) wire[options.questionKey] = instructions;

  switch (question.type) {
    case 'noul': {
      const criteria: Record<string, string> = {};
      const whenTrue = text(question.criteria?.true);
      const whenFalse = text(question.criteria?.false);
      if (whenTrue !== undefined) criteria.true = whenTrue;
      if (whenFalse !== undefined) criteria.false = whenFalse;
      if (Object.keys(criteria).length > 0) wire.criteria = criteria;
      break;
    }
    case 'choice':
    case 'score':
      wire.criteria = question.criteria;
      break;
  }
  return wire;
}

export function toWireContent(
  request: DecisionRequest,
  options: WireOptions = DEFAULT_WIRE_OPTIONS,
): WireContent {
  const effective = options.pruneUnusedAssets ? pruneUnreferencedAssets(request) : request;
  const questions = Object.fromEntries(
    Object.entries(effective.questions).map(([name, question]) => [
      name,
      toWireQuestion(question, options),
    ]),
  );
  return {
    state: effective.state,
    questions,
    ...(effective.assets ? { assets: effective.assets } : {}),
  };
}

/** The exact JSON body sent to the service. */
export function toWireBody(
  request: DecisionRequest,
  deployment: string,
  options: Partial<WireOptions> = {},
): { model: string } & WireContent {
  return { model: deployment, ...toWireContent(request, { ...DEFAULT_WIRE_OPTIONS, ...options }) };
}

/**
 * Stable JSON used to match a request with a recording. Only the order of question names and asset names is
 * normalised: option order, level order and state order change what the model sees, so they stay as written.
 */
export function canonicalRequestJson(request: DecisionRequest): string {
  const content = toWireContent(request, DEFAULT_WIRE_OPTIONS);
  const sorted = <T>(record: Record<string, T>): Record<string, T> =>
    Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, record[key] as T]),
    );
  return JSON.stringify({
    state: content.state,
    questions: sorted(content.questions),
    ...(content.assets ? { assets: sorted(content.assets) } : {}),
  });
}
