import { TROUBLESHOOTING, type TroubleshootingEntry } from '@shared/index';
import { tabUrl } from '../links';
import {
  GENERATED_NOTE,
  blocks,
  bullets,
  code,
  heading,
  link,
  plain,
  slug,
  table,
} from '../markdown';

const dash = (text: string): string => (text.length > 0 ? text : '-');

function index(entries: readonly TroubleshootingEntry[]): string {
  return table(
    ['Problem', 'HTTP status', 'Lab error code'],
    entries.map((entry) => [
      link(plain(entry.title), `#${slug(entry.title)}`),
      dash((entry.matches.upstreamStatus ?? []).join(', ')),
      dash((entry.matches.codes ?? []).map(code).join(', ')),
    ]),
  );
}

function detail(entry: TroubleshootingEntry): string {
  return blocks(
    heading(2, entry.title),
    `**What you see.** ${plain(entry.symptom)}`,
    '**Likely causes**',
    bullets(entry.causes),
    '**What to do**',
    bullets(entry.fixes),
    entry.links.length > 0 &&
      `**Read more.** ${entry.links.map((item) => link(item.label, item.url)).join(' · ')}`,
    `**In the lab.** ${link('Open this topic in the Deploy tab', tabUrl('deploy', { topic: entry.id }))}`,
  );
}

/** The Deploy tab's troubleshooting topics, for someone who cannot open the lab yet. */
export function troubleshootingGuide(
  entries: readonly TroubleshootingEntry[] = TROUBLESHOOTING,
): string {
  return blocks(
    GENERATED_NOTE,
    heading(1, 'Troubleshooting'),
    `Every error the lab shows has a code and a message, and most link to one of these topics. The Deploy tab lists the same topics, and it opens the right one from an error. ${entries.length} problems are covered, from a wrong tenant to a request that no recording matches.`,
    index(entries),
    ...entries.map(detail),
  );
}
