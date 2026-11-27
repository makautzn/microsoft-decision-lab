import { useCallback, useEffect, useRef, type ReactElement } from 'react';
import { makeStyles, tokens } from '@fluentui/react-components';
import { loadCatalog, useEvalQuestionEditing } from '../../eval/evalStore';
import { flushFocus } from '../../questions/focus';
import { QuestionList } from '../../questions/QuestionList';
import { useSession } from '../../shell/SessionContext';
import { useAnnouncer } from '../../ui/Announcer';
import { PageHeader } from '../../ui/PageHeader';
import { useMediaQuery } from '../../ui/useMediaQuery';
import { DatasetSection } from './DatasetSection';
import { ResultsSection } from './ResultsSection';
import { RunSection } from './RunSection';
import { SectionFrame } from './Section';
import { StateSection } from './StateSection';
import { TargetsSection } from './TargetsSection';
import { useEvalRoute } from './useEvalRoute';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXXL,
    minWidth: 0,
  },
});

/**
 * Runs Decision over a labelled dataset and reads the results. The page is one flow from the top down: the data,
 * what the model sees, the questions, what counts as correct, the run, and what it showed.
 */
export default function EvaluateTab(): ReactElement {
  const styles = useStyles();
  const { client } = useSession();
  const { announce, region } = useAnnouncer();
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const editing = useEvalQuestionEditing(announce);
  const resultsHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    void loadCatalog(client);
  }, [client]);
  useEvalRoute(announce);

  // Edits can add, remove or move a question. Focus follows once the screen has been redrawn.
  useEffect(() => {
    flushFocus();
  });

  const showResults = useCallback(() => {
    const heading = resultsHeading.current;
    if (!heading) return;
    heading.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
    heading.focus({ preventScroll: true });
  }, [reducedMotion]);

  return (
    <div className={styles.root}>
      <PageHeader
        title="Evaluate"
        description="Run Decision over a labelled dataset and see how often it is right. Choose the data, say what the model sees and what counts as correct, then run."
      />
      <DatasetSection announce={announce} />
      <StateSection announce={announce} />
      <SectionFrame>
        <QuestionList editing={editing} />
      </SectionFrame>
      <TargetsSection announce={announce} />
      <RunSection announce={announce} onShowResults={showResults} />
      <ResultsSection announce={announce} headingRef={resultsHeading} />
      {region}
    </div>
  );
}
