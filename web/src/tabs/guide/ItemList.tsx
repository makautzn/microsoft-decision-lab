import type { ReactElement } from 'react';
import type { ContentItem } from './content';
import { ExternalLink } from './ExternalLink';
import { Inline } from './Inline';
import { useGuideStyles } from './styles';

/** A bulleted list of short statements. An item can end with a link to another site. */
export function ItemList({ items }: { items: readonly ContentItem[] }): ReactElement {
  const styles = useGuideStyles();
  return (
    <ul className={styles.bullets}>
      {items.map((item) => (
        <li key={item.text}>
          <Inline text={item.text} />
          {item.ref ? (
            <>
              {' '}
              <ExternalLink href={item.ref.href}>{item.ref.label}</ExternalLink>.
            </>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
