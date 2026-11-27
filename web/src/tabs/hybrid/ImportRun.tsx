import { useRef, useState, type ChangeEvent, type ReactElement } from 'react';
import { Button, MessageBar, MessageBarActions, MessageBarBody } from '@fluentui/react-components';
import { DismissRegular, ArrowUploadRegular } from '@fluentui/react-icons';
import { labError, type DatasetRecord, type EvalTask, type LabError } from '@shared/index';
import { importRun } from '../../eval/runStore';
import { ErrorNotice } from '../../ui/ErrorNotice';
import { describeImport, type ImportNote } from './hybridPlan';
import { chooseSource } from './hybridRun';
import { useHybridStyles } from './styles';

export interface ImportRunProps {
  /** The example being compared, to tell whether a file fits it. Null until the example has loaded. */
  task: EvalTask | null;
  /** The orders being compared. */
  chosen: readonly DatasetRecord[];
  announce(message: string): void;
  /** The button's name. */
  label?: string;
}

/**
 * Brings a saved run back from a file. A run that fits the orders being compared takes the place of its
 * side, so a chat-model run saved from a live session can be shown in Recorded mode.
 */
export function ImportRun({
  task,
  chosen,
  announce,
  label = 'Import a saved run',
}: ImportRunProps): ReactElement {
  const styles = useHybridStyles();
  const inputRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<LabError | null>(null);
  const [note, setNote] = useState<ImportNote | null>(null);

  async function readRun(file: File): Promise<void> {
    setNote(null);
    let text: string;
    try {
      text = await file.text();
    } catch {
      setError(
        labError('invalid_request', `The browser could not read "${file.name}".`, {
          hint: 'Check that the file is still where you saved it and try again.',
        }),
      );
      return;
    }
    const result = importRun(text);
    if (!result.ok) {
      setError(labError('invalid_request', result.message));
      return;
    }
    setError(null);
    const imported = describeImport(result.run, task, chosen);
    if (imported.side !== null)
      chooseSource(imported.side, { kind: 'saved', runId: result.run.id });
    setNote(imported);
    announce(imported.text);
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

  return (
    <div className={styles.stack}>
      <div className={styles.controls}>
        <Button
          icon={<ArrowUploadRegular />}
          disabledFocusable={reading}
          onClick={() => inputRef.current?.click()}
        >
          {label}
        </Button>
        <input
          ref={inputRef}
          type="file"
          hidden
          accept=".json,application/json"
          onChange={onChange}
        />
      </div>
      {error && (
        <ErrorNotice
          error={error}
          title="The run could not be imported"
          onDismiss={() => {
            setError(null);
          }}
        />
      )}
      {note && (
        <MessageBar intent={note.side === null ? 'warning' : 'success'} layout="multiline">
          <MessageBarBody>{note.text}</MessageBarBody>
          <MessageBarActions
            containerAction={
              <Button
                appearance="transparent"
                aria-label="Dismiss"
                icon={<DismissRegular />}
                onClick={() => {
                  setNote(null);
                }}
              />
            }
          />
        </MessageBar>
      )}
    </div>
  );
}
