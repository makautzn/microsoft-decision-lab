import { Label, Slider, makeStyles, tokens, useId } from '@fluentui/react-components';
import type { NoulAnswer } from '@shared/index';
import { formatPercent } from '../../format';
import { AnswerFrame } from './AnswerFrame';
import { Rail } from './Rail';

/** The default point above which a probability is read as "true". */
export const DEFAULT_THRESHOLD = 0.5;

const useStyles = makeStyles({
  control: {
    display: 'flex',
    alignItems: 'center',
    columnGap: tokens.spacingHorizontalM,
    minWidth: 0,
  },
  slider: { flexGrow: 1, minWidth: 0, maxWidth: '240px' },
  readout: {
    minWidth: '3.5ch',
    fontVariantNumeric: 'tabular-nums',
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground2,
  },
});

export interface NoulGaugeProps {
  name: string;
  answer: NoulAnswer;
  threshold?: number;
  /** When given, a slider lets the reader move the threshold and watch the reading flip. */
  onThresholdChange?: (threshold: number) => void;
}

export function NoulGauge({
  name,
  answer,
  threshold = DEFAULT_THRESHOLD,
  onThresholdChange,
}: NoulGaugeProps) {
  const styles = useStyles();
  const sliderId = useId('threshold');
  const reading = answer.probability >= threshold ? 'true' : 'false';
  const thresholdText = formatPercent(threshold, 0);

  return (
    <AnswerFrame
      name={name}
      value={formatPercent(answer.probability)}
      unit="chance true"
      note={`At a ${thresholdText} threshold this reads as ${reading}.`}
    >
      <Rail
        summary={`${name}: ${formatPercent(answer.probability)} chance true. At a ${thresholdText} threshold this reads as ${reading}.`}
        value={answer.probability}
        threshold={{ at: threshold, label: `Threshold ${thresholdText}` }}
      />
      {onThresholdChange && (
        <div className={styles.control}>
          <Label htmlFor={sliderId} size="small">
            Threshold
          </Label>
          <Slider
            id={sliderId}
            className={styles.slider}
            size="small"
            min={0}
            max={100}
            step={1}
            value={Math.round(threshold * 100)}
            onChange={(_event, data) => onThresholdChange(data.value / 100)}
          />
          <span className={styles.readout}>{thresholdText}</span>
        </div>
      )}
    </AnswerFrame>
  );
}
