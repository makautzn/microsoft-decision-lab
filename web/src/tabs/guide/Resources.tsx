import type { ReactElement } from 'react';
import { makeStyles, tokens } from '@fluentui/react-components';
import { RESOURCES } from './content';
import { ExternalLink } from './ExternalLink';
import { Section } from './Section';
import { useGuideStyles } from './styles';

const useStyles = makeStyles({
  list: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalM,
    margin: 0,
    padding: 0,
    listStyleType: 'none',
  },
  item: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXXS,
    maxWidth: '70ch',
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    overflowWrap: 'anywhere',
  },
});

export function Resources(): ReactElement {
  const guide = useGuideStyles();
  const styles = useStyles();
  return (
    <Section title="Resources">
      <p className={guide.note}>Each link opens in a new tab.</p>
      <ul className={styles.list} role="list">
        {RESOURCES.map((resource) => (
          <li key={resource.href} className={styles.item}>
            <span>
              <ExternalLink href={resource.href}>{resource.name}</ExternalLink>
            </span>
            <span className={guide.note}>{resource.note}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
