import {
  Button,
  Link,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { DismissRegular } from '@fluentui/react-icons';
import { matchTroubleshooting, type LabError, type LabErrorCode } from '@shared/index';
import { formatHash } from '../nav';
import { useSession } from '../shell/SessionContext';
import { useShell } from '../shell/ShellContext';

const TITLES: Record<LabErrorCode, string> = {
  bad_request: 'The service rejected the request shape',
  unauthorized: 'The credential was rejected',
  forbidden: 'This identity cannot call the deployment',
  not_found: 'Endpoint or deployment not found',
  unprocessable: 'The deployment name or a question was not accepted',
  rate_limited: 'Rate limit reached',
  upstream_error: 'The Decision service reported an error',
  invalid_response: 'The answer came back in an unexpected shape',
  timeout: 'The call timed out',
  network: 'The service could not be reached',
  credential_unavailable: 'No Azure credential is available',
  not_configured: 'No connection is configured',
  invalid_request: 'Fix the request before sending it',
  endpoint_rejected: 'This endpoint is not allowed',
  payload_too_large: 'The request is too large',
  recording_miss: 'This request was not recorded',
  lab_session_invalid: 'The lab was restarted',
  lab_origin_rejected: 'The lab blocked a request from another origin',
  lab_host_rejected: 'The lab blocked a request to an unexpected host name',
  cancelled: 'Cancelled',
  internal: 'Something went wrong inside the lab',
};

const WARNING_CODES: ReadonlySet<LabErrorCode> = new Set([
  'rate_limited',
  'not_configured',
  'recording_miss',
  'lab_session_invalid',
  'invalid_request',
]);

export function titleForError(code: LabErrorCode): string {
  return TITLES[code];
}

const useStyles = makeStyles({
  extra: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXS,
    marginTop: tokens.spacingVerticalXS,
  },
  issues: {
    margin: 0,
    paddingLeft: tokens.spacingHorizontalXL,
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  path: { fontFamily: tokens.fontFamilyMonospace, fontSize: tokens.fontSizeBase200 },
  summary: { color: tokens.colorNeutralForeground2 },
  facts: {
    display: 'grid',
    gridTemplateColumns: 'max-content 1fr',
    columnGap: tokens.spacingHorizontalM,
    rowGap: '2px',
    margin: `${tokens.spacingVerticalXS} 0 0`,
  },
  term: { color: tokens.colorNeutralForeground3 },
  value: { margin: 0, overflowWrap: 'anywhere', fontVariantNumeric: 'tabular-nums' },
  detail: {
    margin: `${tokens.spacingVerticalXS} 0 0`,
    maxHeight: '160px',
    overflow: 'auto',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground2,
  },
});

export interface ErrorNoticeProps {
  error: LabError;
  /** Adds a Retry button. */
  onRetry?: () => void;
  /** Adds a dismiss button. */
  onDismiss?: () => void;
  /** Replaces the standard headline for this error code. */
  title?: string;
}

const MAX_ISSUES = 8;

export function ErrorNotice({ error, onRetry, onDismiss, title }: ErrorNoticeProps) {
  const styles = useStyles();
  const shell = useShell();
  const session = useSession();
  const entry = matchTroubleshooting(error);
  const issues = error.issues ?? [];
  const intent =
    error.code === 'cancelled' ? 'info' : WARNING_CODES.has(error.code) ? 'warning' : 'error';

  async function switchToLive() {
    const result = await session.setMode('live');
    if (!result.ok) shell.setNotice(result.error);
  }

  return (
    <MessageBar intent={intent} layout="multiline">
      <MessageBarBody>
        <MessageBarTitle>{title ?? TITLES[error.code]}</MessageBarTitle>
        {error.message}
        <div className={styles.extra}>
          {error.hint && <span>{error.hint}</span>}
          {error.code === 'rate_limited' && error.retryAfterMs !== undefined && (
            <span>
              The service asked to wait about {Math.max(1, Math.ceil(error.retryAfterMs / 1000))} s
              before the next call.
            </span>
          )}
          {issues.length > 0 && (
            <ul className={styles.issues}>
              {issues.slice(0, MAX_ISSUES).map((issue, index) => (
                <li key={`${issue.code}:${issue.path}:${index}`}>
                  {issue.path && <span className={styles.path}>{issue.path}</span>} {issue.message}
                  {issue.fix && <> {issue.fix}</>}
                </li>
              ))}
              {issues.length > MAX_ISSUES && <li>…and {issues.length - MAX_ISSUES} more.</li>}
            </ul>
          )}
          {entry && (
            <span>
              <Link href={formatHash('deploy', { topic: entry.id })}>
                Troubleshooting: {entry.title}
              </Link>
            </span>
          )}
          <details>
            <summary className={styles.summary}>Technical details</summary>
            <dl className={styles.facts}>
              <dt className={styles.term}>Code</dt>
              <dd className={styles.value}>{error.code}</dd>
              {error.status !== undefined && (
                <>
                  <dt className={styles.term}>HTTP status</dt>
                  <dd className={styles.value}>{error.status}</dd>
                </>
              )}
              {error.attempts !== undefined && (
                <>
                  <dt className={styles.term}>Attempts</dt>
                  <dd className={styles.value}>{error.attempts}</dd>
                </>
              )}
              {error.requestId && (
                <>
                  <dt className={styles.term}>Request ID</dt>
                  <dd className={styles.value}>{error.requestId}</dd>
                </>
              )}
            </dl>
            {error.detail && <pre className={styles.detail}>{error.detail}</pre>}
          </details>
        </div>
      </MessageBarBody>
      <MessageBarActions
        containerAction={
          onDismiss ? (
            <Button
              appearance="transparent"
              aria-label="Dismiss"
              icon={<DismissRegular />}
              onClick={onDismiss}
            />
          ) : undefined
        }
      >
        {error.code === 'not_configured' && !shell.connectionOpen && (
          <Button onClick={shell.openConnection}>Open connection</Button>
        )}
        {error.code === 'recording_miss' && (
          <Button onClick={() => void switchToLive()}>Switch to Live</Button>
        )}
        {onRetry && <Button onClick={onRetry}>Try again</Button>}
      </MessageBarActions>
    </MessageBar>
  );
}
