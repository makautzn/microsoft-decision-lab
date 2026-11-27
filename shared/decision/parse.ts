import type { DecisionRequest } from './schema';

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface NoulAnswer {
  type: 'noul';
  /** P(true), 0 to 1. */
  probability: number;
}

export interface ChoiceAnswer {
  type: 'choice';
  choice: string;
  confidence: number | null;
  probabilities: Record<string, number>;
}

export interface ScoreLevel {
  index: number;
  label: string | null;
  probability: number | null;
}

export interface ScoreAnswer {
  type: 'score';
  /** Probability-weighted level index; can fall between levels. */
  score: number;
  confidence: number | null;
  levels: ScoreLevel[];
}

export type Answer = NoulAnswer | ChoiceAnswer | ScoreAnswer;

export interface DecisionResult {
  /** Underlying model reported by the service (the request's `model` is the deployment name). */
  model: string | null;
  answers: Record<string, Answer>;
  usage: Usage | null;
}

export type ParseOutcome =
  | { ok: true; result: DecisionResult; warnings: string[] }
  | { ok: false; reason: string; warnings: string[] };

type Json = Record<string, unknown>;

const EPSILON = 1e-6;

const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function pickNumber(source: Json, keys: readonly string[]): number | undefined {
  for (const key of keys) {
    const value = source[key];
    if (isNumber(value)) return value;
  }
  return undefined;
}

function inferType(answer: Json): string | undefined {
  if ('choice' in answer) return 'choice';
  if ('score' in answer) return 'score';
  if ('noul' in answer || 'probability' in answer) return 'noul';
  return undefined;
}

function parseNoul(name: string, answer: Json): NoulAnswer | string {
  const probability = pickNumber(answer, ['noul', 'probability']);
  if (probability === undefined) {
    return `Answer "${name}" (noul) has no numeric "noul" or "probability" field.`;
  }
  if (probability < -EPSILON || probability > 1 + EPSILON) {
    return `Answer "${name}" (noul) reports ${probability}, which is outside 0 to 1. Is the service returning percentages?`;
  }
  return { type: 'noul', probability: Math.min(1, Math.max(0, probability)) };
}

function readProbabilityMap(
  name: string,
  value: unknown,
  warnings: string[],
): Record<string, number> {
  const map: Record<string, number> = {};
  if (value === undefined || value === null) return map;
  const entries: [string, unknown][] = Array.isArray(value)
    ? value.map((item, index) => [String(index), item])
    : isRecord(value)
      ? Object.entries(value)
      : [];
  for (const [key, probability] of entries) {
    if (isNumber(probability)) map[key] = probability;
    else
      warnings.push(`Answer "${name}": probability for "${key}" is not a number and was ignored.`);
  }
  return map;
}

function parseChoice(name: string, answer: Json, warnings: string[]): ChoiceAnswer | string {
  const choice = answer.choice;
  if (typeof choice !== 'string') return `Answer "${name}" (choice) has no string "choice" field.`;

  const probabilities = readProbabilityMap(name, answer.probabilities, warnings);
  const known = Object.keys(probabilities).length > 0;
  if (!known) warnings.push(`Answer "${name}" (choice) has no per-option probabilities.`);
  else {
    if (!(choice in probabilities)) {
      warnings.push(`Answer "${name}": selected option "${choice}" has no probability entry.`);
    }
    const sum = Object.values(probabilities).reduce((total, p) => total + p, 0);
    if (Math.abs(sum - 1) > 0.02) {
      warnings.push(`Answer "${name}": option probabilities sum to ${sum.toFixed(3)}, not 1.`);
    }
  }
  const confidence = pickNumber(answer, ['confidence']) ?? probabilities[choice] ?? null;
  return { type: 'choice', choice, confidence, probabilities };
}

function readLegend(value: unknown): Map<number, string> {
  const legend = new Map<number, string>();
  const entries: [string, unknown][] = Array.isArray(value)
    ? value.map((item, index) => [String(index), item])
    : isRecord(value)
      ? Object.entries(value)
      : [];
  for (const [key, label] of entries) {
    const index = Number(key);
    if (Number.isInteger(index) && typeof label === 'string') legend.set(index, label);
  }
  return legend;
}

function parseScore(name: string, answer: Json, warnings: string[]): ScoreAnswer | string {
  const score = pickNumber(answer, ['score']);
  if (score === undefined) return `Answer "${name}" (score) has no numeric "score" field.`;

  const legend = readLegend(answer.legend);
  const probabilities = readProbabilityMap(name, answer.probabilities, warnings);
  const indexes = new Set<number>(legend.keys());
  for (const key of Object.keys(probabilities)) {
    const index = Number(key);
    if (Number.isInteger(index)) indexes.add(index);
    else
      warnings.push(
        `Answer "${name}": probability key "${key}" is not a level index and was ignored.`,
      );
  }
  const levels: ScoreLevel[] = [...indexes]
    .sort((a, b) => a - b)
    .map((index) => ({
      index,
      label: legend.get(index) ?? null,
      probability: probabilities[String(index)] ?? null,
    }));

  if (levels.length > 0) {
    const maxIndex = levels[levels.length - 1]!.index;
    if (score < -EPSILON || score > maxIndex + EPSILON) {
      warnings.push(
        `Answer "${name}": score ${score} is outside the level range 0 to ${maxIndex}.`,
      );
    }
  }
  return { type: 'score', score, confidence: pickNumber(answer, ['confidence']) ?? null, levels };
}

function parseAnswer(name: string, value: unknown, warnings: string[]): Answer | string {
  if (!isRecord(value)) return `Answer "${name}" is not an object.`;
  const declared = typeof value.type === 'string' ? value.type : undefined;
  const type = declared ?? inferType(value);
  switch (type) {
    case 'noul':
      return parseNoul(name, value);
    case 'choice':
      return parseChoice(name, value, warnings);
    case 'score':
      return parseScore(name, value, warnings);
    default:
      return `Answer "${name}" has an unknown or missing type (${JSON.stringify(declared ?? null)}).`;
  }
}

function parseUsage(raw: unknown, warnings: string[]): Usage | null {
  if (!isRecord(raw)) {
    warnings.push('The response reports no token usage.');
    return null;
  }
  const inputTokens = pickNumber(raw, ['input_tokens', 'prompt_tokens', 'inputTokens']);
  if (inputTokens === undefined) {
    warnings.push('The response usage has no input token count.');
    return null;
  }
  const outputTokens = pickNumber(raw, ['output_tokens', 'completion_tokens', 'outputTokens']) ?? 0;
  const totalTokens =
    pickNumber(raw, ['total_tokens', 'totalTokens']) ?? inputTokens + outputTokens;
  return { inputTokens, outputTokens, totalTokens };
}

/** Parses a Decision response body into a normalised result without assuming optional fields exist. */
export function parseDecisionResponse(raw: unknown): ParseOutcome {
  const warnings: string[] = [];
  const fail = (reason: string): ParseOutcome => ({ ok: false, reason, warnings });

  if (!isRecord(raw)) return fail('The response is not a JSON object.');
  if (!isRecord(raw.answers)) return fail('The response has no "answers" object.');

  const answers: Record<string, Answer> = {};
  for (const [name, value] of Object.entries(raw.answers)) {
    const parsed = parseAnswer(name, value, warnings);
    if (typeof parsed === 'string') return fail(parsed);
    answers[name] = parsed;
  }
  if (Object.keys(answers).length === 0) return fail('The "answers" object is empty.');

  return {
    ok: true,
    warnings,
    result: {
      model: typeof raw.model === 'string' ? raw.model : null,
      answers,
      usage: parseUsage(raw.usage, warnings),
    },
  };
}

/** Compares answers with the questions that were sent (missing, extra, wrong type, unknown option). */
export function checkAnswersAgainstRequest(
  request: Pick<DecisionRequest, 'questions'>,
  result: Pick<DecisionResult, 'answers'>,
): string[] {
  const warnings: string[] = [];
  for (const [name, question] of Object.entries(request.questions)) {
    const answer = result.answers[name];
    if (!answer) {
      warnings.push(`No answer was returned for question "${name}".`);
      continue;
    }
    if (answer.type !== question.type) {
      warnings.push(
        `Question "${name}" is a ${question.type} question but the answer is ${answer.type}.`,
      );
      continue;
    }
    if (question.type === 'choice' && answer.type === 'choice') {
      const options = Object.keys(question.criteria);
      if (!options.includes(answer.choice)) {
        warnings.push(
          `Question "${name}": the selected option "${answer.choice}" was not one of the options sent.`,
        );
      }
      const unknown = Object.keys(answer.probabilities).filter(
        (option) => !options.includes(option),
      );
      if (unknown.length > 0) {
        warnings.push(
          `Question "${name}": probabilities include options that were not sent: ${unknown.join(', ')}.`,
        );
      }
    }
    if (question.type === 'score' && answer.type === 'score') {
      const max = question.criteria.length - 1;
      if (answer.score < -EPSILON || answer.score > max + EPSILON) {
        warnings.push(
          `Question "${name}": score ${answer.score} is outside 0 to ${max} for ${question.criteria.length} levels.`,
        );
      }
    }
  }
  for (const name of Object.keys(result.answers)) {
    if (!(name in request.questions))
      warnings.push(`The response contains an answer for unknown question "${name}".`);
  }
  return warnings;
}

export function rankedOptions(answer: ChoiceAnswer): { option: string; probability: number }[] {
  return Object.entries(answer.probabilities)
    .map(([option, probability]) => ({ option, probability }))
    .sort((a, b) => b.probability - a.probability);
}

/** Probability of the selected option (falls back to the reported confidence). */
export function topProbability(answer: ChoiceAnswer): number | null {
  return answer.probabilities[answer.choice] ?? answer.confidence;
}

/** Gap between the best and the second-best option; null if fewer than two probabilities. */
export function choiceMargin(answer: ChoiceAnswer): number | null {
  const ranked = rankedOptions(answer);
  const first = ranked[0];
  const second = ranked[1];
  return first && second ? first.probability - second.probability : null;
}

/** Score rescaled to 0..1 so it can be thresholded like a probability. */
export function normalizedScore(answer: ScoreAnswer, levelCount?: number): number | null {
  const top =
    levelCount !== undefined ? levelCount - 1 : answer.levels[answer.levels.length - 1]?.index;
  if (top === undefined || top <= 0) return null;
  return Math.min(1, Math.max(0, answer.score / top));
}

export function answerHeadline(answer: Answer): string {
  switch (answer.type) {
    case 'noul':
      return `${(answer.probability * 100).toFixed(1)}% true`;
    case 'choice': {
      const p = topProbability(answer);
      return p === null ? answer.choice : `${answer.choice} (${(p * 100).toFixed(1)}%)`;
    }
    case 'score':
      return `score ${answer.score.toFixed(2)}`;
  }
}
