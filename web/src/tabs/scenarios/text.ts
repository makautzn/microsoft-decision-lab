import type { DecisionRequest, QuestionType } from '@shared/index';
import { TRACK_LABELS } from '@shared/scenario';
import type { Scenario, ScenarioTrack } from '@shared/scenario';
import { plural } from '../../format';
import { QUESTION_TYPE_LABELS } from '../../questions/labels';
import type { DatasetBriefs } from './datasetBriefs';
import { inTrack } from './selection';

/** Paragraphs from text where a blank line separates them and a single line break is only wrapping. */
export function splitParagraphs(text: string | null | undefined): string[] {
  if (!text) return [];
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n/)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, ' ').trim())
    .filter((paragraph) => paragraph.length > 0);
}

export function descriptionParagraphs(
  scenario: Pick<Scenario, 'description' | 'summary'>,
): string[] {
  const paragraphs = splitParagraphs(scenario.description);
  return paragraphs.length > 0 ? paragraphs : splitParagraphs(scenario.summary);
}

export interface QuestionSummary {
  name: string;
  type: QuestionType;
  /** The type in plain words: Yes/no, Choice or Score. */
  typeLabel: string;
  instruction: string | null;
  /** Option names of a choice question. */
  options: string[];
  /** Number of levels of a score question. */
  levels: number;
}

export function summariseQuestions(request: Pick<DecisionRequest, 'questions'>): QuestionSummary[] {
  return Object.entries(request.questions).map(([name, question]) => ({
    name,
    type: question.type,
    typeLabel: QUESTION_TYPE_LABELS[question.type],
    instruction: question.instructions?.trim() || null,
    options: question.type === 'choice' ? Object.keys(question.criteria) : [],
    levels: question.type === 'score' ? question.criteria.length : 0,
  }));
}

/** "Yes/no", "Choice, 9 options" or "Score, 4 levels, lowest first". */
export function questionKind(
  question: Pick<QuestionSummary, 'type' | 'typeLabel' | 'options' | 'levels'>,
): string {
  switch (question.type) {
    case 'choice':
      return `${question.typeLabel}, ${plural(question.options.length, 'option')}`;
    case 'score':
      return `${question.typeLabel}, ${plural(question.levels, 'level')}, lowest first`;
    case 'noul':
      return question.typeLabel;
  }
}

export interface EvaluationTarget {
  datasetId: string;
  /** The dataset title once the lab has listed its datasets, otherwise the id. */
  title: string;
  recordCount: number | null;
  /** False when the lab listed its datasets and this one is not among them; null while that is not known. */
  available: boolean | null;
}

export function evaluationTarget(
  scenario: Pick<Scenario, 'evaluation'>,
  briefs: DatasetBriefs | null,
): EvaluationTarget | null {
  if (!scenario.evaluation) return null;
  const datasetId = scenario.evaluation.datasetId;
  if (!briefs) return { datasetId, title: datasetId, recordCount: null, available: null };
  const brief = briefs.get(datasetId);
  if (!brief) return { datasetId, title: datasetId, recordCount: null, available: false };
  return { datasetId, title: brief.title, recordCount: brief.recordCount, available: true };
}

/** The line under the dataset title: its id (when the title is not already the id) and its size. */
export function datasetMeta(target: EvaluationTarget): string | null {
  const parts: string[] = [];
  if (target.title !== target.datasetId) parts.push(target.datasetId);
  if (target.recordCount !== null) parts.push(plural(target.recordCount, 'record'));
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** Says that sample images are generated, so nobody takes them for photographs of real parcels. */
export function fixtureNote(count: number): string | null {
  if (count <= 0) return null;
  return count === 1
    ? 'The sample image in this scenario is generated in your browser. It is a synthetic illustration, not a photograph of a real parcel.'
    : `The ${count} sample images in this scenario are generated in your browser. They are synthetic illustrations, not photographs of real parcels.`;
}

export interface TrackIntro {
  heading: string;
  paragraphs: string[];
  /** The first scenario of the track in id order, or null when the track has none. */
  start: Scenario | null;
}

const TRACK_PARAGRAPHS: Record<ScenarioTrack, string[]> = {
  fraud: [
    'These scenarios are modelled on a logistics company that trialled Decision for fraud detection on its orders. They cover the booking decision, address changes, damage claims, proof of delivery, invoices, notes that try to steer the answer, and how scarce investigator time is spent.',
    "Decision gives a calibrated second opinion as probabilities, next to the company's own rules and fraud model. It does not explain itself and it does not decide. Where a scenario implies an action such as hold or review, a person decides, and nothing is rejected automatically.",
  ],
  warmup: [
    'Four short scenarios teach the mechanics before the fraud work: route a support ticket, rate an incident, check what an agent promised and pick a tool.',
    'Between them they use all three question types, so they are a quick way to see what yes/no, choice and score questions each return.',
  ],
};

export function trackIntro(track: ScenarioTrack, scenarios: readonly Scenario[]): TrackIntro {
  return {
    heading: `${TRACK_LABELS[track]} scenarios`,
    paragraphs: TRACK_PARAGRAPHS[track],
    start: inTrack(scenarios, track)[0] ?? null,
  };
}
