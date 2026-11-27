import type { ReactElement } from 'react';
import { RESPONSIBLE_IN_LAB, RESPONSIBLE_OWN_USE } from './content';
import { ItemList } from './ItemList';
import { Section } from './Section';
import { useGuideStyles } from './styles';

export function ResponsibleUse(): ReactElement {
  const styles = useGuideStyles();
  return (
    <Section title="Responsible use">
      <div className={styles.columns}>
        <div className={styles.column}>
          <h3 className={styles.subhead}>In your own use</h3>
          <ItemList items={RESPONSIBLE_OWN_USE} />
        </div>
        <div className={styles.column}>
          <h3 className={styles.subhead}>In this lab</h3>
          <ItemList items={RESPONSIBLE_IN_LAB} />
        </div>
      </div>
    </Section>
  );
}
