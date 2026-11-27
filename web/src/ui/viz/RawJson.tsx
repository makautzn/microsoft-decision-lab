import { useId, useMemo, useState } from 'react';
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import { ChevronDownRegular, ChevronRightRegular } from '@fluentui/react-icons';
import { CopyButton } from '../CopyButton';
import { toJsonText } from './resultText';

/** Longest text drawn on screen; copying always takes the full text. */
const MAX_SHOWN = 100_000;

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalXS, minWidth: 0 },
  bar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: tokens.spacingHorizontalM,
  },
  pre: {
    margin: 0,
    maxHeight: '360px',
    overflow: 'auto',
    padding: tokens.spacingHorizontalM,
    borderRadius: tokens.borderRadiusMedium,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground3,
    color: tokens.colorNeutralForeground1,
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    whiteSpace: 'pre',
    tabSize: 2,
  },
  note: { margin: 0, fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
});

export interface RawJsonProps {
  value: unknown;
  /** What the copy button takes when that differs from what is shown, for example the request with its image data in full. */
  copyValue?: unknown;
  /** What the JSON is, for example "response". */
  noun?: string;
  defaultOpen?: boolean;
}

/** The JSON behind a result, collapsed by default, with a copy button. */
export function RawJson({
  value,
  copyValue,
  noun = 'response',
  defaultOpen = false,
}: RawJsonProps) {
  const styles = useStyles();
  const [open, setOpen] = useState(defaultOpen);
  const regionId = useId();
  const text = useMemo(() => toJsonText(value), [value]);
  const clipped = text.length > MAX_SHOWN;
  // The full text can be megabytes when images are inlined, so it is only built when someone copies it.
  const copy = copyValue === undefined ? text : () => toJsonText(copyValue);

  return (
    <div className={styles.root}>
      <div className={styles.bar}>
        <Button
          size="small"
          appearance="subtle"
          icon={open ? <ChevronDownRegular /> : <ChevronRightRegular />}
          aria-expanded={open}
          aria-controls={regionId}
          onClick={() => setOpen((current) => !current)}
        >
          {open ? `Hide ${noun} JSON` : `Show ${noun} JSON`}
        </Button>
        <CopyButton text={copy} label="Copy JSON" />
      </div>
      {open && (
        <>
          <pre id={regionId} className={styles.pre} tabIndex={0} aria-label={`${noun} JSON`}>
            {clipped ? text.slice(0, MAX_SHOWN) : text}
          </pre>
          {clipped && (
            <p className={styles.note}>
              Showing the first {MAX_SHOWN.toLocaleString('en-US')} characters. Copy JSON takes all
              of it.
            </p>
          )}
        </>
      )}
    </div>
  );
}
