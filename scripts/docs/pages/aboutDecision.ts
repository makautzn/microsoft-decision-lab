import { DECISION_API_PATH, DECISION_MODEL_NAME, ROLES } from '@shared/constants';
import {
  INTRO,
  RESOURCES,
  RESPONSIBLE_IN_LAB,
  RESPONSIBLE_OWN_USE,
  WHAT_IT_DOES,
  WHAT_IT_IS_NOT,
  type ContentItem,
} from '../../../web/src/tabs/guide/content';
import { GENERATED_NOTE, blocks, bullets, code, heading, link, plain } from '../markdown';

const item = ({ text, ref }: ContentItem): string =>
  ref ? `${plain(text)} ${link(ref.label, ref.href)}` : text;

const API_AT_A_GLANCE = [
  `The lab sends ${code(`POST <resource endpoint>${DECISION_API_PATH}`)}. You give the lab the resource endpoint and the deployment name; it adds the path and puts the deployment name in the request's ${code('model')} field.`,
  `The request holds a ${code('state')} (text, a list or an object), named ${code('questions')} and, for images, ${code('assets')}.`,
  `Each question has a ${code('type')} (${code('noul')}, ${code('choice')} or ${code('score')}), ${code('criteria')} that describe the answers, and text ${code('instructions')}.`,
  `The response holds ${code('answers')}, one entry of probabilities per question, and ${code('usage')} with the token counts.`,
  `Sign in with Microsoft Entra ID or send an API key. Calling needs the ${ROLES.call} role; creating the deployment needs ${ROLES.deploy}. If the deployment is configured for Entra ID only, there is no key to use.`,
];

/** What the model is and is not, how to use it responsibly, and where to read more. */
export function aboutDecision(): string {
  return blocks(
    GENERATED_NOTE,
    heading(1, `About ${DECISION_MODEL_NAME}`),
    "The same text as the lab's Guide tab, in one page for people who are reading before or after a session.",
    heading(2, 'What Decision is, and what it is not'),
    ...INTRO.map(plain),
    heading(3, 'How it works'),
    bullets(WHAT_IT_DOES.map(item)),
    heading(3, 'What it is not'),
    bullets(WHAT_IT_IS_NOT.map(item)),
    heading(2, 'The request at a glance'),
    bullets(API_AT_A_GLANCE),
    `The Playground's Code tab turns any request you build into a runnable snippet, and [contract notes](contract-notes.md) lists what the lab assumes about the service.`,
    heading(2, 'Responsible use'),
    heading(3, 'In your own use'),
    bullets(RESPONSIBLE_OWN_USE.map(item)),
    heading(3, 'In this lab'),
    bullets(RESPONSIBLE_IN_LAB.map(item)),
    heading(2, 'Resources'),
    bullets(RESOURCES.map(({ name, note, href }) => `${link(name, href)}: ${note}`)),
  );
}
