import { DEFAULT_DEV_PORT } from '@shared/constants';
import { EXERCISES, exerciseLinks, groupExercises } from '../../../web/src/tabs/guide/exercises';
import { LAB_ORIGIN, guideUrl } from '../links';
import { GENERATED_NOTE, blocks, code, heading, link } from '../markdown';

const CONNECTION_STEP =
  'Choose the connection status in the app bar to open the connection settings. The Guide tab has an Open connection settings button for the same thing.';

/** The exercises of the Guide tab, as a document you can read away from the lab. */
export function labGuide(): string {
  const groups = groupExercises().map(({ label, items }) =>
    blocks(
      heading(2, label),
      ...items.map(({ exercise, number }) =>
        blocks(
          heading(3, `${number}. ${exercise.title}${exercise.optional ? ' (optional)' : ''}`),
          exercise.summary,
          exercise.opensConnection && `**First:** ${CONNECTION_STEP}`,
          `**What to notice:** ${exercise.notice}`,
          exerciseLinks(exercise)
            .map(
              (target, index) =>
                `**${index === 0 ? 'Open' : 'Then'}:** ${link(target.label, guideUrl(target))}`,
            )
            .join('\n\n'),
        ),
      ),
    ),
  );

  return blocks(
    GENERATED_NOTE,
    heading(1, 'Lab guide'),
    `${EXERCISES.length} exercises take you from a first connection to the hand-off. Work through them in order or out of order. Each one names the tab to open and what to look at in the result, and none of them predicts a number: you read what your own deployment returns.`,
    `The links open the lab at ${LAB_ORIGIN}, where ${code('npm start')} serves it. While you run ${code('npm run dev')}, use ${code(`http://localhost:${DEFAULT_DEV_PORT}`)} instead; the part from ${code('#/')} on stays the same. The lab's Guide tab lists the same exercises with check boxes. To present them to an audience, see the [presenter guide](presenter-guide.md).`,
    ...groups,
  );
}
