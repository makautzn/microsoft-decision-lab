import type { GuideLink } from './link';

/** The sentence that follows every vendor figure on the page, so a figure is never left to stand on its own. */
export const MEASURE_IT =
  'Measure it on your own data in Evaluate; this lab measures its own latency from this laptop, which includes the network round trip.';

/** The story of a live session, one statement per step. */
export const ARC: readonly string[] = [
  'The problem: there are more orders than people can review by hand, and rules miss new tricks.',
  'Decision is a fast judgment layer. It returns probabilities and writes no text.',
  'Measure it before you trust it.',
  'Set the thresholds as a business decision.',
  'Compose it with rules and a generative model, where each is strongest.',
  'Ship it with the safeguards: a person decides, you keep a log and you check results by group.',
];

export interface Beat {
  id: string;
  title: string;
  /** Where to be. */
  link: GuideLink;
  /** What to say: two or three short sentences. */
  say: string;
  /** What to show. */
  show: string;
  /** What to watch for. */
  watch: string;
  optional?: boolean;
}

/** The running order for a live session. It follows the tabs in the order a presenter would use them. */
export const BEATS: readonly Beat[] = [
  {
    id: 'frame-the-problem',
    title: 'Frame the problem',
    link: { tab: 'scenarios', params: { track: 'fraud' }, label: 'Open the fraud scenarios' },
    say: 'A logistics team sees more orders than people can review by hand, and rules miss new tricks. Decision is a fast judgment layer for that gap: it reads an order and returns probabilities. A person still decides.',
    show: 'The fraud scenarios, and the design pattern each one demonstrates.',
    watch: 'Keep the framing to triage and a second opinion. Do not call it a fraud detector.',
  },
  {
    id: 'score-one-order',
    title: 'Score one order',
    link: {
      tab: 'playground',
      params: { scenario: 'f1-order-risk-at-booking' },
      label: 'Open the order scenario in Playground',
    },
    say: 'This is one order at booking. The state holds what we know about it, and each question asks for one judgment. The answers are probabilities, not text.',
    show: 'Run it and read the fraud probability, then the probability of each route. Open the Request tab to show that the state and the questions are all that is sent.',
    watch:
      'A narrow gap between the top route and the runner-up. Say that an order like that is one a person should see.',
  },
  {
    id: 'change-the-words',
    title: 'Change the words, not the model',
    link: {
      tab: 'playground',
      params: { scenario: 'f1-order-risk-at-booking' },
      label: 'Open the order scenario in Playground',
    },
    say: 'Now change the criteria in plain words and run it again. Nothing is retrained: the instructions travel with the request. That is how a team can adjust what Decision judges without a training project.',
    show: 'Edit one criterion of the fraud question, run it and compare the probability with the first run.',
    watch:
      'An edited question needs Live, because Recorded replay answers only the requests it has saved. If the session is on Recorded, switch to Live first.',
  },
  {
    id: 'show-an-image',
    title: 'Show an image',
    link: {
      tab: 'playground',
      params: { scenario: 'f4-damage-claim-triage' },
      label: 'Open the damage claim scenario in Playground',
    },
    say: 'Decision reads an image together with the text. This damage claim sends a picture and the claim details in one request. The pictures in this lab are synthetic illustrations, not photographs.',
    show: 'The image in the state, then the answers. The proof of delivery scenario sends an image with GPS, scan and signature fields.',
    watch:
      'Do not present an answer as an assessment of real damage. It shows what a request with an image looks like.',
    optional: true,
  },
  {
    id: 'measure-before-you-trust-it',
    title: 'Measure before you trust it',
    link: {
      tab: 'evaluate',
      params: { scenario: 'f1-order-risk-at-booking' },
      label: 'Open Evaluate for the order scenario',
    },
    say: 'A probability is only useful if it holds up on cases where we already know the answer. So we run a labelled dataset before anyone relies on it. The reliability chart shows whether the probabilities mean what they say.',
    show: 'Run the dataset, then show the precision and recall, the reliability chart and the latency.',
    watch:
      'The dataset has more fraud than real traffic, on purpose. Precision at the real fraud rate is much lower, and the Policy tab shows it.',
  },
  {
    id: 'set-thresholds',
    title: 'Set thresholds as a business decision',
    link: { tab: 'policy', label: 'Open Policy' },
    say: 'A threshold turns a probability into an action. Where it sits depends on what each kind of mistake costs and how many cases your team can review. That is a business decision, so the lab shows the trade-off and does not make the choice.',
    show: 'The threshold chosen by cost next to the threshold chosen by review capacity.',
    watch:
      'The default policy never rejects an order automatically. Say so, and ask who will own the final decision.',
  },
  {
    id: 'stress-it',
    title: 'Stress it',
    link: {
      tab: 'robustness',
      params: { scenario: 'f9-injection-in-notes' },
      label: 'Open Robustness for the notes scenario',
    },
    say: 'Free text in an order can carry instructions nobody meant for us. Here we check how far the answer moves when the notes contain such a sentence, and when the option order or the wording changes. This measures your own deployment; it is not an attack demonstration.',
    show: 'The original answer beside each variant, and which variant moved it most.',
    watch:
      "Do not say the model is immune. Report what moved and what did not on this data, and suggest repeating the check on the customer's own cases.",
  },
  {
    id: 'chain-a-gate',
    title: 'Chain it into a gate',
    link: {
      tab: 'pipeline',
      params: { preset: 'fraud-gate' },
      label: 'Open the fraud gate in Pipeline',
    },
    say: 'Real systems combine steps. The fraud gate has three: Route the order, Prioritize the review queue and Guard the action. Rules keep doing what rules do well, and Decision adds judgment where a rule would be hard to write.',
    show: 'Run the preset on a few orders and follow each one through the three steps.',
    watch: 'Each step shows its time. The times include the network round trip from this laptop.',
  },
  {
    id: 'use-a-generative-model',
    title: 'Use it with a generative model',
    link: {
      tab: 'hybrid',
      params: { scenario: 'f10-gate-then-llm-summary' },
      label: 'Open the gate and summary scenario in Hybrid',
    },
    say: 'Decision writes no text, so an investigator who wants a summary needs a chat model. Let Decision decide which orders need that summary, so the chat model runs only when it is needed.',
    show: 'The gate decision, the chat model summary for the orders that pass, and the time and cost of each step.',
    watch:
      'This needs a chat deployment. Without one, describe the pattern and move on. Any explanation comes from the chat model, not from Decision.',
    optional: true,
  },
  {
    id: 'ship-it',
    title: 'Ship it',
    link: { tab: 'deploy', label: 'Open Deploy' },
    say: 'Shipping is a request to your own deployment. Copy a snippet from the Code tab in Playground, then read the quotas and troubleshooting notes in Deploy. Keep a person in the loop, keep an audit log and check results by group.',
    show: 'The Code tab in Playground, then the limits and troubleshooting sections in Deploy.',
    watch:
      'The service answers 429 when a call goes over a limit. The lab retries with backoff, and your own client should too.',
  },
];

/** Why a session might run on recordings, and when to leave them. */
export const LIVE_OR_RECORDED: readonly string[] = [
  'Recorded mode keeps a session going when the network is unreliable. It replays answers recorded from a real deployment and badges every one of them Recorded.',
  'Switch to Live to show real latency, and to edit a question: Recorded replay answers only the requests it has saved.',
];

export interface Answer {
  id: string;
  question: string;
  paragraphs: readonly string[];
}

/** Short, honest answers to the questions an audience tends to ask. */
export const IF_ASKED: readonly Answer[] = [
  {
    id: 'own-fraud-model',
    question: 'Why not our fraud model?',
    paragraphs: [
      'Keep it. Decision does not replace a trained model or your rules. It can sit beside them as a second opinion, or in front of them to route cases.',
      'In this lab Decision does not learn from your history. It judges from the instructions and criteria in the request. Whether it adds anything to your system is something to measure on your own labelled cases in Evaluate, next to your own results.',
    ],
  },
  {
    id: 'just-use-an-llm',
    question: 'Why not just use an LLM?',
    paragraphs: [
      "They do different jobs. Microsoft's documentation says to use a generative model when the application needs to create, summarize, rewrite or explain content, and to use Decision to route or gate a request and then send the approved requests to a generative model.",
      `Decision writes no text, so its output is a probability you can set a threshold on. Microsoft's published material reports a median task time of 123 ms and says Decision-1.1 is more than twice as fast as Decision-1. ${MEASURE_IT}`,
      'The Hybrid tab shows both on the same case if you have a chat deployment.',
    ],
  },
  {
    id: 'accuracy-and-calibration',
    question: 'Is it accurate, and are the probabilities calibrated?',
    paragraphs: [
      "Microsoft's published material reports an average accuracy of 78.8 percent across 102 benchmarks. That is an average over many tasks, not a figure for your task. Measure it on your own data in Evaluate.",
      'Microsoft describes calibration as a design goal, and its documentation says calibration is strongest on familiar task types. Do not assume it holds for your data. Check it with the reliability chart in Evaluate, which compares what the model says with how often those cases turn out positive.',
    ],
  },
  {
    id: 'bias-and-protected-attributes',
    question: 'What about bias and protected attributes?',
    paragraphs: [
      "Microsoft's documentation says not to use the scores as the sole basis for decisions about individuals, to avoid sensitive attributes you do not need and to monitor outcomes for unfair disparities.",
      "So keep protected attributes and obvious proxies out of the state, check results by group in the slices before you set a threshold, and keep a person in the decision. This lab's data is synthetic, so its results say nothing about fairness on your own data.",
    ],
  },
  {
    id: 'where-does-data-go',
    question: 'Where does our data go?',
    paragraphs: [
      'The lab server calls your own Foundry deployment. The browser never holds a key, and nothing is written to disk unless you turn on recording or export a run.',
      'See the Microsoft Foundry documentation for how your deployment handles data.',
    ],
  },
  {
    id: 'cost',
    question: 'What does it cost?',
    paragraphs: [
      'Decision is priced per input token and writes no output tokens, so cost follows the size of the request. The current prices are on the pricing page listed under Resources.',
      'The Playground shows an estimated cost for each call. It is a calculation from token counts, not an invoice.',
    ],
  },
  {
    id: 'can-it-decide',
    question: 'Can it decide for us?',
    paragraphs: [
      "No. Microsoft's documentation advises treating a low top probability as a signal to escalate to a person or another model, and not using the scores as the sole basis for decisions about individuals.",
      "The lab's default policy never rejects an order automatically. A person owns the decision, and consequential decisions about people need human review.",
    ],
  },
];

/** Every sentence the talk track shows, so one check can scan all of it. */
export function talkTrackText(): string[] {
  return [
    ...ARC,
    ...BEATS.flatMap((beat) => [beat.title, beat.say, beat.show, beat.watch, beat.link.label]),
    ...LIVE_OR_RECORDED,
    ...IF_ASKED.flatMap((answer) => [answer.question, ...answer.paragraphs]),
  ];
}
