import type { ReactElement } from 'react';
import { Button } from '@fluentui/react-components';
import { ArrowSyncRegular } from '@fluentui/react-icons';
import {
  openScenario,
  selectRunning,
  setDatasetError,
  useEvalSelector,
} from '../../eval/evalStore';
import { useSession } from '../../shell/SessionContext';
import { ErrorNotice } from '../../ui/ErrorNotice';
import { DatasetDetails } from './DatasetDetails';
import { DatasetPicker } from './DatasetPicker';
import { Section } from './Section';
import { useEvaluateStyles } from './styles';
import { UploadButton } from './UploadButton';
import { UploadMapping } from './UploadMapping';

export interface DatasetSectionProps {
  announce: (message: string) => void;
}

/** The first step: the labelled records the model is run over. */
export function DatasetSection({ announce }: DatasetSectionProps): ReactElement {
  const shared = useEvaluateStyles();
  const { client } = useSession();
  const datasetError = useEvalSelector((state) => state.datasetError);
  const loadedScenario = useEvalSelector((state) => state.loadedScenario);
  const running = useEvalSelector(selectRunning);

  function reload(id: string, title: string): void {
    void openScenario(client, id).then((result) => {
      if (result.ok) announce(`Loaded the example “${title}” again.`);
      else if (result.error.code !== 'cancelled') setDatasetError(result.error);
    });
  }

  return (
    <Section title="Dataset">
      <p className={shared.prose}>
        Each record has fields the model reads and a correct answer the lab compares its answers
        with. Pick one of the datasets, or upload a file of your own. Choosing another dataset keeps
        your questions and starts the rest of this page over.
      </p>
      {loadedScenario && (
        <div className={shared.controls}>
          <p className={shared.note}>
            Loaded from the example “{loadedScenario.title}”. You can change anything on this page.
          </p>
          <Button
            size="small"
            appearance="subtle"
            icon={<ArrowSyncRegular />}
            disabledFocusable={running}
            onClick={() => {
              reload(loadedScenario.id, loadedScenario.title);
            }}
          >
            Reload this example
          </Button>
        </div>
      )}
      {running && (
        <p className={shared.note}>
          A run is in progress. Cancel it to choose another dataset or file.
        </p>
      )}
      <DatasetPicker announce={announce} />
      <UploadButton announce={announce} />
      {datasetError && (
        <ErrorNotice
          error={datasetError}
          title={datasetError.code === 'invalid_request' ? 'The file could not be used' : undefined}
          onDismiss={() => {
            setDatasetError(null);
          }}
        />
      )}
      <UploadMapping />
      <DatasetDetails />
    </Section>
  );
}
