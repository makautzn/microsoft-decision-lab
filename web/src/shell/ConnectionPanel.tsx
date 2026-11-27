import { useEffect, useState } from 'react';
import {
  Button,
  Divider,
  DrawerBody,
  DrawerFooter,
  DrawerHeader,
  DrawerHeaderTitle,
  Field,
  Input,
  Link,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  OverlayDrawer,
  Radio,
  RadioGroup,
  Spinner,
  Switch,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { DismissRegular, Open16Regular } from '@fluentui/react-icons';
import { DECISION_MODEL_NAME, LINKS, type AuthKind, type LabError } from '@shared/index';
import { formatHash } from '../nav';
import { ErrorNotice } from '../ui/ErrorNotice';
import {
  describeEndpoint,
  initialFormValues,
  isFormDirty,
  KEY_ON_SERVER_HINT,
  validateConnectionForm,
  type ConnectionFormValues,
} from './connectionForm';
import { useSession } from './SessionContext';
import { useShell } from './ShellContext';

const useStyles = makeStyles({
  surface: { width: 'min(480px, 100vw)' },
  body: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalL },
  intro: { margin: 0, maxWidth: '60ch', color: tokens.colorNeutralForeground2 },
  fields: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalM },
  facts: {
    display: 'grid',
    gridTemplateColumns: 'max-content 1fr',
    columnGap: tokens.spacingHorizontalL,
    rowGap: tokens.spacingVerticalXS,
    margin: 0,
  },
  term: { color: tokens.colorNeutralForeground3 },
  value: { margin: 0, overflowWrap: 'anywhere', fontVariantNumeric: 'tabular-nums' },
  section: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalS },
  sectionTitle: {
    margin: 0,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
  },
  note: {
    margin: 0,
    maxWidth: '60ch',
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
  },
  command: { fontFamily: tokens.fontFamilyMonospace, overflowWrap: 'anywhere' },
  rowActions: { display: 'flex', flexWrap: 'wrap', gap: tokens.spacingHorizontalS },
  links: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: tokens.spacingHorizontalL,
    rowGap: tokens.spacingVerticalXS,
  },
  footer: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    width: '100%',
  },
  grow: { flexGrow: 1 },
});

type Busy = 'save' | 'test' | 'clear' | null;

const AUTH_LABEL: Record<AuthKind, string> = { entra: 'Microsoft Entra ID', apiKey: 'API key' };

export function ConnectionPanel() {
  const styles = useStyles();
  const shell = useShell();
  const tab = shell.route.tab;
  const { closeConnection } = shell;

  // Leaving for another page (for example a troubleshooting link) should not leave a modal panel behind.
  useEffect(() => {
    closeConnection();
  }, [tab, closeConnection]);

  return (
    <OverlayDrawer
      open={shell.connectionOpen}
      position="end"
      className={styles.surface}
      onOpenChange={(_, data) => {
        if (!data.open) closeConnection();
      }}
    >
      <DrawerHeader>
        <DrawerHeaderTitle
          action={
            <Button
              appearance="subtle"
              aria-label="Close connection panel"
              icon={<DismissRegular />}
              onClick={closeConnection}
            />
          }
        >
          Connection
        </DrawerHeaderTitle>
      </DrawerHeader>
      {shell.connectionOpen && <ConnectionForm />}
    </OverlayDrawer>
  );
}

function ConnectionForm() {
  const styles = useStyles();
  const shell = useShell();
  const session = useSession();
  const { connection, recording } = session.info;
  const [values, setValues] = useState<ConnectionFormValues>(() => initialFormValues(connection));
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<LabError | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const validation = validateConnectionForm(values);
  const errors = submitted && !validation.ok ? validation.errors : {};
  const dirty = isFormDirty(values, connection);
  const hint = describeEndpoint(values.endpoint);
  const check = shell.connectionCheck;
  const working = busy !== null;

  function change(patch: Partial<ConnectionFormValues>) {
    setValues((current) => ({ ...current, ...patch }));
    setSuccess(null);
  }

  async function save(): Promise<boolean> {
    setSubmitted(true);
    if (!validation.ok) return false;
    setBusy('save');
    setError(null);
    setSuccess(null);
    const result = await session.saveConnection(validation.input);
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    shell.setConnectionCheck(null);
    // The key now lives on the server; do not keep it in the page. The emptied field is not a mistake to report.
    setValues((current) => ({ ...current, apiKey: '' }));
    setSubmitted(false);
    setSuccess('Saved.');
    return true;
  }

  async function test() {
    setBusy('test');
    setError(null);
    setSuccess(null);
    const result = await session.testConnection();
    setBusy(null);
    if (result.ok) {
      shell.setConnectionCheck({
        ok: true,
        latencyMs: result.value.latencyMs,
        responseModel: result.value.responseModel,
      });
    } else {
      shell.setConnectionCheck({ ok: false, error: result.error });
      setError(result.error);
    }
  }

  async function saveAndTest() {
    if (dirty && !(await save())) return;
    await test();
  }

  async function clear() {
    setBusy('clear');
    setError(null);
    setSuccess(null);
    const result = await session.clearConnection();
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    shell.setConnectionCheck(null);
    setValues(
      initialFormValues({
        ...connection,
        configured: false,
        endpoint: null,
        deployment: null,
        authKind: null,
        tenantId: null,
      }),
    );
    setSubmitted(false);
    setSuccess('Credentials cleared.');
  }

  async function changeRecording(enabled: boolean) {
    const result = await session.setRecording(enabled);
    if (!result.ok) setError(result.error);
  }

  async function clearRecordings() {
    const result = await session.clearUserRecordings();
    if (!result.ok) setError(result.error);
  }

  const primaryLabel = dirty ? 'Save and test' : 'Test connection';

  return (
    <>
      <DrawerBody>
        <div className={styles.body}>
          <p className={styles.intro}>
            Point the lab at your {DECISION_MODEL_NAME} deployment. Choose Recorded in the top bar
            to present without one.
          </p>

          {connection.source === 'env' && (
            <MessageBar intent="info">
              <MessageBarBody>
                This connection was loaded from the lab server&apos;s environment. Saving here
                replaces it for this session.
              </MessageBarBody>
            </MessageBar>
          )}
          {connection.warnings.map((warning) => (
            <MessageBar key={warning} intent="warning">
              <MessageBarBody>{warning}</MessageBarBody>
            </MessageBar>
          ))}

          {shell.presenter ? (
            <>
              <dl className={styles.facts}>
                <dt className={styles.term}>Endpoint</dt>
                <dd className={styles.value}>{shell.redact(connection.endpoint)}</dd>
                <dt className={styles.term}>Deployment</dt>
                <dd className={styles.value}>{shell.redact(connection.deployment)}</dd>
                <dt className={styles.term}>Sign-in</dt>
                <dd className={styles.value}>
                  {connection.authKind ? AUTH_LABEL[connection.authKind] : 'Not set'}
                </dd>
              </dl>
              <p className={styles.note}>
                Presenter mode hides connection details so they stay off the screen.
              </p>
              <div className={styles.rowActions}>
                <Button onClick={() => shell.setPresenter(false)}>
                  Turn off Presenter mode to edit
                </Button>
              </div>
            </>
          ) : (
            <form
              className={styles.fields}
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                if (!working) void saveAndTest();
              }}
            >
              <Field
                label="Endpoint"
                required
                validationState={
                  errors.endpoint ? 'error' : hint.tone === 'warning' ? 'warning' : 'none'
                }
                validationMessage={
                  errors.endpoint ?? (hint.tone === 'warning' ? hint.message : undefined)
                }
                hint={
                  hint.tone === 'ok'
                    ? hint.message
                    : 'The resource endpoint, for example https://my-resource.services.ai.azure.com'
                }
              >
                <Input
                  value={values.endpoint}
                  placeholder="https://my-resource.services.ai.azure.com"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(_, data) => change({ endpoint: data.value })}
                />
              </Field>

              <Field
                label="Deployment name"
                required
                validationState={errors.deployment ? 'error' : 'none'}
                validationMessage={errors.deployment}
                hint="The name you gave the deployment, which can differ from the model name."
              >
                <Input
                  value={values.deployment}
                  placeholder={DECISION_MODEL_NAME}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(_, data) => change({ deployment: data.value })}
                />
              </Field>

              <Field label="Sign-in method">
                <RadioGroup
                  layout="horizontal"
                  value={values.authKind}
                  onChange={(_, data) =>
                    change({ authKind: data.value === 'apiKey' ? 'apiKey' : 'entra' })
                  }
                >
                  <Radio value="entra" label={AUTH_LABEL.entra} />
                  <Radio value="apiKey" label={AUTH_LABEL.apiKey} />
                </RadioGroup>
              </Field>

              {values.authKind === 'entra' ? (
                <Field
                  label="Tenant (optional)"
                  validationState={errors.tenantId ? 'error' : 'none'}
                  validationMessage={errors.tenantId}
                  hint="A tenant ID or domain. Only needed when your account belongs to several tenants."
                >
                  <Input
                    value={values.tenantId}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(_, data) => change({ tenantId: data.value })}
                  />
                </Field>
              ) : (
                <Field
                  label="API key"
                  required
                  validationState={errors.apiKey ? 'error' : 'none'}
                  validationMessage={errors.apiKey}
                  hint={
                    connection.authKind === 'apiKey' && connection.apiKeySet
                      ? KEY_ON_SERVER_HINT
                      : 'Held in the lab server\u2019s memory and never written to disk.'
                  }
                >
                  <Input
                    type="password"
                    value={values.apiKey}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(_, data) => change({ apiKey: data.value })}
                  />
                </Field>
              )}
              {values.authKind === 'entra' && (
                <p className={styles.note}>
                  The lab uses the Azure identity signed in on this computer (for example after{' '}
                  <code>az login</code>). That identity needs the Cognitive Services User role on
                  the resource.
                </p>
              )}
              {/* Lets Enter submit the form from any field without adding a second visible button. */}
              <button type="submit" hidden tabIndex={-1} aria-hidden="true" />
            </form>
          )}

          <div role="status" aria-live="polite" className={styles.fields}>
            {success && (
              <MessageBar intent="success">
                <MessageBarBody>{success}</MessageBarBody>
              </MessageBar>
            )}
            {error ? (
              <ErrorNotice error={error} onDismiss={() => setError(null)} />
            ) : (
              check?.ok === true && (
                <MessageBar intent="success">
                  <MessageBarBody>
                    <MessageBarTitle>Connected</MessageBarTitle>
                    The deployment answered in {Math.round(check.latencyMs)} ms
                    {check.responseModel ? ` (model ${check.responseModel})` : ''}.
                  </MessageBarBody>
                </MessageBar>
              )
            )}
          </div>

          <Divider />

          <section className={styles.section} aria-labelledby="recording-title">
            <h2 id="recording-title" className={styles.sectionTitle}>
              Recordings
            </h2>
            <Switch
              checked={recording.enabled}
              label="Record live calls"
              onChange={(_, data) => void changeRecording(data.checked)}
            />
            <p className={styles.note}>
              Saved calls let you present without a network: switch to Recorded and the lab replays
              them. You have {recording.recordedCount} of your own and {recording.sampleCount} that
              ship with the lab.
              {recording.sampleCount === 0 && (
                <>
                  {' '}
                  The lab&apos;s own examples are not saved yet. Run{' '}
                  <code className={styles.command}>npm run record</code> once, with a connection, to
                  save them.
                </>
              )}
            </p>
            <div className={styles.rowActions}>
              <Button
                size="small"
                disabled={recording.recordedCount === 0}
                onClick={() => void clearRecordings()}
              >
                Clear my recordings
              </Button>
            </div>
          </section>

          <div className={styles.links}>
            <Link href={formatHash('deploy')}>How to deploy the model</Link>
            <Link href={LINKS.learnArticle} target="_blank" rel="noopener noreferrer">
              Microsoft Learn article <Open16Regular />
            </Link>
          </div>
        </div>
      </DrawerBody>
      <DrawerFooter>
        <div className={styles.footer}>
          <Button
            appearance="primary"
            disabledFocusable={working || (shell.presenter && !connection.configured)}
            icon={busy === 'test' || busy === 'save' ? <Spinner size="tiny" /> : undefined}
            onClick={() => void (shell.presenter ? test() : saveAndTest())}
          >
            {shell.presenter ? 'Test connection' : primaryLabel}
          </Button>
          {!shell.presenter && dirty && (
            <Button disabledFocusable={working} onClick={() => void save()}>
              Save
            </Button>
          )}
          <span className={styles.grow} />
          <Button
            appearance="subtle"
            disabledFocusable={working || !connection.configured}
            icon={busy === 'clear' ? <Spinner size="tiny" /> : undefined}
            onClick={() => void clear()}
          >
            Clear credentials
          </Button>
        </div>
      </DrawerFooter>
    </>
  );
}
