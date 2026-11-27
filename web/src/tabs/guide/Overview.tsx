import type { ReactElement } from 'react';
import { INTRO, WHAT_IT_DOES, WHAT_IT_IS_NOT } from './content';
import { Inline } from './Inline';
import { ItemList } from './ItemList';
import { Section } from './Section';
import { useGuideStyles } from './styles';

export function Overview(): ReactElement {
  const styles = useGuideStyles();
  return (
    <Section title="What Decision is, and what it is not">
      {INTRO.map((paragraph) => (
        <p key={paragraph} className={styles.prose}>
          <Inline text={paragraph} />
        </p>
      ))}
      <div className={styles.columns}>
        <div className={styles.column}>
          <h3 className={styles.subhead}>How it works</h3>
          <ItemList items={WHAT_IT_DOES} />
        </div>
        <div className={styles.column}>
          <h3 className={styles.subhead}>What it is not</h3>
          <ItemList items={WHAT_IT_IS_NOT} />
        </div>
      </div>
    </Section>
  );
}
