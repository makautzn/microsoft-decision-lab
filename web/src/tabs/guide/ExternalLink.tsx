import type { ReactElement, ReactNode } from 'react';
import { Link } from '@fluentui/react-components';
import { useGuideStyles } from './styles';

/** A link to another site. It opens in a new tab and says so to a screen reader. */
export function ExternalLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}): ReactElement {
  const styles = useGuideStyles();
  return (
    <Link href={href} target="_blank" rel="noreferrer noopener">
      {children}
      <span className={styles.srOnly}> (opens in a new tab)</span>
    </Link>
  );
}
