import { ARC, BEATS, IF_ASKED, LIVE_OR_RECORDED } from '../../../web/src/tabs/guide/talkTrack';
import { guideUrl } from '../links';
import {
  GENERATED_NOTE,
  blocks,
  bullets,
  code,
  heading,
  link,
  numbered,
  paragraphs,
} from '../markdown';

const BEFORE_THE_SESSION = [
  `Build and start the lab with ${code('npm run build && npm start')}, then open it in the browser.`,
  'Choose the answer source in the app bar. Live calls your deployment and shows real latency. Recorded replays saved answers and keeps working without a network; see [Recorded mode](recorded-mode.md).',
  'Open the connection settings and run the connection test. The Guide tab shows the state of each setup step in words.',
  'For the Hybrid and Pipeline tabs, add a chat model in the connection settings. The lab calls it only in Live mode.',
  'Turn on Presenter in the app bar. It makes the type larger and hides the endpoint and deployment names, so they stay off the screen.',
];

/** The Guide tab's talk track, as a document a presenter can read before a session. */
export function presenterGuide(): string {
  return blocks(
    GENERATED_NOTE,
    heading(1, 'Presenter guide'),
    'The story for a live session, then the tabs to visit in the order a presenter would use them. Steps marked optional can be skipped. The lab does not predict what your deployment will return, so run each step once before the audience arrives and read the real numbers.',
    heading(2, 'Before the session'),
    bullets(BEFORE_THE_SESSION),
    heading(2, 'The arc'),
    numbered(ARC),
    heading(2, 'Running order'),
    ...BEATS.map((beat, index) =>
      blocks(
        heading(3, `${index + 1}. ${beat.title}${beat.optional ? ' (optional)' : ''}`),
        `**Where to be:** ${link(beat.link.label, guideUrl(beat.link))}`,
        `**Say:** ${beat.say}`,
        `**Show:** ${beat.show}`,
        `**Watch for:** ${beat.watch}`,
      ),
    ),
    heading(2, 'Live or recorded'),
    ...LIVE_OR_RECORDED,
    heading(2, 'If asked'),
    ...IF_ASKED.map((answer) =>
      blocks(heading(3, answer.question), ...answer.paragraphs.flatMap(paragraphs)),
    ),
  );
}
