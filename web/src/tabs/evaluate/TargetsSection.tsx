import { useId, useRef, useState, type ReactElement } from 'react';
import { Button } from '@fluentui/react-components';
import { AddRegular, WandRegular } from '@fluentui/react-icons';
import {
  addTarget,
  getEvalState,
  matchAutomatically,
  selectLabelColumns,
  selectQuestions,
  selectRunning,
  selectTaskIssues,
  useEvalSelector,
} from '../../eval/evalStore';
import {
  TARGET_KINDS,
  TARGET_KIND_LABELS,
  compatibleQuestions,
  type TargetKind,
} from '../../eval/taskBuilder';
import { plural } from '../../format';
import { issuesForTarget } from './issues';
import { Section } from './Section';
import { useEvaluateStyles } from './styles';
import { TargetRow } from './TargetRow';

/** What a kind of target needs from the questions, for the reason an Add button is unavailable. */
const NEEDS: Readonly<Record<TargetKind, string>> = {
  binary: 'a yes/no, choice or score question',
  multiclass: 'a choice question',
  ordinal: 'a score question',
  multilabel: 'a yes/no question',
};

export interface TargetsSectionProps {
  announce: (message: string) => void;
}

/** Pairs each question with the dataset column that holds the correct answer. */
export function TargetsSection({ announce }: TargetsSectionProps): ReactElement {
  const shared = useEvaluateStyles();
  const baseId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [matched, setMatched] = useState<{ text: string; targets: unknown } | null>(null);
  const hasDataset = useEvalSelector((state) => state.dataset !== null);
  const hasUpload = useEvalSelector((state) => state.upload !== null);
  const targets = useEvalSelector((state) => state.targets);
  const questions = useEvalSelector(selectQuestions);
  const columns = useEvalSelector(selectLabelColumns);
  const issues = useEvalSelector(selectTaskIssues);
  const running = useEvalSelector(selectRunning);

  if (!hasDataset) {
    return (
      <Section title="What counts as correct">
        <p className={shared.prose}>
          Choose a dataset first. Its columns of correct answers are what the questions are scored
          against.
        </p>
      </Section>
    );
  }

  const questionCount = Object.keys(questions).length;
  const matchNote = matched && matched.targets === targets ? matched.text : '';
  const noColumns = columns.length === 0;

  function match(): void {
    const found = matchAutomatically();
    setMatched({
      text:
        found > 0
          ? `Matched ${plural(found, 'target')} by name. Check each one below.`
          : 'No question matched a column by name. Add a target below.',
      targets: getEvalState().targets,
    });
  }

  function add(kind: TargetKind): void {
    const label = TARGET_KIND_LABELS[kind].toLowerCase();
    announce(addTarget(kind) ? `Added a ${label} target.` : `No question fits a ${label} target.`);
  }

  return (
    <Section title="What counts as correct" headingRef={headingRef}>
      <p className={shared.prose}>
        The lab scores each answer against a column of the dataset that holds the correct one. A
        target pairs a question with that column. The results lead with the first target.
      </p>
      {noColumns && (
        <p className={shared.note}>
          {hasUpload
            ? 'No column is marked as a correct answer. Mark at least one in the table of columns above.'
            : 'This dataset has no column of correct answers, so there is nothing to score against.'}
        </p>
      )}
      <div className={shared.controls}>
        <Button
          icon={<WandRegular />}
          disabledFocusable={running || questionCount === 0 || noColumns}
          onClick={match}
        >
          Match automatically
        </Button>
        <span role="status" className={shared.note}>
          {matchNote}
        </span>
      </div>
      {questionCount === 0 && (
        <p className={shared.note}>Add a question first. A target needs one to score.</p>
      )}

      {targets.length === 0 ? (
        <p className={shared.prose}>
          No targets yet. “Match automatically” pairs each question with the column of the same
          name, or you can add a target yourself.
        </p>
      ) : (
        <ul className={shared.list}>
          {targets.map((target, index) => (
            <TargetRow
              key={index}
              index={index}
              target={target}
              questions={questions}
              columns={columns}
              issues={issuesForTarget(issues, index)}
              disabled={running}
              announce={announce}
              onRemoved={() => {
                headingRef.current?.focus();
              }}
            />
          ))}
        </ul>
      )}

      <div className={shared.tight}>
        <span id={`${baseId}-add`} className={shared.note}>
          Add a target
        </span>
        <div className={shared.controls} role="group" aria-labelledby={`${baseId}-add`}>
          {TARGET_KINDS.map((kind) => {
            const fits = compatibleQuestions(kind, questions).length > 0;
            const reasonId = `${baseId}-${kind}`;
            return (
              <Button
                key={kind}
                size="small"
                icon={<AddRegular />}
                disabledFocusable={running || !fits || noColumns}
                aria-describedby={questionCount > 0 && !fits ? reasonId : undefined}
                aria-label={`Add a target: ${TARGET_KIND_LABELS[kind]}`}
                onClick={() => {
                  add(kind);
                }}
              >
                {TARGET_KIND_LABELS[kind]}
              </Button>
            );
          })}
        </div>
        {questionCount > 0 &&
          TARGET_KINDS.filter((kind) => compatibleQuestions(kind, questions).length === 0).map(
            (kind) => (
              <span key={kind} id={`${baseId}-${kind}`} className={shared.note}>
                {TARGET_KIND_LABELS[kind]} needs {NEEDS[kind]}.
              </span>
            ),
          )}
      </div>
    </Section>
  );
}
