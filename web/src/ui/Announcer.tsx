import { useCallback, useState, type ReactElement } from 'react';
import { makeStyles } from '@fluentui/react-components';
import { visuallyHidden } from './visuallyHidden';

const useStyles = makeStyles({
  region: visuallyHidden,
});

export interface Announcer {
  /** Render this once, anywhere on the page. It is not visible. */
  region: ReactElement;
  /** Has a screen reader say the message. Saying the same message again is announced again. */
  announce: (message: string) => void;
}

export function useAnnouncer(): Announcer {
  const styles = useStyles();
  const [message, setMessage] = useState({ text: '', count: 0 });
  const announce = useCallback((text: string) => {
    setMessage((previous) => ({ text, count: previous.count + 1 }));
  }, []);
  // A new key replaces the node, which is what makes a repeated message read out again.
  const region = (
    <div className={styles.region} role="status" aria-live="polite" aria-atomic="true">
      <span key={message.count}>{message.text}</span>
    </div>
  );
  return { region, announce };
}
