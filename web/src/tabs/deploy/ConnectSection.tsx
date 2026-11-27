import { useState, type ReactElement } from 'react';
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import { CheckmarkCircleFilled } from '@fluentui/react-icons';
import type { AuthKind } from '@shared/api';
import { DECISION_API_PATH } from '@shared/constants';
import { useSession } from '../../shell/SessionContext';
import { useShell } from '../../shell/ShellContext';
import { CodeBlock } from './CodeBlock';
import { buildEndpointCommand, buildLoginCommand, buildTestCommand, type Shell } from './commands';
import { EntryLink } from './parts';
import { Section } from './Section';
import { useDeployStyles } from './styles';
import { TextField } from './TextField';
import { blockedReason, FIELD_LABEL, visibleMessage } from './validation';

const useStyles = makeStyles({
  action: {
    alignSelf: 'flex-start',
  },
  status: {
    display: 'flex',
    alignItems: 'flex-start',
    columnGap: tokens.spacingHorizontalS,
    margin: 0,
    maxWidth: '70ch',
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    overflowWrap: 'anywhere',
  },
  statusIcon: {
    flexShrink: 0,
    marginTop: '2px',
    color: tokens.colorStatusSuccessForeground1,
  },
});

const AUTH_TEXT: Record<AuthKind, string> = { entra: 'Microsoft Entra ID', apiKey: 'an API key' };

export interface ConnectSectionProps {
  shell: Shell;
  /** From the deploy form: the endpoint lookup uses these. */
  account: string;
  resourceGroup: string;
  /** From the deploy form: the test call names this deployment. */
  deployment: string;
  onReveal: () => void;
}

export function ConnectSection({
  shell,
  account,
  resourceGroup,
  deployment,
  onReveal,
}: ConnectSectionProps): ReactElement {
  const styles = useDeployStyles();
  const local = useStyles();
  const lab = useShell();
  const { info } = useSession();
  const { connection } = info;

  const [tenant, setTenant] = useState('');
  const [tenantTouched, setTenantTouched] = useState(false);
  const [testEndpoint, setTestEndpoint] = useState('');
  const [endpointTouched, setEndpointTouched] = useState(false);

  const login = buildLoginCommand({ tenantId: tenant });
  const endpoint = buildEndpointCommand({ account, resourceGroup, shell });
  const test = buildTestCommand({
    endpoint: testEndpoint,
    deployment,
    shell,
    questionKey: info.wire.questionKey,
  });

  const shown = (value: string | null): string => (value ? lab.redact(value) : 'not set');
  const auth = connection.authKind ? AUTH_TEXT[connection.authKind] : null;

  return (
    <Section title="Connect this lab">
      <p className={styles.prose}>
        The lab needs the resource endpoint, the deployment name and a way to sign in.
      </p>
      <ol className={styles.steps}>
        <li>
          <div className={styles.stack}>
            <p className={styles.subhead}>Sign in to Azure on this computer</p>
            <p className={styles.prose}>
              Microsoft Entra ID is the recommended way to authenticate. The lab then calls your
              deployment as the identity signed in on the computer that runs it. An API key also
              works: choose it in the connection settings.
            </p>
            <div className={styles.fields}>
              <TextField
                label="Tenant (optional)"
                value={tenant}
                onChange={setTenant}
                onBlur={() => setTenantTouched(true)}
                message={visibleMessage('tenantId', login.issues, '', tenantTouched)}
                hint="Only needed when your account belongs to several tenants."
              />
            </div>
            <CodeBlock
              label="Sign-in command"
              code={login.command}
              copyLabel="Copy sign-in command"
              blockedReason={blockedReason(login.issues)}
            />
          </div>
        </li>

        <li>
          <div className={styles.stack}>
            <p className={styles.subhead}>Find the endpoint and deployment name</p>
            <p className={styles.prose}>
              On the deployment details page in the Foundry portal, copy the resource endpoint and
              the deployment name. The endpoint looks like{' '}
              <code className={styles.code}>
                https://&lt;resource-name&gt;.services.ai.azure.com
              </code>
              . The lab accepts the resource endpoint and removes a project path if you paste one.
            </p>
            <p className={styles.prose}>
              Or look the endpoint up with the Azure CLI, using the resource name and resource group
              from Deploy the model.
            </p>
            <CodeBlock
              label="Endpoint command"
              code={endpoint.command}
              copyLabel="Copy endpoint command"
              blockedReason={blockedReason(endpoint.issues, ['account', 'resourceGroup'])}
            />
            <p className={styles.note}>
              If the result differs from the endpoint on the deployment details page, use the one
              from the details page.
            </p>
          </div>
        </li>

        <li>
          <div className={styles.stack}>
            <p className={styles.subhead}>Enter them in this lab</p>
            <p className={styles.prose}>
              In the connection settings, enter the endpoint and the deployment name, choose how to
              sign in, and run the connection test.
            </p>
            <Button
              appearance="primary"
              className={local.action}
              onClick={() => lab.openConnection()}
            >
              Open connection settings
            </Button>
            <p className={local.status} role="status">
              {connection.configured && (
                <CheckmarkCircleFilled
                  className={local.statusIcon}
                  fontSize={16}
                  aria-hidden="true"
                />
              )}
              <span>
                {connection.configured
                  ? `This lab is set up to call ${shown(connection.endpoint)}, deployment ${shown(connection.deployment)}${auth ? `, signing in with ${auth}` : ''}. The connection test checks that the call works.`
                  : 'This lab is not connected yet.'}
              </span>
            </p>
            {info.mode === 'recorded' && (
              <p className={styles.note}>
                The lab is in Recorded mode, so nothing is sent to Azure. Choose Live in the top bar
                to call your deployment.
              </p>
            )}
          </div>
        </li>

        <li>
          <div className={styles.stack}>
            <p className={styles.subhead}>Test the deployment from a terminal (optional)</p>
            <p className={styles.prose}>
              This sends one small yes/no question to the endpoint plus{' '}
              <code className={styles.code}>{DECISION_API_PATH}</code>, with a Microsoft Entra token
              from your Azure sign-in. It does not go through this lab.{' '}
              {deployment.trim() === '' ? (
                'It uses the deployment name from Deploy the model, which is still empty.'
              ) : (
                <>
                  It uses the deployment name from Deploy the model:{' '}
                  <code className={styles.code}>{deployment.trim()}</code>.
                </>
              )}
            </p>
            <div className={styles.fields}>
              <TextField
                label={FIELD_LABEL.endpoint}
                value={testEndpoint}
                onChange={setTestEndpoint}
                onBlur={() => setEndpointTouched(true)}
                message={visibleMessage('endpoint', test.issues, '', endpointTouched)}
                placeholder="https://<resource-name>.services.ai.azure.com"
                hint="The resource endpoint from the step above."
              />
            </div>
            <CodeBlock
              label="Test command"
              code={test.command}
              copyLabel="Copy test command"
              blockedReason={blockedReason(test.issues, ['deployment'])}
            />
            <p className={styles.prose}>
              A successful call returns JSON with an <code className={styles.code}>answers</code>{' '}
              object. If it fails, the status code tells you where to look:{' '}
              <EntryLink id="unauthorized" onReveal={onReveal} />,{' '}
              <EntryLink id="forbidden" onReveal={onReveal} />,{' '}
              <EntryLink id="not-found" onReveal={onReveal} /> or{' '}
              <EntryLink id="unprocessable" onReveal={onReveal} />.
            </p>
            <p className={styles.note}>
              To test with an API key instead, send it in an{' '}
              <code className={styles.code}>api-key</code> header in place of the Authorization
              header. Do not paste the key into anything you share.
            </p>
          </div>
        </li>
      </ol>
    </Section>
  );
}
