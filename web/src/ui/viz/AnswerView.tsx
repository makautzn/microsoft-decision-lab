import { Divider, makeStyles, tokens } from '@fluentui/react-components';
import type { Answer, Question } from '@shared/index';
import { ChoiceBars } from './ChoiceBars';
import { NoulGauge } from './NoulGauge';
import { ScoreDistribution } from './ScoreDistribution';

export interface AnswerViewProps {
  name: string;
  answer: Answer;
  /** The question that was asked. Score levels borrow their labels from it. */
  question?: Question;
  threshold?: number;
  onThresholdChange?: (threshold: number) => void;
}

/** One answer drawn the way its kind reads best: a gauge, ranked bars or an ordered scale. */
export function AnswerView({
  name,
  answer,
  question,
  threshold,
  onThresholdChange,
}: AnswerViewProps) {
  switch (answer.type) {
    case 'noul':
      return (
        <NoulGauge
          name={name}
          answer={answer}
          threshold={threshold}
          onThresholdChange={onThresholdChange}
        />
      );
    case 'choice':
      return <ChoiceBars name={name} answer={answer} />;
    case 'score':
      return (
        <ScoreDistribution
          name={name}
          answer={answer}
          levelLabels={question?.type === 'score' ? question.criteria : undefined}
        />
      );
  }
}

const useStyles = makeStyles({
  list: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalL, minWidth: 0 },
});

export interface AnswerListProps {
  answers: Record<string, Answer>;
  questions?: Record<string, Question>;
  /** Question names in the order they were asked. Answers not listed follow in the order received. */
  order?: readonly string[];
  thresholds?: Record<string, number>;
  onThresholdChange?: (name: string, threshold: number) => void;
}

/** All answers of a response, separated by rules rather than boxed in cards. */
export function AnswerList({
  answers,
  questions,
  order = [],
  thresholds,
  onThresholdChange,
}: AnswerListProps) {
  const styles = useStyles();
  const names = [
    ...order.filter((name) => name in answers),
    ...Object.keys(answers).filter((name) => !order.includes(name)),
  ];
  return (
    <div className={styles.list}>
      {names.map((name, index) => {
        const answer = answers[name];
        if (!answer) return null;
        return (
          <div key={name} className={styles.list}>
            {index > 0 && <Divider />}
            <AnswerView
              name={name}
              answer={answer}
              question={questions?.[name]}
              threshold={thresholds?.[name]}
              onThresholdChange={
                onThresholdChange ? (value) => onThresholdChange(name, value) : undefined
              }
            />
          </div>
        );
      })}
    </div>
  );
}
