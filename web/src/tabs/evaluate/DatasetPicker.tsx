import { useId, type ReactElement } from 'react';
import {
  MessageBar,
  MessageBarBody,
  Radio,
  RadioGroup,
  Spinner,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { DATASET_TRACKS, TRACK_LABELS, type DatasetManifest } from '@shared/index';
import {
  getEvalState,
  loadCatalog,
  openDataset,
  selectRunning,
  setDatasetError,
  useEvalSelector,
} from '../../eval/evalStore';
import { plural } from '../../format';
import { useSession } from '../../shell/SessionContext';
import { ErrorNotice } from '../../ui/ErrorNotice';
import { useEvaluateStyles } from './styles';

const useStyles = makeStyles({
  option: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXXS,
    minWidth: 0,
  },
  title: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: tokens.spacingHorizontalS,
    fontWeight: tokens.fontWeightSemibold,
    overflowWrap: 'anywhere',
  },
  count: {
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightRegular,
    fontVariantNumeric: 'tabular-nums',
  },
  description: {
    maxWidth: '68ch',
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    fontWeight: tokens.fontWeightRegular,
    overflowWrap: 'anywhere',
  },
  warnings: { margin: 0, paddingLeft: tokens.spacingHorizontalXL },
});

function DatasetOption({ dataset }: { dataset: DatasetManifest }): ReactElement {
  const styles = useStyles();
  return (
    <span className={styles.option}>
      <span className={styles.title}>
        {dataset.title}
        <span className={styles.count}>{plural(dataset.recordCount, 'record')}</span>
      </span>
      <span className={styles.description}>{dataset.description}</span>
    </span>
  );
}

interface TrackGroupProps {
  title: string;
  datasets: readonly DatasetManifest[];
  value: string;
  disabled: boolean;
  onPick: (id: string) => void;
}

function TrackGroup({ title, datasets, value, disabled, onPick }: TrackGroupProps): ReactElement {
  const shared = useEvaluateStyles();
  const headingId = useId();
  return (
    <div className={shared.tight}>
      <h3 id={headingId} className={shared.subhead}>
        {title}
      </h3>
      <RadioGroup
        aria-labelledby={headingId}
        value={value}
        disabled={disabled}
        onChange={(_event, data) => {
          onPick(data.value);
        }}
      >
        {datasets.map((dataset) => (
          <Radio key={dataset.id} value={dataset.id} label={<DatasetOption dataset={dataset} />} />
        ))}
      </RadioGroup>
    </div>
  );
}

/** Groups datasets by track, in the order the tracks are defined. A track the lab does not know comes last. */
function groupByTrack(
  datasets: readonly DatasetManifest[],
): Array<{ track: string; title: string; datasets: DatasetManifest[] }> {
  const known = DATASET_TRACKS.map((track) => ({
    track: String(track),
    title: TRACK_LABELS[track],
    datasets: datasets.filter((d) => d.track === track),
  }));
  const other = datasets.filter(
    (dataset) => !DATASET_TRACKS.some((track) => track === dataset.track),
  );
  const groups = known.filter((group) => group.datasets.length > 0);
  return other.length > 0
    ? [...groups, { track: 'other', title: 'Other datasets', datasets: other }]
    : groups;
}

export interface DatasetPickerProps {
  announce: (message: string) => void;
}

/** The datasets the server holds, one choice at a time. */
export function DatasetPicker({ announce }: DatasetPickerProps): ReactElement {
  const styles = useStyles();
  const shared = useEvaluateStyles();
  const { client } = useSession();
  const catalog = useEvalSelector((state) => state.catalog);
  const loading = useEvalSelector((state) => state.loading);
  const loadedId = useEvalSelector((state) =>
    state.dataset?.source === 'builtin' ? state.dataset.manifest.id : '',
  );
  const running = useEvalSelector(selectRunning);
  const choosing = loading?.kind === 'dataset' ? loading.id : loadedId;

  function pick(id: string): void {
    void openDataset(client, id).then((result) => {
      if (result.ok) {
        const dataset = getEvalState().dataset;
        if (dataset)
          announce(
            `Loaded ${dataset.manifest.title}: ${plural(dataset.records.length, 'record')}.`,
          );
      } else if (result.error.code !== 'cancelled') {
        setDatasetError(result.error);
      }
    });
  }

  if (catalog.status === 'failed') {
    return (
      <ErrorNotice
        error={catalog.error}
        title="The datasets could not be listed"
        onRetry={() => {
          void loadCatalog(client);
        }}
      />
    );
  }
  if (catalog.status !== 'ready') {
    return (
      <div role="status">
        <Spinner size="tiny" labelPosition="after" label="Loading the datasets" />
      </div>
    );
  }

  const { datasets, warnings } = catalog.catalog;
  return (
    <div className={shared.stack}>
      {datasets.length === 0 ? (
        <p className={shared.prose}>The lab has no built-in datasets. Upload a file to continue.</p>
      ) : (
        groupByTrack(datasets).map((group) => (
          <TrackGroup
            key={group.track}
            title={group.title}
            datasets={group.datasets}
            value={choosing}
            disabled={running}
            onPick={pick}
          />
        ))
      )}
      {warnings.length > 0 && (
        <MessageBar intent="warning" layout="multiline">
          <MessageBarBody>
            Some dataset files could not be read and are not listed.
            <ul className={styles.warnings}>
              {warnings.map((warning) => (
                <li key={`${warning.file}:${warning.message}`}>
                  {warning.file}: {warning.message}
                </li>
              ))}
            </ul>
          </MessageBarBody>
        </MessageBar>
      )}
      {loading?.kind === 'dataset' && (
        <div role="status">
          <Spinner size="tiny" labelPosition="after" label="Loading the dataset" />
        </div>
      )}
    </div>
  );
}
