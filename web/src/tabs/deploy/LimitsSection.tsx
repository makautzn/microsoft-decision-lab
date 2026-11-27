import { useId, type ReactElement } from 'react';
import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { DECISION_MODEL_NAME, LINKS } from '@shared/constants';
import { EntryLink, ExternalLink } from './parts';
import { Section } from './Section';
import { useDeployStyles } from './styles';

// From the Microsoft-Decision-1.1 quotas section of "Microsoft Foundry Models quotas and limits".
const TIERS = [
  { tier: 'Tier 1', tpm: '2.16M', rpm: '2,160' },
  { tier: 'Tier 2', tpm: '4.50M', rpm: '4,500' },
  { tier: 'Tier 3', tpm: '6.00M', rpm: '6,000' },
  { tier: 'Tier 4', tpm: '9.00M', rpm: '9,000' },
  { tier: 'Tier 5', tpm: '10.20M', rpm: '10,200' },
  { tier: 'Tier 6', tpm: '15.00M', rpm: '15,000' },
] as const;

const useStyles = makeStyles({
  scroller: {
    position: 'relative',
    maxWidth: '480px',
    overflowX: 'auto',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
  },
  headCell: {
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
    borderBottom: `1px solid ${tokens.colorNeutralStroke1}`,
    fontWeight: tokens.fontWeightSemibold,
    textAlign: 'left',
    verticalAlign: 'bottom',
  },
  cell: {
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    fontWeight: tokens.fontWeightRegular,
    textAlign: 'left',
  },
  number: {
    textAlign: 'right',
  },
});

export interface LimitsSectionProps {
  onReveal: () => void;
}

export function LimitsSection({ onReveal }: LimitsSectionProps): ReactElement {
  const styles = useDeployStyles();
  const local = useStyles();
  const captionId = useId();

  return (
    <Section title="Limits and quota">
      <p className={styles.prose}>
        Rate limits for {DECISION_MODEL_NAME} depend on your subscription tier. Your
        deployment&apos;s own limits also depend on its capacity and the quota allocated to it.
      </p>

      <div className={local.scroller} role="region" tabIndex={0} aria-labelledby={captionId}>
        <table className={local.table}>
          <caption id={captionId} className={styles.srOnly}>
            {DECISION_MODEL_NAME} tokens per minute and requests per minute, by subscription tier
          </caption>
          <thead>
            <tr>
              <th scope="col" className={local.headCell}>
                Subscription tier
              </th>
              <th scope="col" className={mergeClasses(local.headCell, local.number)}>
                Tokens per minute
              </th>
              <th scope="col" className={mergeClasses(local.headCell, local.number)}>
                Requests per minute
              </th>
            </tr>
          </thead>
          <tbody>
            {TIERS.map((row) => (
              <tr key={row.tier}>
                <th scope="row" className={mergeClasses(local.cell, 'num')}>
                  {row.tier}
                </th>
                <td className={mergeClasses(local.cell, local.number, 'num')}>{row.tpm}</td>
                <td className={mergeClasses(local.cell, local.number, 'num')}>{row.rpm}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={styles.note}>
        Limits change.{' '}
        <ExternalLink href={LINKS.quotas}>Microsoft Foundry Models quotas and limits</ExternalLink>{' '}
        has the current values.
      </p>

      <p className={styles.prose}>
        The Quota page in the Foundry portal shows a Scope column for each model. A scope of Global
        or Data Zone means the quota is managed at the subscription level; a region means it is
        managed per region.
      </p>
      <p className={styles.prose}>
        To ask for more quota, open your project in the Foundry portal and select Manage, then
        Quota, then Request quota. Whether you can request more depends on the model and deployment
        type, the experience is in public preview, and approval is not guaranteed. Free tier (Tier
        0) subscriptions are not eligible.
      </p>
      <p className={styles.prose}>
        When a call goes over a limit, the service answers 429. The lab retries a 429 with backoff
        and honours the Retry-After header before it reports an error. If it keeps happening, see{' '}
        <EntryLink id="rate-limited" onReveal={onReveal} />.
      </p>
      <p className={styles.prose}>
        For prices, see <ExternalLink href={LINKS.pricing}>Foundry Models Pricing</ExternalLink>.
      </p>
    </Section>
  );
}
