import { useMemo, useState, type ReactElement } from 'react';
import { makeStyles, tokens } from '@fluentui/react-components';
import type { BinaryPoint, BinaryTarget, SavedRun } from '@shared/index';
import type { Noun } from '../../eval/results/text';
import { BandsPanel } from './BandsPanel';
import { BaseRateField } from './BaseRateField';
import { BaselinePanel } from './BaselinePanel';
import { CapacityPanel } from './CapacityPanel';
import { CostsForm } from './CostsForm';
import { OutcomePanel } from './OutcomePanel';
import { PolicyCharts } from './PolicyCharts';
import { sliceColumnsOf, type PointCounts, type ScoredRow } from './scored';
import { Section } from './Section';
import { SlicesTable } from './SlicesTable';
import { usePolicyStyles } from './styles';
import { basisNote } from './text';
import { usePolicyModel } from './usePolicyModel';

const useStyles = makeStyles({
  workspace: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXXL,
    minWidth: 0,
  },
  // Two columns when the page has room for two readable ones, one column otherwise.
  quad: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 440px), 1fr))',
    columnGap: tokens.spacingHorizontalXXL,
    rowGap: tokens.spacingVerticalXXL,
    alignItems: 'start',
    minWidth: 0,
  },
});

export interface PolicyPanelsProps {
  run: SavedRun;
  target: BinaryTarget;
  scored: readonly ScoredRow[];
  points: readonly BinaryPoint[];
  counts: PointCounts;
  noun: Noun;
  /** The fraud share the dataset suggests; null when it has none or it could not be loaded. */
  suggestedRate: number | null;
  suggestionFailed: boolean;
}

/** Everything under the run picker: the costs, the fraud share and the bands with what they do, then capacity, charts and groups. */
export function PolicyPanels({
  run,
  target,
  scored,
  points,
  counts,
  noun,
  suggestedRate,
  suggestionFailed,
}: PolicyPanelsProps): ReactElement {
  const styles = usePolicyStyles();
  const local = useStyles();
  const { task } = run;
  const columns = useMemo(() => sliceColumnsOf(task), [task]);
  const [chosen, setChosen] = useState<string | null>(null);
  const sliceColumn = chosen !== null && columns.includes(chosen) ? chosen : (columns[0] ?? null);
  const model = usePolicyModel({
    run,
    target,
    scored,
    points,
    counts,
    noun,
    suggestedRate,
    sliceColumn,
  });
  const basis = basisNote(counts.scored, noun, model.baseRate);

  return (
    <div className={local.workspace}>
      <div className={local.quad}>
        <CostsForm />
        <BaseRateField
          counts={counts}
          noun={noun}
          suggestedRate={suggestedRate}
          suggestionFailed={suggestionFailed}
        />
        <BandsPanel cheapest={model.cheapest} notice={model.notice} />
        {model.outcome && model.context ? (
          <OutcomePanel
            outcome={model.outcome}
            context={model.context}
            bands={model.bands}
            notice={model.notice}
            baseRate={model.baseRate}
            scored={counts.scored}
            noun={noun}
            summary={model.summary}
          />
        ) : (
          <Section title="What the bands do">
            <p className={styles.prose}>
              The bands cannot be priced on this run. Check that it has both fraud and legitimate{' '}
              {noun.many} with a score.
            </p>
          </Section>
        )}
      </div>
      <CapacityPanel
        summary={model.capacitySummary}
        view={model.capacity}
        application={model.application}
        noun={noun}
        basis={basis}
      />
      <PolicyCharts
        points={points}
        weighted={model.weighted}
        costs={model.costs}
        bands={model.bands}
        baseRate={model.baseRate}
        runShare={counts.prevalence}
        capacity={model.capacity}
        noun={noun}
      />
      {model.currentScore && model.currentData && <BaselinePanel words={model.currentScore} />}
      <SlicesTable
        columns={columns}
        column={sliceColumn}
        onColumn={setChosen}
        table={model.slices}
        noun={noun}
      />
    </div>
  );
}
