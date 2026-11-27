import type { ReactElement } from 'react';
import { Button, Slider, mergeClasses } from '@fluentui/react-components';
import { type Noun, countOf } from '../../eval/results/text';
import { formatInteger } from '../../format';
import { useAnnounce } from './announce';
import { DEFAULT_BASE_RATE } from './defaults';
import {
  clampBaseRate,
  describeValue,
  formatField,
  positionToRate,
  rateToPosition,
  RATE_SLIDER_MAX,
} from './fields';
import { NumberField } from './NumberField';
import { setFieldValue, usePolicyStore } from './policyStore';
import type { PointCounts } from './scored';
import { Section } from './Section';
import { usePolicyStyles } from './styles';
import { percentWords } from './text';

export interface BaseRateFieldProps {
  counts: PointCounts;
  noun: Noun;
  /** The fraud share the dataset suggests; null when it has none or it could not be loaded. */
  suggestedRate: number | null;
  /** True when the suggestion could not be loaded at all. */
  suggestionFailed: boolean;
}

function suggestionNote(suggestedRate: number | null, failed: boolean): string {
  if (suggestedRate !== null)
    return `The dataset suggests ${percentWords(suggestedRate, 2)} fraud in production.`;
  const start = describeValue('baseRate', DEFAULT_BASE_RATE);
  return failed
    ? `The suggested fraud share could not be loaded, so the page started from ${start}. Change it to the share you expect.`
    : `This dataset gives no suggested fraud share, so the page started from ${start}. Change it to the share you expect.`;
}

/** The share of orders that are fraud in production, which decides how many alerts a threshold produces. */
export function BaseRateField({
  counts,
  noun,
  suggestedRate,
  suggestionFailed,
}: BaseRateFieldProps): ReactElement {
  const styles = usePolicyStyles();
  const announce = useAnnounce();
  const { values } = usePolicyStore();
  const rate = values.baseRate;
  const runShare = counts.prevalence;

  const apply = (value: number, source: string): void => {
    const next = clampBaseRate(value);
    setFieldValue('baseRate', next);
    announce(`Fraud share set to ${describeValue('baseRate', next)}, ${source}.`);
  };

  return (
    <Section title="Fraud share in production">
      <p className={styles.prose}>
        Real traffic usually holds far less fraud than a test set. Set the share you expect in
        production. Everything below is re-weighted to it, so the counts per 1,000 {noun.many}{' '}
        describe that traffic rather than this run.
      </p>
      <div className={styles.stack}>
        <NumberField
          name="baseRate"
          label="Fraud share in production (percent)"
          after="%"
          hint="Type a number from 0.01 to 99.9."
        />
        <div className={styles.sliderRow}>
          <Slider
            min={0}
            max={RATE_SLIDER_MAX}
            step={1}
            value={rateToPosition(rate)}
            aria-label="Fraud share in production, slider"
            aria-valuetext={describeValue('baseRate', rate)}
            onChange={(_event, data) => {
              setFieldValue('baseRate', positionToRate(data.value));
            }}
          />
          <span className={mergeClasses(styles.readout, 'num')}>
            {describeValue('baseRate', rate)}
          </span>
        </div>
      </div>
      <p className={styles.prose}>
        This run: <span className="num">{percentWords(runShare, 1)}</span> fraud (
        <span className="num">{formatInteger(counts.positives)}</span> of{' '}
        <span className="num">{countOf(counts.scored, noun)}</span> scored).
      </p>
      <div className={styles.controls}>
        {runShare !== null && (
          <Button
            onClick={() => {
              apply(runShare, 'the share in this run');
            }}
          >
            Use this run&apos;s share
          </Button>
        )}
        {suggestedRate !== null &&
          formatField('baseRate', clampBaseRate(suggestedRate)) !==
            formatField('baseRate', rate) && (
            <Button
              onClick={() => {
                apply(suggestedRate, 'the share the dataset suggests');
              }}
            >
              Use the suggested share
            </Button>
          )}
      </div>
      <p className={styles.note}>{suggestionNote(suggestedRate, suggestionFailed)}</p>
    </Section>
  );
}
