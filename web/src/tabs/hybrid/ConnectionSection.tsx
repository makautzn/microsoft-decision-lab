import { useEffect, useState, type ReactElement } from 'react';
import {
  Button,
  Field,
  Input,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
  Radio,
  RadioGroup,
  Spinner,
} from '@fluentui/react-components';
import { DismissRegular } from '@fluentui/react-icons';
import type { AuthKind, DatasetRecord, EvalTask, LabError, LlmStatus } from '@shared/index';
import {
  describeEndpoint,
  initialFormValues,
  isFormDirty,
  KEY_ON_SERVER_HINT,
  validateConnectionForm,
  type ConnectionFormValues,
} from '../../shell/connectionForm';
import { useSession } from '../../shell/SessionContext';
import { useShell } from '../../shell/ShellContext';
import { ErrorNotice } from '../../ui/ErrorNotice';
import { ImportRun } from './ImportRun';
import { Section } from './Section';
import { useHybridStyles } from './styles';

const AUTH_LABEL: Record<AuthKind, string> = { entra: 'Microsoft Entra ID', apiKey: 'API key' };

type Busy = 'save' | 'test' | 'clear' | null;

interface Check {
  latencyMs: number;
  responseModel: string | null;
}

/** The standard notice, except that "not connected" must not offer the Decision connection panel. */
function ChatFailure({ error, onDismiss }: { error: LabError; onDismiss(): void }): ReactElement {
  if (error.code !== 'not_configured') return <ErrorNotice error={error} onDismiss={onDismiss} />;
  return (
    <MessageBar intent="warning" layout="multiline">
      <MessageBarBody>
        <MessageBarTitle>The chat model is not connected</MessageBarTitle>
        {error.message}
      </MessageBarBody>
      <MessageBarActions
        containerAction={
          <Button
            appearance="transparent"
            aria-label="Dismiss"
            icon={<DismissRegular />}
            onClick={onDismiss}
          />
        }
      />
    </MessageBar>
  );
}

function describeStatus(configured: boolean, check: Check | null): string {
  if (!configured) return 'Not connected';
  return check ? 'Connected' : 'Saved on the lab server, not tested yet';
}

export interface ConnectionFormProps {
  status: LlmStatus;
  onStatus(next: LlmStatus): void;
}

/** The saved connection and the form to change it. Exported so that tests can draw it without a server. */
export function ConnectionForm({ status, onStatus }: ConnectionFormProps): ReactElement {
  const styles = useHybridStyles();
  const shell = useShell();
  const session = useSession();
  const [values, setValues] = useState<ConnectionFormValues>(() => initialFormValues(status));
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<LabError | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [check, setCheck] = useState<Check | null>(null);

  const validation = validateConnectionForm(values);
  const errors = submitted && !validation.ok ? validation.errors : {};
  const dirty = isFormDirty(values, status, 'chat');
  const hint = describeEndpoint(values.endpoint, 'chat');
  const working = busy !== null;
  const connecting = busy === 'save' || busy === 'test';

  function change(patch: Partial<ConnectionFormValues>): void {
    setValues((current) => ({ ...current, ...patch }));
    setMessage(null);
    setCheck(null);
  }

  async function reloadSession(): Promise<void> {
    const refreshed = await session.refresh();
    if (!refreshed.ok) setError(refreshed.error);
  }

  /** Sends the form to the lab server; true when it was saved. The caller ends the busy state. */
  async function persist(): Promise<boolean> {
    setSubmitted(true);
    if (!validation.ok) return false;
    setBusy('save');
    setError(null);
    setMessage(null);
    const result = await session.client.saveLlm(validation.input);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    onStatus(result.value);
    setCheck(null);
    // The key now lives on the server; do not keep it in the page. The emptied field is not a mistake to report.
    setValues((current) => ({ ...current, apiKey: '' }));
    setSubmitted(false);
    setMessage('Saved.');
    await reloadSession();
    return true;
  }

  async function probe(): Promise<void> {
    setBusy('test');
    setError(null);
    const result = await session.client.testLlm();
    if (result.ok) {
      setCheck({ latencyMs: result.value.latencyMs, responseModel: result.value.responseModel });
    } else {
      setCheck(null);
      setError(result.error);
    }
  }

  async function saveAndTest(): Promise<void> {
    if (!dirty || (await persist())) await probe();
    setBusy(null);
  }

  async function saveOnly(): Promise<void> {
    await persist();
    setBusy(null);
  }

  async function clear(): Promise<void> {
    setBusy('clear');
    setError(null);
    setMessage(null);
    const result = await session.client.clearLlm();
    if (!result.ok) {
      setError(result.error);
      setBusy(null);
      return;
    }
    onStatus(result.value);
    setCheck(null);
    setValues(initialFormValues(result.value));
    setSubmitted(false);
    setMessage('Credentials cleared.');
    await reloadSession();
    setBusy(null);
  }

  const presenting = shell.presenter;
  const primaryLabel = presenting || !dirty ? 'Test connection' : 'Save and test';

  return (
    <div className={styles.stack}>
      <dl className={styles.facts}>
        <dt className={styles.factTerm}>Status</dt>
        <dd className={styles.factValue}>{describeStatus(status.configured, check)}</dd>
        {presenting && (
          <>
            <dt className={styles.factTerm}>Endpoint</dt>
            <dd className={styles.factValue}>{shell.redact(status.endpoint)}</dd>
            <dt className={styles.factTerm}>Deployment</dt>
            <dd className={styles.factValue}>{shell.redact(status.deployment)}</dd>
            <dt className={styles.factTerm}>Sign-in</dt>
            <dd className={styles.factValue}>
              {status.authKind ? AUTH_LABEL[status.authKind] : 'Not set'}
            </dd>
          </>
        )}
      </dl>

      {status.source === 'env' && (
        <MessageBar intent="info" layout="multiline">
          <MessageBarBody>
            This connection was loaded from the lab server&apos;s environment. Saving here replaces
            it for this session.
          </MessageBarBody>
        </MessageBar>
      )}
      {status.warnings.map((warning) => (
        <MessageBar key={warning} intent="warning" layout="multiline">
          <MessageBarBody>{warning}</MessageBarBody>
        </MessageBar>
      ))}

      {presenting ? (
        <>
          <p className={styles.note}>
            Presenter mode hides connection details so they stay off the screen.
          </p>
          <div className={styles.controls}>
            <Button
              onClick={() => {
                shell.setPresenter(false);
              }}
            >
              Turn off Presenter mode to edit
            </Button>
          </div>
        </>
      ) : (
        <form
          className={styles.fieldsWide}
          noValidate
          aria-label="Chat model connection"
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
              onChange={(_event, data) => {
                change({ endpoint: data.value });
              }}
            />
          </Field>

          <Field
            label="Deployment name"
            required
            validationState={errors.deployment ? 'error' : 'none'}
            validationMessage={errors.deployment}
            hint="The name you gave the chat deployment, which can differ from the model name."
          >
            <Input
              value={values.deployment}
              placeholder="my-chat-deployment"
              autoComplete="off"
              spellCheck={false}
              onChange={(_event, data) => {
                change({ deployment: data.value });
              }}
            />
          </Field>

          <Field label="Sign-in method">
            <RadioGroup
              layout="horizontal"
              value={values.authKind}
              onChange={(_event, data) => {
                change({ authKind: data.value === 'apiKey' ? 'apiKey' : 'entra' });
              }}
            >
              <Radio value="entra" label={AUTH_LABEL.entra} />
              <Radio value="apiKey" label={AUTH_LABEL.apiKey} />
            </RadioGroup>
          </Field>

          {values.authKind === 'entra' ? (
            <>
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
                  onChange={(_event, data) => {
                    change({ tenantId: data.value });
                  }}
                />
              </Field>
              <p className={styles.note}>
                The lab uses the Azure identity signed in on this computer (for example after{' '}
                <code>az login</code>). That identity needs the Cognitive Services User role on the
                resource.
              </p>
            </>
          ) : (
            <Field
              label="API key"
              required
              validationState={errors.apiKey ? 'error' : 'none'}
              validationMessage={errors.apiKey}
              hint={
                status.authKind === 'apiKey' && status.apiKeySet
                  ? KEY_ON_SERVER_HINT
                  : 'Held in the lab server\u2019s memory and never written to disk.'
              }
            >
              <Input
                type="password"
                value={values.apiKey}
                autoComplete="off"
                spellCheck={false}
                onChange={(_event, data) => {
                  change({ apiKey: data.value });
                }}
              />
            </Field>
          )}
          {/* Lets Enter submit the form from any field without adding a second visible button. */}
          <button type="submit" hidden tabIndex={-1} aria-hidden="true" />
        </form>
      )}

      <div className={styles.controls}>
        <Button
          appearance="primary"
          disabledFocusable={working || (presenting && !status.configured)}
          icon={connecting ? <Spinner size="tiny" /> : undefined}
          onClick={() => void (presenting ? probe().then(() => setBusy(null)) : saveAndTest())}
        >
          {primaryLabel}
        </Button>
        {!presenting && dirty && (
          <Button disabledFocusable={working} onClick={() => void saveOnly()}>
            Save
          </Button>
        )}
        <Button
          appearance="subtle"
          disabledFocusable={working || !status.configured}
          icon={busy === 'clear' ? <Spinner size="tiny" /> : undefined}
          onClick={() => void clear()}
        >
          Clear credentials
        </Button>
      </div>

      <div role="status" aria-live="polite" className={styles.stack}>
        {connecting && (
          <Spinner size="tiny" labelPosition="after" label="Connecting to the chat model…" />
        )}
        {message && (
          <MessageBar intent="success">
            <MessageBarBody>{message}</MessageBarBody>
          </MessageBar>
        )}
        {error ? (
          <ChatFailure
            error={error}
            onDismiss={() => {
              setError(null);
            }}
          />
        ) : (
          check && (
            <MessageBar intent="success" layout="multiline">
              <MessageBarBody>
                <MessageBarTitle>Connected</MessageBarTitle>
                The deployment answered in {Math.round(check.latencyMs)} ms
                {check.responseModel ? ` (model ${check.responseModel})` : ''}.
              </MessageBarBody>
            </MessageBar>
          )
        )}
      </div>
    </div>
  );
}

export interface ConnectionSectionProps {
  /** The example being compared, so that an imported run can be matched to it. */
  task: EvalTask | null;
  chosen: readonly DatasetRecord[];
  announce(message: string): void;
}

/** Where the chat model is connected. Its connection is the lab server's, apart from Decision's. */
export function ConnectionSection({
  task,
  chosen,
  announce,
}: ConnectionSectionProps): ReactElement {
  const styles = useHybridStyles();
  const shell = useShell();
  const { client, info, setMode } = useSession();
  const [status, setStatus] = useState<LlmStatus | null>(null);
  const [failure, setFailure] = useState<LabError | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [switching, setSwitching] = useState(false);
  const live = info.mode === 'live';

  useEffect(() => {
    if (!live) return;
    const own = new AbortController();
    void client.llmStatus({ signal: own.signal }).then((result) => {
      if (own.signal.aborted) return;
      if (result.ok) {
        setFailure(null);
        setStatus(result.value);
      } else {
        setFailure(result.error);
      }
    });
    return () => {
      own.abort();
    };
  }, [client, live, attempt]);

  async function switchToLive(): Promise<void> {
    setSwitching(true);
    const result = await setMode('live');
    setSwitching(false);
    if (!result.ok) shell.setNotice(result.error);
  }

  function renderBody(): ReactElement {
    if (!live) {
      return (
        <div className={styles.stack}>
          <MessageBar intent="info" layout="multiline">
            <MessageBarBody>
              <MessageBarTitle>The chat model needs Live mode</MessageBarTitle>
              Recorded mode replays Decision answers only. Switch to Live to use the chat model.
            </MessageBarBody>
            <MessageBarActions>
              <Button
                icon={switching ? <Spinner size="tiny" /> : undefined}
                disabledFocusable={switching}
                onClick={() => void switchToLive()}
              >
                Switch to Live
              </Button>
            </MessageBarActions>
          </MessageBar>
          <p className={styles.prose}>
            You can still compare against a chat-model run that was saved from a live session.
            Import its file here, and it is compared with the Decision answers below.
          </p>
          <ImportRun
            task={task}
            chosen={chosen}
            announce={announce}
            label="Import a chat-model run"
          />
        </div>
      );
    }
    if (status) return <ConnectionForm status={status} onStatus={setStatus} />;
    if (failure) {
      return (
        <ErrorNotice
          error={failure}
          title="The chat model connection could not be read"
          onRetry={() => {
            setFailure(null);
            setAttempt((count) => count + 1);
          }}
        />
      );
    }
    return (
      <Spinner
        size="tiny"
        labelPosition="after"
        label={
          info.features.hybridLlm
            ? 'A chat model connection is saved. Reading its details…'
            : 'Checking for a chat model connection…'
        }
      />
    );
  }

  return (
    <Section title="Chat model">
      <div className={styles.stack}>
        <p className={styles.prose}>
          A chat model answers the same orders as Decision, so the two can be compared on your kind
          of data. Its connection is separate from the Decision connection in the top bar, and its
          key stays on the lab server.
        </p>
        {renderBody()}
      </div>
    </Section>
  );
}
