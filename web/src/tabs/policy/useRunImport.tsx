import { useCallback, useRef, useState } from 'react';
import type { ChangeEvent, ReactElement } from 'react';
import {
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { importRun } from '../../eval/runStore';
import { useAnnounce } from './announce';

const useStyles = makeStyles({
  bar: { marginTop: tokens.spacingVerticalS, maxWidth: '70ch' },
});

export const FILE_UNREADABLE =
  'The file could not be read. Choose a .json file that you saved from the Evaluate tab.';

export interface RunImport {
  /** Opens the file picker. */
  choose: () => void;
  /** The hidden file input. Render it once, next to the button that calls `choose`. */
  input: ReactElement;
  /** Why the last import failed. An alert region that is always mounted, so a failure is spoken when it appears. */
  notice: ReactElement;
}

/** Reads a saved run from a .json file into the run store. A bad file is explained in words and nothing is added. */
export function useRunImport(): RunImport {
  const styles = useStyles();
  const announce = useAnnounce();
  const fileRef = useRef<HTMLInputElement>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const choose = useCallback(() => {
    fileRef.current?.click();
  }, []);

  const read = useCallback(
    async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
      const input = event.currentTarget;
      const file = input.files?.[0];
      // Clearing the value lets the same file be chosen again after a failure.
      input.value = '';
      if (!file) return;
      let text: string;
      try {
        text = await file.text();
      } catch {
        setFailure(FILE_UNREADABLE);
        return;
      }
      const result = importRun(text);
      if (result.ok) {
        setFailure(null);
        announce(`Imported ${result.run.label}.`);
      } else {
        setFailure(result.message);
      }
    },
    [announce],
  );

  return {
    choose,
    input: (
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        hidden
        tabIndex={-1}
        aria-label="Saved run file"
        onChange={(event) => {
          void read(event);
        }}
      />
    ),
    notice: (
      <div role="alert">
        {failure !== null && (
          <MessageBar intent="error" layout="multiline" className={styles.bar}>
            <MessageBarBody>
              <MessageBarTitle>The run was not imported</MessageBarTitle>
              {failure}
            </MessageBarBody>
          </MessageBar>
        )}
      </div>
    ),
  };
}
