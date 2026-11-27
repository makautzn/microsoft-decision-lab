import type { ReactElement } from 'react';
import { Button, Slider, mergeClasses } from '@fluentui/react-components';
import type { OptimizedBands } from '@shared/index';
import { useAnnounce } from './announce';
import { Callout } from './Callout';
import { NO_AUTO_REJECT } from './defaults';
import {
  describeValue,
  positionToThreshold,
  thresholdToPosition,
  THRESHOLD_SLIDER_MAX,
  type FieldName,
} from './fields';
import { NumberField } from './NumberField';
import { bandsText, type BandNotice } from './policyModel';
import { setBands, setFieldValue, usePolicyStore } from './policyStore';
import { Section } from './Section';
import { usePolicyStyles } from './styles';

type ThresholdName = Extract<FieldName, 'reviewFrom' | 'holdFrom'>;

interface ThresholdControlProps {
  name: ThresholdName;
  label: string;
  hint: string;
}

/** One threshold as a typed number and a slider. The two stay in step; neither ever moves the other threshold. */
function ThresholdControl({ name, label, hint }: ThresholdControlProps): ReactElement {
  const styles = usePolicyStyles();
  const { values } = usePolicyStore();
  const value = values[name];
  const text = describeValue(name, value);
  return (
    <div className={styles.stack}>
      <NumberField
        name={name}
        label={`${label} (model score, percent)`}
        after={value > 1 ? undefined : '%'}
        hint={hint}
      />
      <div className={styles.sliderRow}>
        <Slider
          min={0}
          max={THRESHOLD_SLIDER_MAX}
          step={1}
          value={thresholdToPosition(value)}
          aria-label={`${label}, slider`}
          aria-valuetext={text}
          onChange={(_event, data) => {
            setFieldValue(name, positionToThreshold(data.value));
          }}
        />
        <span className={mergeClasses(styles.readout, 'num')}>{text}</span>
      </div>
    </div>
  );
}

export interface BandsPanelProps {
  cheapest: OptimizedBands | null;
  notice: BandNotice;
}

/** The two thresholds that split orders into approve, review and hold. */
export function BandsPanel({ cheapest, notice }: BandsPanelProps): ReactElement {
  const styles = usePolicyStyles();
  const announce = useAnnounce();
  return (
    <Section title="Approve, review and hold">
      <p className={styles.prose}>
        Orders that score below Review from are approved (let it through). From Review from up, a
        person looks at the order. From Hold from up, the shipment pauses until a person verifies
        it.
      </p>
      <ThresholdControl
        name="reviewFrom"
        label="Review from"
        hint="Orders at or above this score go to a person. Type 0 to 100, or Off."
      />
      <ThresholdControl
        name="holdFrom"
        label="Hold from"
        hint="Orders at or above this score are held. Type 0 to 100, or Off."
      />
      {notice.message !== null && (
        <Callout
          intent={
            notice.kind === 'hold-off' || notice.kind === 'cheapest-no-review' ? 'info' : 'warning'
          }
        >
          {notice.message}
        </Callout>
      )}
      <div className={styles.stack}>
        <div className={styles.controls}>
          <Button
            appearance="primary"
            disabled={cheapest === null}
            onClick={() => {
              if (!cheapest) return;
              setBands(cheapest.policy);
              announce(`Cheapest bands applied: ${bandsText(cheapest.policy)}.`);
            }}
          >
            Use the cheapest bands
          </Button>
        </div>
        {cheapest && (
          <p className={styles.note}>
            Cheapest at these costs and this fraud share: {bandsText(cheapest.policy)}.
          </p>
        )}
      </div>
      <Callout intent="info">{NO_AUTO_REJECT}</Callout>
    </Section>
  );
}
