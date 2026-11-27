import { useState, type ReactElement } from 'react';
import { makeStyles } from '@fluentui/react-components';
import { DECISION_MODEL_NAME, LINKS, type DeploymentType } from '@shared/constants';
import { Segmented } from '../../ui/Segmented';
import { CodeBlock } from './CodeBlock';
import { buildDeployCommand, type Shell } from './commands';
import { ExternalLink } from './parts';
import { Section } from './Section';
import { useDeployStyles } from './styles';
import { TextField } from './TextField';
import { blockedReason, FIELD_LABEL, visibleMessage } from './validation';

const useStyles = makeStyles({
  segmented: {
    flexWrap: 'wrap',
    maxWidth: '100%',
  },
});

const SKU_OPTIONS = [
  { value: 'GlobalStandard', label: 'Global Standard' },
  { value: 'DataZoneStandard', label: 'Data Zone Standard' },
] as const satisfies readonly { value: DeploymentType; label: string }[];

/** The values typed into the deploy form. The other sections build their commands from the same values. */
export interface DeployForm {
  account: string;
  resourceGroup: string;
  deployment: string;
  sku: DeploymentType;
  capacity: string;
}

type TextKey = 'account' | 'resourceGroup' | 'deployment' | 'capacity';

export interface DeploySectionProps {
  form: DeployForm;
  onChange: (patch: Partial<DeployForm>) => void;
  shell: Shell;
}

export function DeploySection({ form, onChange, shell }: DeploySectionProps): ReactElement {
  const styles = useDeployStyles();
  const local = useStyles();
  const [touched, setTouched] = useState<Partial<Record<TextKey, boolean>>>({});
  const result = buildDeployCommand({ ...form, shell });

  const shown = (key: TextKey) =>
    visibleMessage(key, result.issues, form[key], touched[key] === true);
  const visit = (key: TextKey) => () => setTouched((current) => ({ ...current, [key]: true }));

  return (
    <Section title="Deploy the model">
      <p className={styles.prose}>
        Create a deployment of {DECISION_MODEL_NAME} in your Foundry resource with the Azure CLI, or
        in the Foundry portal.{' '}
        <ExternalLink href={LINKS.learnArticle}>
          Deploy and use Microsoft-Decision-1.1 in Microsoft Foundry
        </ExternalLink>
      </p>

      <div className={styles.fields}>
        <TextField
          label={FIELD_LABEL.account}
          value={form.account}
          onChange={(account) => onChange({ account })}
          onBlur={visit('account')}
          message={shown('account')}
          hint={
            <>
              Not sure of the name? Run{' '}
              <code className={styles.code}>az cognitiveservices account list</code>.
            </>
          }
        />
        <TextField
          label={FIELD_LABEL.resourceGroup}
          value={form.resourceGroup}
          onChange={(resourceGroup) => onChange({ resourceGroup })}
          onBlur={visit('resourceGroup')}
          message={shown('resourceGroup')}
        />
        <TextField
          label={FIELD_LABEL.deployment}
          value={form.deployment}
          onChange={(deployment) => onChange({ deployment })}
          onBlur={visit('deployment')}
          message={shown('deployment')}
          hint="Calls name this deployment in their model field. By default it is the model name."
        />
        <TextField
          label={FIELD_LABEL.capacity}
          value={form.capacity}
          onChange={(capacity) => onChange({ capacity })}
          onBlur={visit('capacity')}
          message={shown('capacity')}
          inputMode="numeric"
          hint="A whole number of 1 or more. Rate limits depend on the capacity and the quota you have."
        />
      </div>

      <div className={styles.stack}>
        <p className={styles.label} aria-hidden="true">
          {FIELD_LABEL.sku}
        </p>
        <Segmented<DeploymentType>
          label={FIELD_LABEL.sku}
          value={form.sku}
          options={SKU_OPTIONS}
          onChange={(sku) => onChange({ sku })}
          className={local.segmented}
        />
        <p className={styles.note}>
          Data Zone Standard keeps inference processing within a data zone and is available in
          selected regions. Global Standard gives access to global capacity and can process requests
          in any supported Azure region, so latency might be higher or more variable.{' '}
          <ExternalLink href={LINKS.deploymentTypes}>
            Understanding deployment types in Microsoft Foundry Models
          </ExternalLink>
        </p>
      </div>

      <CodeBlock
        label="Deploy command"
        code={result.command}
        copyLabel="Copy deploy command"
        blockedReason={blockedReason(result.issues)}
      />

      <p className={styles.subhead}>Or deploy in the Foundry portal</p>
      <ol className={styles.list}>
        <li>
          Open the <ExternalLink href={LINKS.foundryPortal}>Foundry portal</ExternalLink> and go to
          your project.
        </li>
        <li>Select Model catalog, then search for and select {DECISION_MODEL_NAME}.</li>
        <li>
          Select Deploy and configure the deployment. By default the deployment name is the model
          name; you can change it before deploying.
        </li>
        <li>
          Select Deploy again to create it, then check that the status shows Succeeded in your
          deployment list.
        </li>
        <li>
          On the deployment details page, copy the resource endpoint and the deployment name, and
          the API key if you use one.
        </li>
      </ol>
      <p className={styles.note}>
        Portal labels can change.{' '}
        <ExternalLink href={LINKS.deployModels}>
          Deploy Microsoft Foundry Models in the Foundry portal
        </ExternalLink>{' '}
        has the current steps.
      </p>
    </Section>
  );
}
