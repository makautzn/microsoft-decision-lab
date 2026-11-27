import { useState, type ReactElement, type Ref } from 'react';
import { Field, Select } from '@fluentui/react-components';
import type { SavedRun } from '@shared/index';
import { RunComparison } from '../../eval/results/RunComparison';
import { RunResults } from '../../eval/results/RunResults';
import { selectedRunOf, useRunStore } from '../../eval/runStore';
import { RunList } from './RunList';
import { runSummary } from './runText';
import { Section } from './Section';
import { useEvaluateStyles } from './styles';

interface CompareRunsProps {
  selected: SavedRun;
  runs: readonly SavedRun[];
}

/** Sets the run on show beside another, row by row. With nothing to set it beside, it says how to get a second run. */
function CompareRuns({ selected, runs }: CompareRunsProps): ReactElement {
  const shared = useEvaluateStyles();
  const [compareId, setCompareId] = useState('');
  const others = runs.filter((run) => run.id !== selected.id);
  // The run chosen earlier may have been removed, or may now be the one on show.
  const other = others.find((run) => run.id === compareId) ?? null;

  if (others.length === 0) {
    return (
      <div className={shared.tight}>
        <h3 className={shared.subhead}>Compare two runs</h3>
        <p className={shared.prose}>
          To compare two runs, run the evaluation again with a change, such as another question or
          another wording of the state, or import a run you saved earlier.
        </p>
      </div>
    );
  }

  return (
    <div className={shared.stack}>
      <h3 className={shared.subhead}>Compare two runs</h3>
      <div className={shared.fields}>
        <Field label="Compare with another run" hint="The run on show is compared with this one.">
          <Select
            value={other?.id ?? ''}
            onChange={(_event, data) => {
              setCompareId(data.value);
            }}
          >
            <option value="">No comparison</option>
            {others.map((run) => (
              <option key={run.id} value={run.id}>
                {`${run.label} (${runSummary(run)})`}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {other && <RunComparison a={selected} b={other} />}
    </div>
  );
}

export interface ResultsSectionProps {
  announce: (message: string) => void;
  /** Lets the Run section take focus here once a run is saved. */
  headingRef: Ref<HTMLHeadingElement>;
}

/** The runs kept on this page, the results of the one on show, and its comparison with another. */
export function ResultsSection({ announce, headingRef }: ResultsSectionProps): ReactElement {
  const store = useRunStore();
  const selected = selectedRunOf(store);

  return (
    <Section title="Results" headingRef={headingRef}>
      <RunList announce={announce} />
      {selected && <RunResults run={selected} />}
      {selected && <CompareRuns selected={selected} runs={store.runs} />}
    </Section>
  );
}
