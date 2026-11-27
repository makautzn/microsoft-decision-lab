import type { ReactElement } from 'react';
import { Button } from '@fluentui/react-components';
import { ArrowUploadRegular } from '@fluentui/react-icons';
import { useShell } from '../../shell/ShellContext';
import { EVALUATE_SCENARIO } from './defaults';
import { usePolicyStyles } from './styles';
import { useRunImport } from './useRunImport';

/** Shown when no run exists yet: one sentence, and two ways to get one. */
export function EmptyState(): ReactElement {
  const styles = usePolicyStyles();
  const { navigate } = useShell();
  const runImport = useRunImport();
  return (
    <div className={styles.stack}>
      <p className={styles.prose}>
        Policy needs a finished evaluation run: run one in Evaluate, or import a run you saved
        earlier.
      </p>
      <div>
        <div className={styles.controls}>
          <Button
            appearance="primary"
            onClick={() => {
              navigate('evaluate', { scenario: EVALUATE_SCENARIO });
            }}
          >
            Open Evaluate
          </Button>
          <Button icon={<ArrowUploadRegular />} onClick={runImport.choose}>
            Import a saved run
          </Button>
          {runImport.input}
        </div>
        {runImport.notice}
      </div>
    </div>
  );
}
