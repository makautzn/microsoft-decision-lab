import { useRef, useState, type ChangeEvent, type ReactElement } from 'react';
import {
  Badge,
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  DialogTrigger,
  makeStyles,
  mergeClasses,
  tokens,
} from '@fluentui/react-components';
import { ArrowDownloadRegular, ArrowUploadRegular, DeleteRegular } from '@fluentui/react-icons';
import { labError, type LabError, type SavedRun } from '@shared/index';
import {
  MAX_STORED_RUNS,
  clearRuns,
  exportRun,
  importRun,
  removeRun,
  selectRun,
  useRunStore,
} from '../../eval/runStore';
import { formatDateTime, plural } from '../../format';
import { ErrorNotice } from '../../ui/ErrorNotice';
import { downloadText } from './download';
import { modeName } from './runText';
import { useEvaluateStyles } from './styles';

const useStyles = makeStyles({
  heading: { ':focus': { outlineStyle: 'none' } },
  row: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: tokens.spacingHorizontalL,
    rowGap: tokens.spacingVerticalXS,
    paddingTop: tokens.spacingVerticalS,
    paddingBottom: tokens.spacingVerticalS,
    paddingLeft: tokens.spacingHorizontalS,
    paddingRight: tokens.spacingHorizontalS,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  current: { backgroundColor: tokens.colorNeutralBackground1Selected },
  text: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXXS,
    flex: '1 1 16rem',
    minWidth: 0,
  },
  name: {
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
    overflowWrap: 'anywhere',
  },
  meta: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: tokens.spacingHorizontalM,
    rowGap: tokens.spacingVerticalXXS,
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    fontVariantNumeric: 'tabular-nums',
  },
  actions: { display: 'flex', flexWrap: 'wrap', columnGap: tokens.spacingHorizontalXS },
});

export interface RunListProps {
  announce: (message: string) => void;
}

/** The runs kept in memory, one to choose, save or remove, and the way to bring a saved run back. */
export function RunList({ announce }: RunListProps): ReactElement {
  const shared = useEvaluateStyles();
  const styles = useStyles();
  const { runs, selectedId } = useRunStore();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [importError, setImportError] = useState<LabError | null>(null);
  const [reading, setReading] = useState(false);

  async function readRun(file: File): Promise<void> {
    let text: string;
    try {
      text = await file.text();
    } catch {
      setImportError(
        labError('invalid_request', `The browser could not read "${file.name}".`, {
          hint: 'Check that the file is still where you saved it and try again.',
        }),
      );
      return;
    }
    const result = importRun(text);
    if (result.ok) {
      setImportError(null);
      announce(`Imported the run "${result.run.label}".`);
    } else {
      setImportError(labError('invalid_request', result.message));
    }
  }

  function onChange(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    // Clearing the value lets the same file be chosen again.
    event.target.value = '';
    if (!file) return;
    setReading(true);
    void readRun(file).finally(() => {
      setReading(false);
    });
  }

  function save(run: SavedRun): void {
    const file = exportRun(run.id);
    if (!file) return;
    downloadText(file.fileName, file.text);
    announce(`Saved the run "${run.label}" as ${file.fileName}.`);
  }

  // The button that was pressed is gone once its run is, so focus goes to the heading of the list.
  function remove(run: SavedRun): void {
    removeRun(run.id);
    announce(`Removed the run "${run.label}".`);
    headingRef.current?.focus();
  }

  function removeAll(): void {
    clearRuns();
    setConfirming(false);
    announce('Removed all runs.');
    headingRef.current?.focus();
  }

  return (
    <div className={shared.stack}>
      <h3 ref={headingRef} tabIndex={-1} className={mergeClasses(shared.subhead, styles.heading)}>
        Saved runs ({runs.length})
      </h3>
      <p className={shared.note}>
        The {MAX_STORED_RUNS} most recent runs are kept while this page is open. Nothing is stored
        in your browser, so save a run to a file to keep it.
      </p>
      {runs.length === 0 ? (
        <p className={shared.prose}>
          No runs yet. Run an evaluation above, or import a run you saved earlier.
        </p>
      ) : (
        <ul className={shared.list}>
          {runs.map((run) => {
            const current = run.id === selectedId;
            return (
              <li key={run.id} className={mergeClasses(styles.row, current && styles.current)}>
                <div className={styles.text}>
                  <span className={styles.name}>{run.label}</span>
                  <span className={styles.meta}>
                    <Badge appearance="outline" color="informative" size="small">
                      {modeName(run.mode)}
                    </Badge>
                    <span>{plural(run.rows.length, 'row')}</span>
                    <span>{formatDateTime(run.createdAt)}</span>
                  </span>
                </div>
                <div className={styles.actions}>
                  <Button
                    size="small"
                    appearance="subtle"
                    disabledFocusable={current}
                    aria-label={`${current ? 'Showing' : 'Show'} results for “${run.label}”`}
                    onClick={() => {
                      selectRun(run.id);
                    }}
                  >
                    {current ? 'Showing' : 'Show'}
                  </Button>
                  <Button
                    size="small"
                    appearance="subtle"
                    icon={<ArrowDownloadRegular />}
                    aria-label={`Save run “${run.label}” to a file`}
                    onClick={() => {
                      save(run);
                    }}
                  >
                    Save run
                  </Button>
                  <Button
                    size="small"
                    appearance="subtle"
                    icon={<DeleteRegular />}
                    aria-label={`Remove run “${run.label}”`}
                    onClick={() => {
                      remove(run);
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className={shared.controls}>
        <Button
          icon={<ArrowUploadRegular />}
          disabledFocusable={reading}
          onClick={() => {
            inputRef.current?.click();
          }}
        >
          Import a run
        </Button>
        <input
          ref={inputRef}
          type="file"
          hidden
          accept=".json,application/json"
          onChange={onChange}
        />
        {runs.length > 1 && (
          <Dialog
            modalType="modal"
            open={confirming}
            onOpenChange={(_event, data) => {
              setConfirming(data.open);
            }}
          >
            <DialogTrigger disableButtonEnhancement>
              <Button icon={<DeleteRegular />}>Remove all runs</Button>
            </DialogTrigger>
            <DialogSurface>
              <DialogBody>
                <DialogTitle>Remove all runs?</DialogTitle>
                <DialogContent>
                  <p className={shared.prose}>
                    {plural(runs.length, 'run')} will be removed from this page. Runs you saved to a
                    file are not affected.
                  </p>
                </DialogContent>
                <DialogActions>
                  <DialogTrigger disableButtonEnhancement>
                    <Button appearance="secondary">Keep the runs</Button>
                  </DialogTrigger>
                  <Button appearance="primary" onClick={removeAll}>
                    Remove all runs
                  </Button>
                </DialogActions>
              </DialogBody>
            </DialogSurface>
          </Dialog>
        )}
      </div>
      {importError && (
        <ErrorNotice
          title="The run could not be imported"
          error={importError}
          onDismiss={() => {
            setImportError(null);
          }}
        />
      )}
    </div>
  );
}
