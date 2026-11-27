import {
  PATTERN_BLURBS,
  PATTERN_LABELS,
  SCENARIO_TRACKS,
  TRACK_LABELS,
  groupByPattern,
  type Question,
  type Scenario,
  type ScenarioTrack,
} from '@shared/index';
import { QUESTION_TYPE_LABELS } from '../../../web/src/questions/labels';
import { tabUrl } from '../links';
import {
  GENERATED_NOTE,
  blocks,
  bullets,
  code,
  heading,
  link,
  nested,
  paragraphs,
  plain,
  table,
} from '../markdown';

const TRACK_INTROS: Record<ScenarioTrack, string> = {
  fraud:
    'The flagship track, written for a logistics company that wants a second opinion on fraud. It covers bookings, address changes, damage claims, documents, notes and a gate in front of a chat model.',
  warmup:
    'Four everyday cases outside fraud. Together they use all three question types, and they need no logistics background.',
};

function describeQuestion(name: string, question: Question): string {
  const label = QUESTION_TYPE_LABELS[question.type];
  const asked = question.instructions?.trim();
  const head = `${code(name)} (${label})${asked ? `: ${plain(asked)}` : ''}`;
  switch (question.type) {
    case 'noul': {
      const yes = question.criteria?.true;
      const no = question.criteria?.false;
      return nested(head, [yes && `Yes means: ${plain(yes)}`, no && `No means: ${plain(no)}`]);
    }
    case 'choice':
      return nested(
        head,
        Object.entries(question.criteria).map(([option, meaning]) =>
          meaning ? `${code(option)}: ${plain(meaning)}` : code(option),
        ),
      );
    case 'score':
      return nested(head, [
        ['Levels, lowest first:', ...question.criteria.map((level) => `  - ${plain(level)}`)].join(
          '\n',
        ),
      ]);
  }
}

const questionTypes = (scenario: Scenario): string =>
  [
    ...new Set(
      Object.values(scenario.request.questions).map(
        (question) => QUESTION_TYPE_LABELS[question.type],
      ),
    ),
  ].join(', ');

function overview(scenarios: readonly Scenario[]): string {
  return table(
    ['Case', 'Id', 'Pattern', 'Question types', 'Dataset'],
    scenarios.map((scenario) => [
      scenario.title,
      code(scenario.id),
      PATTERN_LABELS[scenario.pattern],
      questionTypes(scenario),
      scenario.evaluation ? code(scenario.evaluation.datasetId) : 'none',
    ]),
  );
}

function detail(scenario: Scenario): string {
  const open = [link('Open in Playground', tabUrl('playground', { scenario: scenario.id }))];
  if (scenario.evaluation)
    open.push(link('Run it on a dataset', tabUrl('evaluate', { scenario: scenario.id })));
  const images = scenario.fixtures.map((fixture) => code(fixture.name)).join(', ');
  return blocks(
    heading(4, scenario.title),
    `${code(scenario.id)} · ${open.join(' · ')}`,
    `**${plain(scenario.summary)}**`,
    ...paragraphs(scenario.description ?? ''),
    '**Questions**',
    Object.entries(scenario.request.questions)
      .map(([name, question]) => `- ${describeQuestion(name, question)}`)
      .join('\n'),
    images.length > 0 &&
      `**Images:** ${images}. The browser draws them when the scenario loads, so the lab ships no pictures.`,
    scenario.evaluation &&
      `**Dataset:** ${code(scenario.evaluation.datasetId)}. See [Datasets](datasets.md).`,
    scenario.whatToNotice.length > 0 &&
      blocks('**What to notice**', bullets(scenario.whatToNotice)),
  );
}

/** Every scenario, by track and design pattern. */
export function scenarioCatalogue(scenarios: readonly Scenario[]): string {
  const tracks = SCENARIO_TRACKS.map((track) => {
    const members = scenarios.filter((scenario) => scenario.track === track);
    if (members.length === 0) return '';
    return blocks(
      heading(2, TRACK_LABELS[track]),
      TRACK_INTROS[track],
      ...[...groupByPattern(members)].map(([pattern, group]) =>
        blocks(heading(3, PATTERN_LABELS[pattern]), PATTERN_BLURBS[pattern], ...group.map(detail)),
      ),
    );
  });
  return blocks(
    GENERATED_NOTE,
    heading(1, 'Scenarios'),
    `${scenarios.length} ready-made cases. Each opens in the Playground with its state and questions filled in, and the ones with a dataset can run over it in Evaluate. The patterns are the six design patterns from the architecture post listed in [About Decision](about-decision.md).`,
    overview(scenarios),
    ...tracks,
  );
}
