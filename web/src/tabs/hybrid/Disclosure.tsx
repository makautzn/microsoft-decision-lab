import { useId, useState, type ReactElement, type ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import { ChevronDownRegular, ChevronRightRegular } from '@fluentui/react-icons';
import { useHybridStyles } from './styles';

export interface DisclosureProps {
  /** The button's name. It stays the same when the content opens; the chevron and the expanded state show which it is. */
  label: string;
  /** The content is built only while it is open. */
  children: ReactNode;
}

/** Content that starts hidden. A button names it, and it is not built until it is asked for. */
export function Disclosure({ label, children }: DisclosureProps): ReactElement {
  const styles = useHybridStyles();
  const contentId = useId();
  const [open, setOpen] = useState(false);

  return (
    <div className={styles.disclosure}>
      <Button
        className={styles.disclosureButton}
        appearance="subtle"
        icon={open ? <ChevronDownRegular /> : <ChevronRightRegular />}
        aria-expanded={open}
        {...(open ? { 'aria-controls': contentId } : {})}
        onClick={() => {
          setOpen((current) => !current);
        }}
      >
        {label}
      </Button>
      {open && (
        <div id={contentId} className={styles.stack}>
          {children}
        </div>
      )}
    </div>
  );
}
