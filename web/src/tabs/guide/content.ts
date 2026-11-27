import { DECISION_MODEL_NAME, LINKS } from '@shared/constants';

/** A link to another site. */
export interface ExternalRef {
  label: string;
  href: string;
}

/** One line of a list. `backticks` mark inline code, and `ref` adds a link after the text. */
export interface ContentItem {
  text: string;
  ref?: ExternalRef;
}

export const INTRO: readonly string[] = [
  `${DECISION_MODEL_NAME} is a non-generative model. You send a state and named questions; it returns probabilities and writes no text. Think of it as a fast "System 1" style judgment layer that sits beside rules, trained models and a generative model.`,
  'The lab uses it for triage and as a second opinion: a person decides. Microsoft documents calibration as a design goal, so check the reliability chart in Evaluate before you rely on a probability.',
];

export const WHAT_IT_DOES: readonly ContentItem[] = [
  { text: "Questions share the state and cannot see each other's answers." },
  { text: '`noul`: the probability of yes.' },
  { text: '`choice`: one option out of several, with a probability for each option.' },
  { text: '`score`: a level on an ordered scale, answered as a probability-weighted level.' },
  { text: 'It reads images (PNG or JPEG) as well as text and JSON.' },
  {
    text: 'You change what it judges by editing the instructions and criteria of a question in the request. This lab has no training step.',
  },
  {
    text: 'It returns probabilities only, with no rationale and no output tokens. It is priced per input token.',
    ref: { label: 'See the pricing page', href: LINKS.pricing },
  },
];

export const WHAT_IT_IS_NOT: readonly ContentItem[] = [
  { text: 'Not a replacement for rules, fraud models or human review.' },
  { text: 'Not an explainer: it gives no reason for an answer.' },
  { text: 'Not a text generator: it writes no summary, email or explanation.' },
  { text: 'Not proof of anything about your own data until you measure it in Evaluate.' },
];

export const RESPONSIBLE_OWN_USE: readonly ContentItem[] = [
  { text: 'Use Decision to support a decision that a person makes.' },
  { text: 'Keep protected attributes and obvious proxies out of the state.' },
  { text: 'Check results by group, using slices, before you set thresholds.' },
  {
    text: 'Keep an audit log of the inputs, the probabilities, the thresholds and the deployment.',
  },
  { text: 'Tell people when AI contributed to a decision.' },
  { text: 'Keep a way for people to appeal a decision.' },
  { text: 'Consequential decisions about people need human review.' },
];

export const RESPONSIBLE_IN_LAB: readonly ContentItem[] = [
  { text: 'The default policy never rejects an order automatically.' },
  { text: 'The datasets and images in this lab are synthetic.' },
  {
    text: 'The injection examples in the Robustness tab are for measuring your own deployment. They are not an attack catalogue.',
  },
];

export interface Resource {
  name: string;
  note: string;
  href: string;
}

export const RESOURCES: readonly Resource[] = [
  {
    name: 'Deploy and use Microsoft-Decision-1.1 in Microsoft Foundry',
    note: 'The question types, the request format and a first classifier, on Microsoft Learn.',
    href: LINKS.learnArticle,
  },
  {
    name: 'Deploy Microsoft Foundry Models',
    note: 'How to create a model deployment in Microsoft Foundry.',
    href: LINKS.deployModels,
  },
  {
    name: 'Configure Microsoft Entra ID authentication for Foundry Models',
    note: 'Sign in with Microsoft Entra ID instead of an API key.',
    href: LINKS.configureEntra,
  },
  {
    name: 'Quotas and limits for Foundry Models',
    note: 'Check the limits before you run a large dataset.',
    href: LINKS.quotas,
  },
  {
    name: 'Pricing for Microsoft models in Microsoft Foundry',
    note: 'Current prices. Decision is priced per input token.',
    href: LINKS.pricing,
  },
  {
    name: 'Introducing Microsoft-Decision-1.1',
    note: 'The launch post on the Microsoft Tech Community blog.',
    href: LINKS.launchBlog,
  },
  {
    name: 'Designing Systems with Microsoft Decision 1.1 in Microsoft Foundry',
    note: 'Design patterns for using Decision before, after or without a generative model.',
    href: LINKS.architectureBlog,
  },
  {
    name: 'GitHub issue classifier sample',
    note: 'A demonstration written for the first version of the model, Microsoft-Decision-1.',
    href: LINKS.officialSample,
  },
];

/** Every list that holds items, so a check can scan all of the section text at once. */
export const CONTENT_LISTS: readonly (readonly ContentItem[])[] = [
  WHAT_IT_DOES,
  WHAT_IT_IS_NOT,
  RESPONSIBLE_OWN_USE,
  RESPONSIBLE_IN_LAB,
];
