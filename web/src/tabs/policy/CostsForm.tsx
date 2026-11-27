import type { ReactElement } from 'react';
import { ASSUMED_COSTS_CAVEAT, ILLUSTRATIVE_CAVEAT } from './defaults';
import { NumberField } from './NumberField';
import { costsAreIllustrative } from './policyModel';
import { usePolicyStore } from './policyStore';
import { Section } from './Section';
import { usePolicyStyles } from './styles';

/** The four numbers that make a threshold a business decision. */
export function CostsForm(): ReactElement {
  const styles = usePolicyStyles();
  const { values } = usePolicyStore();
  return (
    <Section title="What each outcome costs">
      <p className={styles.prose}>
        The best threshold depends on what a mistake costs you, not on the model alone. Enter what
        each outcome costs in your business.
      </p>
      <div className={styles.numberFields}>
        <NumberField
          className={styles.numberCell}
          name="missedFraud"
          label="Cost of one missed fraud (US dollars)"
          before="$"
          hint="A fraudulent order that ships, or one a reviewer fails to catch."
        />
        <NumberField
          className={styles.numberCell}
          name="reviewCase"
          label="Cost of one manual review (US dollars)"
          before="$"
          hint="The time a person spends on one order."
        />
        <NumberField
          className={styles.numberCell}
          name="falseHold"
          label="Cost of holding one legitimate order (US dollars)"
          before="$"
          hint="A good order that waits for a person to verify it."
        />
        <NumberField
          className={styles.numberCell}
          name="reviewerRecall"
          label="Reviewer recall (percent)"
          after="%"
          hint="The share of fraud in the review queue that the person catches."
        />
      </div>
      <p className={styles.note}>
        {costsAreIllustrative(values) ? ILLUSTRATIVE_CAVEAT : ASSUMED_COSTS_CAVEAT}
      </p>
    </Section>
  );
}
