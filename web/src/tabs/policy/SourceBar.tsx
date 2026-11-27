import type { ReactElement } from 'react';
import {
  Button,
  Field,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
  Select,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { ArrowUploadRegular } from '@fluentui/react-icons';
import { targetLabel, type BinaryTarget, type SavedRun } from '@shared/index';
import { selectRun } from '../../eval/runStore';
import { modeName, modeNote, type Noun } from '../../eval/results/text';
import { useShell } from '../../shell/ShellContext';
import { EVALUATE_SCENARIO } from './defaults';
import { selectTarget } from './policyStore';
import { dataNotice, NO_BINARY_TARGET, runOptions, scoredWords } from './runChoice';
import type { PointCounts } from './scored';
import { Section } from './Section';
import { usePolicyStyles } from './styles';
import { useRunImport } from './useRunImport';

const useStyles = makeStyles({
  pickers: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: tokens.spacingHorizontalL,
    rowGap: tokens.spacingVerticalM,
  },
  picker: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '260px',
    minWidth: 0,
    maxWidth: '420px',
  },
  bar: {
    marginTop: tokens.spacingVerticalS,
    maxWidth: '70ch',
  },
});

export interface SourceBarProps {
  runs: readonly SavedRun[];
  run: SavedRun;
  /** The yes or no questions of the run. */
  targets: readonly BinaryTarget[];
  targetIndex: number;
  /** Null when the run has no yes or no question. */
  counts: PointCounts | null;
  noun: Noun;
}

/** What is wrong with the chosen run, in words. Always rendered inside a live region, so a change is spoken. */
function Notices({
  targets,
  counts,
  noun,
}: Pick<SourceBarProps, 'targets' | 'counts' | 'noun'>): ReactElement | null {
  const styles = useStyles();
  const { navigate } = useShell();
  if (targets.length === 0) {
    return (
      <MessageBar intent="warning" layout="multiline" className={styles.bar}>
        <MessageBarBody>
          <MessageBarTitle>{NO_BINARY_TARGET.title}</MessageBarTitle>
          {NO_BINARY_TARGET.body}
        </MessageBarBody>
        <MessageBarActions>
          <Button
            onClick={() => {
              navigate('evaluate', { scenario: EVALUATE_SCENARIO });
            }}
          >
            Open Evaluate
          </Button>
        </MessageBarActions>
      </MessageBar>
    );
  }
  const notice = counts ? dataNotice(counts, noun) : null;
  if (!notice) return null;
  return (
    <MessageBar intent="warning" layout="multiline" className={styles.bar}>
      <MessageBarBody>
        <MessageBarTitle>{notice.title}</MessageBarTitle>
        {notice.body}
      </MessageBarBody>
    </MessageBar>
  );
}

/** Which run and which question to turn into decisions, and how much of the run could be scored. */
export function SourceBar({
  runs,
  run,
  targets,
  targetIndex,
  counts,
  noun,
}: SourceBarProps): ReactElement {
  const styles = usePolicyStyles();
  const local = useStyles();
  const runImport = useRunImport();
  const options = runOptions(runs);
  return (
    <Section title="Run to use" first>
      <div className={local.pickers}>
        <Field label="Run" className={local.picker}>
          <Select
            value={run.id}
            onChange={(_event, data) => {
              selectRun(data.value);
            }}
          >
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
        {targets.length > 1 && (
          <Field label="Question" className={local.picker}>
            <Select
              value={String(targetIndex)}
              onChange={(_event, data) => {
                selectTarget(run.id, Number(data.value));
              }}
            >
              {targets.map((target, index) => (
                <option key={index} value={String(index)}>
                  {targetLabel(target)}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      <p className={styles.prose}>
        {modeName(run.mode)}. {modeNote(run.mode)}
      </p>
      {counts && <p className={styles.prose}>{scoredWords(counts, run.rows.length, noun)}</p>}
      <div>
        <div className={styles.controls}>
          <Button appearance="subtle" icon={<ArrowUploadRegular />} onClick={runImport.choose}>
            Import a saved run
          </Button>
          {runImport.input}
        </div>
        {runImport.notice}
        <div role="status">
          <Notices targets={targets} counts={counts} noun={noun} />
        </div>
      </div>
    </Section>
  );
}
