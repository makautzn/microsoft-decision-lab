import type { ReactElement } from 'react';
import { Button, useId } from '@fluentui/react-components';
import { upperFirst, type Noun } from '../../eval/results/text';
import { useAnnounce } from './announce';
import { NumberField } from './NumberField';
import {
  bandsText,
  capacityApplicationNote,
  type CapacityApplication,
  type CapacityView,
} from './policyModel';
import { setBands } from './policyStore';
import { Section } from './Section';
import { usePolicyStyles } from './styles';
import { capacityStatements, type CapacitySummary } from './summary';

export interface CapacityPanelProps {
  summary: CapacitySummary | null;
  view: CapacityView | null;
  application: CapacityApplication | null;
  noun: Noun;
  /** What the figures rest on, in words. */
  basis: string;
}

/** How many orders a person can review in a day, what that implies for the threshold, and how it compares with the cheapest bands. */
export function CapacityPanel({
  summary,
  view,
  application,
  noun,
  basis,
}: CapacityPanelProps): ReactElement {
  const styles = usePolicyStyles();
  const announce = useAnnounce();
  const reasonId = useId('policy-capacity-reason');
  const note = application && view ? capacityApplicationNote(application, view, noun) : null;
  const blocked = application !== null && application.kind === 'unavailable';
  return (
    <Section title="Review capacity">
      <p className={styles.prose}>
        A person can only look at so many orders a day. Enter your volume and what your team can
        review, and the page works out how far down the riskiest {noun.many} that reaches.
      </p>
      <div className={styles.numberFields}>
        <NumberField
          className={styles.numberCell}
          name="ordersPerDay"
          label={`${upperFirst(noun.many)} per day`}
          inputMode="numeric"
          hint="Whole number, 1 or more."
        />
        <NumberField
          className={styles.numberCell}
          name="reviewsPerDay"
          label={`${upperFirst(noun.many)} a person can review per day`}
          inputMode="numeric"
          hint="Whole number, 0 or more."
        />
      </div>
      {summary && (
        <ul className={styles.list}>
          {capacityStatements(summary, noun).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <p className={styles.note}>{basis}</p>
      {application && (
        <div className={styles.stack}>
          <div className={styles.controls}>
            <Button
              disabledFocusable={blocked}
              aria-describedby={blocked ? reasonId : undefined}
              onClick={() => {
                if (application.kind !== 'ready') return;
                setBands(application.policy);
                announce(`Capacity applied as the review band: ${bandsText(application.policy)}.`);
              }}
            >
              Use capacity as the review band
            </Button>
          </div>
          {application.kind === 'unavailable' && (
            <p id={reasonId} className={styles.note}>
              {application.reason}
            </p>
          )}
          {note !== null && <p className={styles.note}>{note}</p>}
        </div>
      )}
    </Section>
  );
}
