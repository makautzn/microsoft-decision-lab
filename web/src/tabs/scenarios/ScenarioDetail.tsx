import { useId, type ReactElement, type ReactNode, type Ref } from 'react';
import { Button, Link, makeStyles, tokens } from '@fluentui/react-components';
import { PATTERN_BLURBS, PATTERN_LABELS } from '@shared/scenario';
import type { Scenario } from '@shared/scenario';
import { tabById } from '../../nav';
import { useShell } from '../../shell/ShellContext';
import { relatedLinks } from './links';
import {
  datasetMeta,
  descriptionParagraphs,
  fixtureNote,
  questionKind,
  summariseQuestions,
  type EvaluationTarget,
} from './text';

const useStyles = makeStyles({
  detail: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalL,
    minWidth: 0,
    maxWidth: '68ch',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase400,
  },
  title: {
    margin: 0,
    fontSize: tokens.fontSizeBase500,
    lineHeight: tokens.lineHeightBase500,
    fontWeight: tokens.fontWeightSemibold,
    overflowWrap: 'anywhere',
    scrollMarginTop: tokens.spacingVerticalXXL,
    ':focus': {
      outlineStyle: 'none',
    },
  },
  facts: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalS,
    margin: 0,
  },
  fact: {
    display: 'grid',
    gridTemplateColumns: '7.5rem minmax(0, 1fr)',
    columnGap: tokens.spacingHorizontalL,
    '@media (max-width: 479.98px)': {
      gridTemplateColumns: 'minmax(0, 1fr)',
    },
  },
  term: {
    color: tokens.colorNeutralForeground3,
  },
  value: {
    margin: 0,
    overflowWrap: 'anywhere',
  },
  secondary: {
    color: tokens.colorNeutralForeground3,
  },
  secondaryBlock: {
    display: 'block',
    color: tokens.colorNeutralForeground3,
  },
  actions: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: tokens.spacingHorizontalS,
    rowGap: tokens.spacingVerticalS,
  },
  action: {
    height: 'auto',
    minHeight: '32px',
    minWidth: 0,
    maxWidth: '100%',
    whiteSpace: 'normal',
  },
  note: {
    margin: 0,
    color: tokens.colorNeutralForeground3,
  },
  paragraph: {
    margin: 0,
  },
  prose: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalM,
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalS,
    paddingTop: tokens.spacingVerticalL,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  sectionTitle: {
    margin: 0,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
  },
  bullets: {
    margin: 0,
    paddingLeft: tokens.spacingHorizontalXL,
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXS,
  },
  questions: {
    listStyleType: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalM,
  },
  question: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: '2px',
    minWidth: 0,
  },
  questionHead: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: tokens.spacingHorizontalS,
  },
  code: {
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    overflowWrap: 'anywhere',
  },
  related: {
    listStyleType: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXS,
  },
});

function Section({ title, children }: { title: string; children: ReactNode }): ReactElement {
  const styles = useStyles();
  const headingId = useId();
  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <h3 id={headingId} className={styles.sectionTitle}>
        {title}
      </h3>
      {children}
    </section>
  );
}

export interface ScenarioDetailProps {
  scenario: Scenario;
  /** The dataset the scenario evaluates on, or null when it has no evaluation. */
  target: EvaluationTarget | null;
  /** Lets the gallery move focus to the title when the detail replaces the list. */
  headingRef?: Ref<HTMLHeadingElement>;
}

export function ScenarioDetail({
  scenario,
  target,
  headingRef,
}: ScenarioDetailProps): ReactElement {
  const styles = useStyles();
  const { navigate } = useShell();
  const titleId = useId();
  const paragraphs = descriptionParagraphs(scenario);
  const questions = summariseQuestions(scenario.request);
  const related = relatedLinks(scenario.id);
  const imageNote = fixtureNote(scenario.fixtures.length);
  const meta = target ? datasetMeta(target) : null;

  return (
    <article className={styles.detail} aria-labelledby={titleId}>
      <h2 id={titleId} ref={headingRef} tabIndex={-1} className={styles.title}>
        {scenario.title}
      </h2>

      <dl className={styles.facts}>
        <div className={styles.fact}>
          <dt className={styles.term}>Pattern</dt>
          <dd className={styles.value}>
            {PATTERN_LABELS[scenario.pattern]}
            <span className={styles.secondaryBlock}>{PATTERN_BLURBS[scenario.pattern]}</span>
          </dd>
        </div>
        {scenario.tags.length > 0 && (
          <div className={styles.fact}>
            <dt className={styles.term}>Tags</dt>
            <dd className={styles.value}>{scenario.tags.join(', ')}</dd>
          </div>
        )}
        <div className={styles.fact}>
          <dt className={styles.term}>Evaluates on</dt>
          <dd className={styles.value}>
            {target ? target.title : 'No labelled dataset'}
            {meta && <span className={styles.secondaryBlock}>{meta}</span>}
          </dd>
        </div>
      </dl>

      <div className={styles.actions}>
        <Button
          appearance="primary"
          className={styles.action}
          onClick={() => navigate('playground', { scenario: scenario.id })}
        >
          Open in Playground
        </Button>
        {target && target.available !== false && (
          <Button
            className={styles.action}
            onClick={() => navigate('evaluate', { scenario: scenario.id })}
          >
            Evaluate on {target.title}
          </Button>
        )}
      </div>
      {target?.available === false && (
        <p className={styles.note}>
          The dataset <span className={styles.code}>{target.datasetId}</span> is not available in
          this lab, so this scenario cannot be evaluated yet.
        </p>
      )}

      <div className={styles.prose}>
        {paragraphs.map((paragraph, index) => (
          <p key={index} className={styles.paragraph}>
            {paragraph}
          </p>
        ))}
      </div>

      {scenario.whatToNotice.length > 0 && (
        <Section title="What to notice">
          <ul className={styles.bullets}>
            {scenario.whatToNotice.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="What it asks">
        <ul className={styles.questions}>
          {questions.map((question) => (
            <li key={question.name} className={styles.question}>
              <div className={styles.questionHead}>
                <code className={styles.code}>{question.name}</code>
                <span className={styles.secondary}>{questionKind(question)}</span>
              </div>
              {question.instruction && <p className={styles.paragraph}>{question.instruction}</p>}
              {question.options.length > 0 && (
                <p className={styles.paragraph}>
                  <span className={styles.secondary}>Options: </span>
                  <code className={styles.code}>{question.options.join(', ')}</code>
                </p>
              )}
            </li>
          ))}
        </ul>
        {imageNote && <p className={styles.note}>{imageNote}</p>}
      </Section>

      {related.length > 0 && (
        <Section title="Related">
          <ul className={styles.related}>
            {related.map((item) => (
              <li key={item.href}>
                <Link href={item.href}>{item.label}</Link>
                <span className={styles.secondary}> · {tabById(item.tab).label}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </article>
  );
}
