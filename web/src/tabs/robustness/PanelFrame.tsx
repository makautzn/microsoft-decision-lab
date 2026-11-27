import { Button } from '@fluentui/react-components';
import type { ReactElement, ReactNode } from 'react';
import type { DatasetRecord, Scenario } from '@shared/index';
import { TEST_TEXT } from './findings';
import { Block } from './parts';
import { useRobustnessStyles } from './styles';
import { TEST_INFO } from './variants';
import type { RobustnessTestId } from './variants';

/** What every test panel gets: the scenario and the rows of its data set. */
export interface PanelProps {
  scenario: Scenario;
  records: readonly DatasetRecord[];
}

/** The heading of a test and the two or three sentences that say what it checks. */
export function PanelFrame({
  testId,
  children,
}: {
  testId: RobustnessTestId;
  children: ReactNode;
}): ReactElement {
  const styles = useRobustnessStyles();
  return (
    <div className={styles.panel}>
      <div className={styles.group}>
        <h2 className={styles.h2}>{TEST_INFO[testId].title}</h2>
        <p className={styles.prose}>{TEST_TEXT[testId].checks}</p>
      </div>
      {children}
    </div>
  );
}

export interface SettingsBlockProps {
  /** The labelled fields of the test. */
  children: ReactNode;
  customised: boolean;
  /** A run of this test is going on. */
  locked: boolean;
  onReset: () => void;
  /** Content under the fields, such as a table of what the settings select. */
  after?: ReactNode;
}

/** The labelled settings of a test, with a way back to the defaults once something was changed. */
export function SettingsBlock({
  children,
  customised,
  locked,
  onReset,
  after,
}: SettingsBlockProps): ReactElement {
  const styles = useRobustnessStyles();
  return (
    <Block title="Settings">
      {children}
      {after}
      {customised && (
        <div className={styles.controls}>
          <Button appearance="subtle" size="small" disabled={locked} onClick={onReset}>
            Reset settings to defaults
          </Button>
        </div>
      )}
    </Block>
  );
}
