import { makeStyles, tokens } from '@fluentui/react-components';
import type { DecideSuccess } from '@shared/index';
import { useShell } from '../../shell/ShellContext';
import { describeResponse } from './resultText';

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalS, minWidth: 0 },
  list: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
    columnGap: tokens.spacingHorizontalXL,
    rowGap: tokens.spacingVerticalM,
    margin: 0,
  },
  item: { minWidth: 0 },
  term: {
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground3,
  },
  primary: {
    margin: 0,
    overflowWrap: 'anywhere',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground1,
    fontVariantNumeric: 'tabular-nums',
  },
  secondary: {
    margin: 0,
    overflowWrap: 'anywhere',
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground2,
    fontVariantNumeric: 'tabular-nums',
  },
  note: {
    margin: 0,
    maxWidth: '72ch',
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground3,
  },
});

export interface ResultMetaProps {
  response: DecideSuccess;
}

export function ResultMeta({ response }: ResultMetaProps) {
  const styles = useStyles();
  const { redact } = useShell();
  const facts = describeResponse(response, redact);
  return (
    <div className={styles.root}>
      <dl className={styles.list}>
        {facts.map((fact) => (
          <div key={fact.term} className={styles.item}>
            <dt className={styles.term}>{fact.term}</dt>
            <dd className={styles.primary}>{fact.primary}</dd>
            {fact.secondary && <dd className={styles.secondary}>{fact.secondary}</dd>}
          </div>
        ))}
      </dl>
      {response.source === 'live' && (
        <p className={styles.note}>
          Latency is measured from this machine and includes the network round trip, so it reads
          higher than service-side figures.
        </p>
      )}
    </div>
  );
}
