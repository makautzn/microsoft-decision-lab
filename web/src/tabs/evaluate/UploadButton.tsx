import { useId, useRef, useState, type ChangeEvent, type ReactElement } from 'react';
import { Button } from '@fluentui/react-components';
import { ArrowUploadRegular } from '@fluentui/react-icons';
import { LAB_LIMITS, labError } from '@shared/index';
import { MAX_UPLOAD_BYTES, UPLOAD_ACCEPT, parseUpload } from '../../eval/ingest';
import { loadUpload, selectRunning, setDatasetError, useEvalSelector } from '../../eval/evalStore';
import { formatInteger, plural } from '../../format';
import { useEvaluateStyles } from './styles';

const MEGABYTE = 1024 * 1024;

export interface UploadButtonProps {
  announce: (message: string) => void;
}

/** Reads a file in the browser, and offers its columns for the person to give jobs to. The file is not sent anywhere. */
export function UploadButton({ announce }: UploadButtonProps): ReactElement {
  const shared = useEvaluateStyles();
  const inputRef = useRef<HTMLInputElement>(null);
  const helpId = useId();
  const running = useEvalSelector(selectRunning);
  const [reading, setReading] = useState(false);

  async function read(file: File): Promise<void> {
    if (file.size > MAX_UPLOAD_BYTES) {
      setDatasetError(
        labError(
          'invalid_request',
          `"${file.name}" is ${(file.size / MEGABYTE).toFixed(1)} MB, and the lab reads files up to ${MAX_UPLOAD_BYTES / MEGABYTE} MB.`,
          {
            hint: 'Save a sample of the rows to a smaller file and upload that.',
          },
        ),
      );
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      setDatasetError(
        labError('invalid_request', `The browser could not read "${file.name}".`, {
          hint: 'Check that the file is still where you saved it and try again.',
        }),
      );
      return;
    }
    const parsed = parseUpload(text, file.name);
    if (!parsed.ok) {
      setDatasetError(labError('invalid_request', parsed.message));
      return;
    }
    loadUpload(parsed.upload);
    announce(
      `Loaded ${file.name}: ${plural(parsed.upload.records.length, 'record')}. Check which column does what.`,
    );
  }

  function onChange(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    // Clearing the value lets the same file be chosen again after it was fixed.
    event.target.value = '';
    if (!file) return;
    setReading(true);
    void read(file).finally(() => {
      setReading(false);
    });
  }

  return (
    <div className={shared.tight}>
      <div className={shared.controls}>
        <Button
          icon={<ArrowUploadRegular />}
          disabledFocusable={running || reading}
          aria-describedby={helpId}
          onClick={() => {
            inputRef.current?.click();
          }}
        >
          Upload a file
        </Button>
        <input ref={inputRef} type="file" hidden accept={UPLOAD_ACCEPT} onChange={onChange} />
      </div>
      <p id={helpId} className={shared.note}>
        CSV, TSV, JSON or JSONL, up to {MAX_UPLOAD_BYTES / MEGABYTE} MB and{' '}
        {formatInteger(LAB_LIMITS.maxDatasetRows)} rows. The file is read in your browser. Its rows
        go to the model only when you run an evaluation.
      </p>
    </div>
  );
}
