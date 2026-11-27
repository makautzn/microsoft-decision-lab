import { NAV_GROUPS, type NavGroupId } from '../../nav';
import type { GuideLink } from './link';

export interface Exercise {
  id: string;
  group: NavGroupId;
  /** Names the action. */
  title: string;
  /** What to do, in one or two sentences. */
  summary: string;
  /** What to look at in the result. It never predicts a number. */
  notice: string;
  optional?: boolean;
  /** Where to do it. */
  link: GuideLink;
  /** A second place, for an exercise that spans two tabs. */
  then?: GuideLink;
  /** The first step is in the connection drawer, which every tab can open. */
  opensConnection?: boolean;
}

/** The exercises, in the order a person would work through them. They run in nav order: Start, Try, Measure, Compose, Ship. */
export const EXERCISES: readonly Exercise[] = [
  {
    id: 'connect',
    group: 'start',
    title: 'Connect the lab to your deployment, or choose Recorded replay',
    summary:
      'Open connection settings, enter your endpoint and deployment name, then save and test. Or choose Recorded in the Answer source control to use saved answers with no deployment.',
    notice:
      'Look at the connection status in the app bar, and at the Recorded badge on answers when you use replay.',
    link: { tab: 'deploy', label: 'Open Deploy to create a deployment' },
    opensConnection: true,
  },
  {
    id: 'warm-up',
    group: 'try',
    title: 'Warm up with everyday tasks',
    summary:
      'Run the four warm-up cases: route a support ticket, rate an incident, guard a refund promise and pick a tool. Together they use all three question types.',
    notice:
      'Look at the probability of every option, not only the top one. A low top probability is a signal to hand the case to a person.',
    link: { tab: 'scenarios', params: { track: 'warmup' }, label: 'Open the warm-up cases' },
    optional: true,
  },
  {
    id: 'score-one-order',
    group: 'try',
    title: 'Score one order at booking',
    summary:
      'Open the order scenario and run it. It asks for the fraud probability and for the route the order should take: approve, step up verification, manual review or hold.',
    notice:
      'Look at the gap between the top route and the runner-up. A narrow gap marks an order a person should see.',
    link: {
      tab: 'playground',
      params: { scenario: 'f1-order-risk-at-booking' },
      label: 'Open the order scenario in Playground',
    },
  },
  {
    id: 'change-criteria',
    group: 'try',
    title: 'Change the criteria and run again',
    summary:
      "In the same scenario, edit the fraud question's criteria in plain words and run it again. An edited question needs Live; Recorded replay only answers requests it has saved.",
    notice:
      'Look at how the probability moves. Nothing was retrained: only the words in the request changed.',
    link: {
      tab: 'playground',
      params: { scenario: 'f1-order-risk-at-booking' },
      label: 'Open the order scenario in Playground',
    },
  },
  {
    id: 'say-cannot-tell',
    group: 'try',
    title: 'Add a way to say cannot tell',
    summary:
      'The typology scenario already offers none and cannot tell. Delete cannot tell and run again, then add it back and compare; edited questions need Live.',
    notice:
      'Read every probability of the choice question, including none and cannot tell. An abstention option is a design choice you can measure later.',
    link: {
      tab: 'playground',
      params: { scenario: 'f2-typology-triage' },
      label: 'Open the typology scenario in Playground',
    },
  },
  {
    id: 'give-it-a-photo',
    group: 'try',
    title: 'Give it a photo',
    summary:
      'Run the damage claim scenario, then the proof of delivery one. Each sends an image with its text, and the images are synthetic illustrations, not photographs.',
    notice: 'Compare each answer with what the picture shows and with the text fields beside it.',
    link: {
      tab: 'playground',
      params: { scenario: 'f4-damage-claim-triage' },
      label: 'Open the damage claim scenario in Playground',
    },
    then: {
      tab: 'playground',
      params: { scenario: 'f5-proof-of-delivery' },
      label: 'Open the proof of delivery scenario in Playground',
    },
  },
  {
    id: 'evaluate-labelled-data',
    group: 'measure',
    title: 'Evaluate on a labelled dataset',
    summary:
      'Run the order scenario on its labelled dataset and read the results: precision and recall, the reliability chart and latency.',
    notice:
      'The dataset has more fraud than real traffic, on purpose, so precision at the real fraud rate is much lower. The Policy tab shows it.',
    link: {
      tab: 'evaluate',
      params: { scenario: 'f1-order-risk-at-booking' },
      label: 'Open Evaluate for the order scenario',
    },
  },
  {
    id: 'choose-thresholds',
    group: 'measure',
    title: 'Choose thresholds by cost and by review capacity',
    summary:
      'Set a threshold two ways: from the cost of each kind of mistake, and from the number of orders your team can review. Compare what the two ways choose.',
    notice:
      'Look at what each threshold costs and how many cases it sends to a person. The choice is a business decision, not a model setting.',
    link: { tab: 'policy', label: 'Open Policy' },
  },
  {
    id: 'check-robustness',
    group: 'measure',
    title: 'Check robustness to option order, wording and hidden instructions',
    summary:
      'Change the option order, reword the question and put instructions in the notes field. Compare each answer with the original.',
    notice:
      'Look at how far the probabilities move when only the order, the wording or the notes change.',
    link: {
      tab: 'robustness',
      params: { scenario: 'f9-injection-in-notes' },
      label: 'Open Robustness for the notes scenario',
    },
  },
  {
    id: 'build-a-gate',
    group: 'compose',
    title: 'Build a gate: Route, Prioritize, Guard',
    summary:
      'Open the fraud gate preset and run it on a few orders. The gate is made of three steps: Route, Prioritize and Guard.',
    notice:
      'Look at which orders the gate sends on and how long each step takes. The times include the network round trip.',
    link: {
      tab: 'pipeline',
      params: { preset: 'fraud-gate' },
      label: 'Open the fraud gate in Pipeline',
    },
  },
  {
    id: 'compare-with-llm',
    group: 'compose',
    title: 'Compare with a generative model, or use Decision to gate it',
    summary:
      'Decision decides whether an order needs an investigator, and a chat model writes the summary only if it does. This needs a chat deployment, so it is optional.',
    notice:
      'Look at what the gate saves in cost and latency. Decision writes no explanation, so any explanation has to come from the chat model.',
    link: {
      tab: 'hybrid',
      params: { scenario: 'f10-gate-then-llm-summary' },
      label: 'Open the gate and summary scenario in Hybrid',
    },
    optional: true,
  },
  {
    id: 'ship-it',
    group: 'ship',
    title: 'Ship it: copy a snippet, then read the limits',
    summary:
      'Copy a code snippet from the Code tab in Playground, then read the quotas and the troubleshooting entries in Deploy.',
    notice:
      'Look at what the snippet sends: the state, the questions and the deployment name. Check the quota before you run a large dataset.',
    link: { tab: 'playground', label: 'Open Playground' },
    then: { tab: 'deploy', label: 'Open Deploy' },
  },
];

export interface NumberedExercise {
  exercise: Exercise;
  /** The position in the whole list, counted across groups. */
  number: number;
}

export interface ExerciseGroup {
  group: NavGroupId;
  label: string;
  items: NumberedExercise[];
}

/** The exercises under their nav group, numbered in one run across the groups. Empty groups are left out. */
export function groupExercises(exercises: readonly Exercise[] = EXERCISES): ExerciseGroup[] {
  const groups: ExerciseGroup[] = [];
  let number = 0;
  for (const nav of NAV_GROUPS) {
    const items: NumberedExercise[] = [];
    for (const exercise of exercises) {
      if (exercise.group !== nav.id) continue;
      number += 1;
      items.push({ exercise, number });
    }
    if (items.length > 0) groups.push({ group: nav.id, label: nav.label, items });
  }
  return groups;
}

/** The accessible name of an exercise's checkbox, which says which exercise it marks. */
export function exerciseCheckLabel(number: number, title: string): string {
  return `Mark exercise ${number} done: ${title}`;
}

export function exerciseLinks(exercise: Exercise): GuideLink[] {
  return exercise.then ? [exercise.link, exercise.then] : [exercise.link];
}
