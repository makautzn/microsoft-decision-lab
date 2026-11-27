import {
  ConnectionInputSchema,
  normalizeEndpoint,
  type AuthKind,
  type ConnectionInput,
  type ConnectionStatus,
  type EndpointService,
} from '@shared/index';

export interface ConnectionFormValues {
  endpoint: string;
  deployment: string;
  authKind: AuthKind;
  tenantId: string;
  apiKey: string;
}

export type ConnectionField = 'endpoint' | 'deployment' | 'tenantId' | 'apiKey';
export type ConnectionFieldErrors = Partial<Record<ConnectionField, string>>;

export type ConnectionValidation =
  { ok: true; input: ConnectionInput } | { ok: false; errors: ConnectionFieldErrors };

/** Under the API key field while the lab server already holds a key. */
export const KEY_ON_SERVER_HINT =
  'A key is set on the lab server. Enter it again to replace it, or when you change the endpoint or deployment.';

/** Seeds the form from what the server has. The API key is never sent back, so it always starts empty. */
export function initialFormValues(connection: ConnectionStatus): ConnectionFormValues {
  return {
    endpoint: connection.endpoint ?? '',
    deployment: connection.deployment ?? '',
    authKind: connection.authKind ?? 'entra',
    tenantId: connection.tenantId ?? '',
    apiKey: '',
  };
}

export function buildConnectionInput(values: ConnectionFormValues): unknown {
  const auth =
    values.authKind === 'apiKey'
      ? { kind: 'apiKey', apiKey: values.apiKey }
      : {
          kind: 'entra',
          ...(values.tenantId.trim() !== '' ? { tenantId: values.tenantId.trim() } : {}),
        };
  return { endpoint: values.endpoint.trim(), deployment: values.deployment.trim(), auth };
}

const FIELD_BY_PATH: Record<string, ConnectionField> = {
  endpoint: 'endpoint',
  deployment: 'deployment',
  'auth.tenantId': 'tenantId',
  'auth.apiKey': 'apiKey',
};

/** Checks the form the way the server will, with messages that name the field and the fix. */
export function validateConnectionForm(values: ConnectionFormValues): ConnectionValidation {
  const errors: ConnectionFieldErrors = {};
  if (values.endpoint.trim() === '')
    errors.endpoint = 'Enter the endpoint of your Foundry resource.';
  if (values.deployment.trim() === '')
    errors.deployment = 'Enter the name you gave the deployment.';
  if (values.authKind === 'apiKey' && values.apiKey === '')
    errors.apiKey = 'Enter the API key, or choose Microsoft Entra ID.';

  const parsed = ConnectionInputSchema.safeParse(buildConnectionInput(values));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = FIELD_BY_PATH[issue.path.join('.')];
      if (field && errors[field] === undefined) errors[field] = issue.message;
    }
  }
  if (Object.keys(errors).length > 0 || !parsed.success) return { ok: false, errors };
  return { ok: true, input: parsed.data };
}

/** Whether saving would change what the server holds. */
export function isFormDirty(
  values: ConnectionFormValues,
  connection: ConnectionStatus,
  service: EndpointService = 'decision',
): boolean {
  if (!connection.configured) return true;
  const typed = normalizeEndpoint(values.endpoint, undefined, service);
  const sameEndpoint = typed.ok
    ? typed.endpoint === connection.endpoint
    : values.endpoint.trim() === (connection.endpoint ?? '');
  if (!sameEndpoint) return true;
  if (values.deployment.trim() !== (connection.deployment ?? '')) return true;
  if (values.authKind !== connection.authKind) return true;
  if (values.authKind === 'apiKey') return values.apiKey !== '';
  return values.tenantId.trim() !== (connection.tenantId ?? '');
}

export interface EndpointHint {
  tone: 'none' | 'ok' | 'warning';
  message: string;
}

/**
 * Advisory only: the lab server applies the final allow-list, which the browser cannot see
 * (an operator may have added host suffixes or allowed the local mock server).
 */
export function describeEndpoint(
  endpoint: string,
  service: EndpointService = 'decision',
): EndpointHint {
  if (endpoint.trim() === '') return { tone: 'none', message: '' };
  const result = normalizeEndpoint(endpoint, undefined, service);
  if (!result.ok) return { tone: 'warning', message: `${result.message} ${result.hint}` };
  if (result.wasProjectEndpoint) {
    return {
      tone: 'ok',
      message: `Project endpoint detected${result.projectName ? ` (${result.projectName})` : ''}. The lab will call ${result.resourceRoot} instead.`,
    };
  }
  if (result.stripped)
    return {
      tone: 'ok',
      message: `The lab will call ${result.endpoint}. The rest of the URL is not needed.`,
    };
  return { tone: 'ok', message: `The lab will call ${result.endpoint}.` };
}
