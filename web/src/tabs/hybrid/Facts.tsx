import { Fragment, type ReactElement, type ReactNode } from 'react';
import { mergeClasses } from '@fluentui/react-components';
import { useHybridStyles } from './styles';

export interface Fact {
  term: string;
  value: ReactNode;
  /** Figures use tabular digits. */
  numeric?: boolean;
}

/** Names and their values, as a description list. */
export function Facts({ facts }: { facts: readonly Fact[] }): ReactElement {
  const styles = useHybridStyles();
  return (
    <dl className={styles.facts}>
      {facts.map((fact) => (
        <Fragment key={fact.term}>
          <dt className={styles.factTerm}>{fact.term}</dt>
          <dd
            className={
              fact.numeric === true ? mergeClasses(styles.factValue, 'num') : styles.factValue
            }
          >
            {fact.value}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}
