import { useEffect, useRef, useState } from 'react';
import { Button, makeStyles, type ButtonProps } from '@fluentui/react-components';
import { CheckmarkRegular, CopyRegular } from '@fluentui/react-icons';
import { copyText } from './clipboard';

const useStyles = makeStyles({
  live: {
    position: 'absolute',
    width: '1px',
    height: '1px',
    overflow: 'hidden',
    clipPath: 'inset(50%)',
    whiteSpace: 'nowrap',
  },
});

export interface CopyButtonProps {
  /** The text to copy, or a function that produces it when the button is pressed. */
  text: string | (() => string);
  label?: string;
  size?: ButtonProps['size'];
  appearance?: ButtonProps['appearance'];
}

type CopyState = 'idle' | 'copied' | 'failed';

export function CopyButton({
  text,
  label = 'Copy',
  size = 'small',
  appearance = 'subtle',
}: CopyButtonProps) {
  const styles = useStyles();
  const [state, setState] = useState<CopyState>('idle');
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy() {
    const ok = await copyText(typeof text === 'function' ? text() : text);
    setState(ok ? 'copied' : 'failed');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('idle'), 2000);
  }

  const shown = state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : label;
  return (
    <>
      <Button
        size={size}
        appearance={appearance}
        icon={state === 'copied' ? <CheckmarkRegular /> : <CopyRegular />}
        onClick={() => void copy()}
      >
        {shown}
      </Button>
      <span className={styles.live} role="status">
        {state === 'copied'
          ? 'Copied to the clipboard.'
          : state === 'failed'
            ? 'Could not copy. Select the text and copy it manually.'
            : ''}
      </span>
    </>
  );
}
