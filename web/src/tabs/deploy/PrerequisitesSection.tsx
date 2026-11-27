import type { ReactElement } from 'react';
import { LINKS, ROLES } from '@shared/constants';
import { ExternalLink } from './parts';
import { Section } from './Section';
import { useDeployStyles } from './styles';

export function PrerequisitesSection(): ReactElement {
  const styles = useDeployStyles();
  return (
    <Section title="Before you start">
      <ul className={styles.list}>
        <li>An Azure subscription with a valid payment method.</li>
        <li>
          A Microsoft Foundry resource and project in a region that offers Microsoft-Decision-1.1.
          Not every region does:{' '}
          <ExternalLink href={LINKS.regions}>
            Region availability for Foundry Models sold by Azure
          </ExternalLink>
          .
        </li>
        <li>
          To deploy: the {ROLES.deploy} role on the Foundry resource, or an equivalent role.{' '}
          <ExternalLink href={LINKS.builtInRoles}>Azure built-in roles</ExternalLink>
        </li>
        <li>
          To call the model with Microsoft Entra ID: the {ROLES.call} role on the same resource.
        </li>
        <li>
          The Azure CLI, signed in with <code className={styles.code}>az login</code>. With more
          than one subscription, run{' '}
          <code className={styles.code}>
            az account set --subscription &quot;&lt;name-or-id&gt;&quot;
          </code>{' '}
          first.
        </li>
      </ul>
    </Section>
  );
}
