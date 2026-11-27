import type { ReactElement, ReactNode } from 'react';
import { Link, makeStyles, tokens } from '@fluentui/react-components';
import { Disclosure } from './Disclosure';
import { Inline } from './Inline';
import { guideHref } from './link';
import { Section } from './Section';
import { useGuideStyles } from './styles';
import { ARC, BEATS, IF_ASKED, LIVE_OR_RECORDED } from './talkTrack';

const useStyles = makeStyles({
  steps: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXS,
    margin: 0,
    paddingLeft: '4ch',
    maxWidth: '70ch',
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    overflowWrap: 'anywhere',
  },
  beats: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXL,
    margin: 0,
    // The native numbers are the only numbering. Measured in ch so the room for them follows the type size.
    paddingLeft: '4ch',
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
  },
  beat: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalS,
    minWidth: 0,
  },
  optional: {
    color: tokens.colorNeutralForeground2,
    fontWeight: tokens.fontWeightRegular,
  },
  facts: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXS,
    margin: 0,
  },
  fact: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: tokens.spacingHorizontalL,
    rowGap: tokens.spacingVerticalXXS,
  },
  term: {
    flex: '0 0 12ch',
    minWidth: 0,
    fontWeight: tokens.fontWeightSemibold,
  },
  detail: {
    flex: '1 1 30ch',
    minWidth: 0,
    margin: 0,
    maxWidth: '70ch',
    overflowWrap: 'anywhere',
  },
  questions: {
    display: 'flex',
    flexDirection: 'column',
    margin: 0,
    padding: 0,
    listStyleType: 'none',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  question: {
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    paddingBlock: tokens.spacingVerticalXXS,
  },
});

function Fact({ term, children }: { term: string; children: ReactNode }): ReactElement {
  const styles = useStyles();
  return (
    <div className={styles.fact}>
      <dt className={styles.term}>{term}</dt>
      <dd className={styles.detail}>{children}</dd>
    </div>
  );
}

/** The story of a live session, the tabs to visit in order, and short answers to the questions people ask. */
export function TalkTrackSection(): ReactElement {
  const guide = useGuideStyles();
  const styles = useStyles();
  return (
    <Section title="Talk track for presenters">
      <p className={guide.prose}>
        The story for a live session, then the tabs to visit in the order a presenter would use
        them. Beats marked optional can be skipped.
      </p>

      <div className={guide.stack}>
        <h3 className={guide.subhead}>The arc</h3>
        <ol className={styles.steps}>
          {ARC.map((step) => (
            <li key={step}>
              <Inline text={step} />
            </li>
          ))}
        </ol>
      </div>

      <div className={guide.stack}>
        <h3 className={guide.subhead}>Running order</h3>
        <ol className={styles.beats}>
          {BEATS.map((beat) => (
            <li key={beat.id}>
              <div className={styles.beat}>
                <h4 className={guide.minorHead}>
                  {beat.title}
                  {beat.optional ? <span className={styles.optional}> (optional)</span> : null}
                </h4>
                <dl className={styles.facts}>
                  <Fact term="Where to be">
                    <Link href={guideHref(beat.link)}>{beat.link.label}</Link>
                  </Fact>
                  <Fact term="Say">
                    <Inline text={beat.say} />
                  </Fact>
                  <Fact term="Show">
                    <Inline text={beat.show} />
                  </Fact>
                  <Fact term="Watch for">
                    <Inline text={beat.watch} />
                  </Fact>
                </dl>
              </div>
            </li>
          ))}
        </ol>
      </div>

      <div className={guide.stack}>
        <h3 className={guide.subhead}>Live or recorded</h3>
        {LIVE_OR_RECORDED.map((paragraph) => (
          <p key={paragraph} className={guide.prose}>
            <Inline text={paragraph} />
          </p>
        ))}
      </div>

      <div className={guide.stack}>
        <h3 className={guide.subhead}>If asked</h3>
        <ul className={styles.questions} role="list">
          {IF_ASKED.map((answer) => (
            <li key={answer.id} className={styles.question}>
              <Disclosure title={answer.question}>
                {answer.paragraphs.map((paragraph) => (
                  <p key={paragraph} className={guide.prose}>
                    <Inline text={paragraph} />
                  </p>
                ))}
              </Disclosure>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}
