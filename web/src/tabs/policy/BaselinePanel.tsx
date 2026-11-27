import type { ReactElement } from 'react';
import type { CurrentScoreWords } from './baseline';
import { Section } from './Section';
import { usePolicyStyles } from './styles';

export interface BaselinePanelProps {
  words: CurrentScoreWords;
}

/** The model next to the score the dataset already carries, at the same review share. */
export function BaselinePanel({ words }: BaselinePanelProps): ReactElement {
  const styles = usePolicyStyles();
  return (
    <Section title="Compared with your current score">
      <p className={styles.prose}>
        This puts the model next to the score your records already carry, so you can see what the
        model adds at the same review effort.
      </p>
      <p className={styles.note}>{words.basis}</p>
      <ul className={styles.list}>
        {words.recall !== null && <li>{words.recall}</li>}
        {words.cost !== null && <li>{words.cost}</li>}
      </ul>
      <p className={styles.note}>{words.notes.join(' ')}</p>
    </Section>
  );
}
