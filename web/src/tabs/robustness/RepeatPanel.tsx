import type { ReactElement } from 'react';
import { PanelFrame, SettingsBlock } from './PanelFrame';
import type { PanelProps } from './PanelFrame';
import { NumberField } from './parts';
import { ResultsArea } from './ResultsArea';
import { RunBar } from './RunBar';
import { SpreadBody, SpreadDetails } from './SpreadView';
import { useRobustnessStyles } from './styles';
import { usePanelModel } from './usePanelModel';
import { SETTING_LIMITS } from './variants';

/** The noise floor: the same request sent several times, with nothing changed. */
export function RepeatPanel({ scenario, records }: PanelProps): ReactElement | null {
  const styles = useRobustnessStyles();
  const model = usePanelModel('repeat', scenario, records);
  if (model === null) return null;
  const { settings, planResult, signature, customised, running, change, reset } = model;
  const target = planResult.ok ? planResult.plan.target : null;

  return (
    <PanelFrame testId="repeat">
      <SettingsBlock customised={customised} locked={running} onReset={reset}>
        <div className={styles.fields}>
          <NumberField
            label="Orders"
            hint={`${SETTING_LIMITS.rows.min} to ${SETTING_LIMITS.rows.max}. Each one is sent once per run.`}
            value={settings.rows}
            min={SETTING_LIMITS.rows.min}
            max={SETTING_LIMITS.rows.max}
            disabled={running}
            onChange={(rows) => change({ rows })}
          />
          <NumberField
            label="Runs of each order"
            hint={`${SETTING_LIMITS.repeats.min} to ${SETTING_LIMITS.repeats.max}.`}
            value={settings.repeats}
            min={SETTING_LIMITS.repeats.min}
            max={SETTING_LIMITS.repeats.max}
            disabled={running}
            onChange={(repeats) => change({ repeats })}
          />
        </div>
        {target && (
          <p className={styles.note}>
            Question used: <span className={styles.mono}>{target.question}</span>, checked against
            the <span className={styles.mono}>{target.labelColumn}</span> column.
          </p>
        )}
      </SettingsBlock>
      <RunBar testId="repeat" scenario={scenario} planResult={planResult} signature={signature} />
      <ResultsArea
        testId="repeat"
        scenario={scenario}
        signature={signature}
        render={(analysis, view) => ({
          body: (
            <SpreadBody
              analysis={analysis}
              plan={view.entry.plan}
              openable={false}
              title="Orders with the largest range"
            />
          ),
          details: <SpreadDetails analysis={analysis} />,
        })}
      />
    </PanelFrame>
  );
}
