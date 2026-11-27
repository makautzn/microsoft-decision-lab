import {
  ConnectionInputSchema,
  ENTRA_SCOPE,
  decisionUrl,
  labError,
  normalizeEndpoint,
  truncate,
  type ConnectionInput,
  type ConnectionStatus,
  type EndpointPolicy,
  type LabError,
} from '@shared/index';
import { LabException } from './lab-exception';

export interface AccessToken {
  token: string;
  expiresOnTimestamp: number;
}

/** The slice of an Azure credential the lab needs; DefaultAzureCredential satisfies it. */
export interface TokenCredential {
  getToken(scope: string): Promise<AccessToken | null>;
}

export type CredentialFactory = (options: {
  tenantId?: string;
}) => TokenCredential | Promise<TokenCredential>;

export interface ResolvedConnection {
  /** Full URL the service is called at. */
  url: string;
  deployment: string;
  authHeaders(): Promise<Record<string, string>>;
}

export type ConnectionSetResult =
  { ok: true; status: ConnectionStatus } | { ok: false; error: LabError };

/** Wording that names the service in messages, so the Decision and chat connections share one store. */
export interface ConnectionCopy {
  /** Reads as "No <service> connection is set up yet." */
  service: string;
  /** Prefix of the environment variables that can preset the connection. */
  envPrefix: string;
  notConfiguredHint: string;
}

export const DECISION_COPY: ConnectionCopy = {
  service: 'Decision service',
  envPrefix: 'DECISION',
  notConfiguredHint:
    'Open Connection and enter the endpoint, deployment and sign-in method, or switch to Recorded mode.',
};

export const LLM_COPY: ConnectionCopy = {
  service: 'chat model',
  envPrefix: 'LLM',
  notConfiguredHint:
    'Enter the chat model endpoint, deployment and sign-in method first. The chat model is optional: only the Hybrid and Pipeline tabs use it.',
};

export interface ConnectionStoreOptions {
  policy: EndpointPolicy;
  /** Connection from environment variables; the fallback when nothing was entered in the UI. */
  env: ConnectionInput | null;
  credentialFactory?: CredentialFactory;
  now?: () => number;
  /** Defaults to the Decision service wording. */
  copy?: ConnectionCopy;
  /** Builds the URL calls go to from the resource root. Defaults to the Decision endpoint. */
  urlFor?: (resourceRoot: string) => string;
}

interface ActiveConnection {
  source: 'env' | 'ui';
  resourceRoot: string;
  deployment: string;
  auth: ConnectionInput['auth'];
  warnings: string[];
  normalizedFrom: string | null;
}

const TOKEN_REFRESH_MARGIN_MS = 5 * 60_000;

/**
 * How long one developer sign-in tool (Azure CLI, Azure PowerShell, Azure Developer CLI) may take to
 * hand over a token. Without a limit, a tool that waits for an interactive sign-in, such as `az`
 * asked for a tenant it holds no token for, blocks the lab for good. After the limit the next tool
 * is tried.
 */
const CREDENTIAL_PROCESS_TIMEOUT_MS = 15_000;

const defaultCredentialFactory: CredentialFactory = async ({ tenantId }) => {
  const { DefaultAzureCredential } = await import('@azure/identity');
  return new DefaultAzureCredential({
    processTimeoutInMs: CREDENTIAL_PROCESS_TIMEOUT_MS,
    ...(tenantId ? { tenantId } : {}),
  });
};

function credentialError(failure: unknown, tenantId: string | undefined): LabError {
  const name = failure instanceof Error ? failure.name : '';
  const rawMessage = failure instanceof Error ? failure.message : String(failure);
  const detail = truncate(rawMessage.replace(/\s+/g, ' ').trim(), 600);
  const signIn = tenantId ? `az login --tenant ${tenantId}` : 'az login';
  const message =
    name === 'AuthenticationError'
      ? 'Microsoft Entra ID rejected the sign-in.'
      : 'No Microsoft Entra ID sign-in is available on this computer.';
  const hint =
    name === 'AuthenticationError'
      ? `Run \`${signIn}\` again, check the tenant ID in the connection settings, or use an API key instead.`
      : `Run \`${signIn}\` in a terminal, or use an API key instead. If you belong to several tenants, set the tenant ID in the connection settings.`;
  return labError('credential_unavailable', message, { hint, ...(detail ? { detail } : {}) });
}

const sameEndpoint = (typed: string, resourceRoot: string): boolean =>
  typed.trim().replace(/\/+$/, '').toLowerCase() === resourceRoot.toLowerCase();

/**
 * Holds the one active connection in memory. The API key never leaves this object: status() reports
 * only `apiKeySet`, and secrets() exists solely so callers can redact it from text.
 */
export class ConnectionStore {
  private readonly policy: EndpointPolicy;
  private readonly factory: CredentialFactory;
  private readonly now: () => number;
  private readonly copy: ConnectionCopy;
  private readonly urlFor: (resourceRoot: string) => string;
  private readonly envConnection: ActiveConnection | null;
  private readonly envWarnings: string[] = [];
  private uiConnection: ActiveConnection | null = null;
  private credential: { tenantKey: string; instance: TokenCredential } | null = null;
  private cachedToken: { tenantKey: string; token: string; refreshAt: number } | null = null;
  private pendingToken: { tenantKey: string; promise: Promise<string> } | null = null;

  constructor(options: ConnectionStoreOptions) {
    this.policy = options.policy;
    this.factory = options.credentialFactory ?? defaultCredentialFactory;
    this.now = options.now ?? Date.now;
    this.copy = options.copy ?? DECISION_COPY;
    this.urlFor = options.urlFor ?? decisionUrl;
    this.envConnection = options.env ? this.fromEnvironment(options.env) : null;
  }

  private fromEnvironment(input: ConnectionInput): ActiveConnection | null {
    const { envPrefix } = this.copy;
    const parsed = ConnectionInputSchema.safeParse(input);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      const where = first?.path.length
        ? ` (${first.path.map(String).join('.')}: ${first.message})`
        : '';
      this.envWarnings.push(
        `The ${envPrefix}_* environment settings were ignored because they are not valid${where}.`,
      );
      return null;
    }
    const normalized = normalizeEndpoint(parsed.data.endpoint, this.policy);
    if (!normalized.ok) {
      this.envWarnings.push(
        `${envPrefix}_ENDPOINT was ignored: ${normalized.message} ${normalized.hint}`,
      );
      return null;
    }
    return {
      source: 'env',
      resourceRoot: normalized.resourceRoot,
      deployment: parsed.data.deployment,
      auth: parsed.data.auth,
      warnings: normalized.warnings,
      normalizedFrom: sameEndpoint(parsed.data.endpoint, normalized.resourceRoot)
        ? null
        : parsed.data.endpoint.trim(),
    };
  }

  private current(): ActiveConnection | null {
    return this.uiConnection ?? this.envConnection;
  }

  status(): ConnectionStatus {
    const active = this.current();
    if (!active) {
      return {
        configured: false,
        endpoint: null,
        deployment: null,
        authKind: null,
        tenantId: null,
        apiKeySet: false,
        source: null,
        warnings: [...this.envWarnings],
        normalizedFrom: null,
      };
    }
    return {
      configured: true,
      endpoint: active.resourceRoot,
      deployment: active.deployment,
      authKind: active.auth.kind,
      tenantId: active.auth.kind === 'entra' ? (active.auth.tenantId ?? null) : null,
      apiKeySet: active.auth.kind === 'apiKey',
      source: active.source,
      warnings: [...active.warnings],
      normalizedFrom: active.normalizedFrom,
    };
  }

  set(input: ConnectionInput): ConnectionSetResult {
    const normalized = normalizeEndpoint(input.endpoint, this.policy);
    if (!normalized.ok) {
      return {
        ok: false,
        error: labError('endpoint_rejected', normalized.message, { hint: normalized.hint }),
      };
    }
    this.uiConnection = {
      source: 'ui',
      resourceRoot: normalized.resourceRoot,
      deployment: input.deployment,
      auth: input.auth,
      warnings: normalized.warnings,
      normalizedFrom: sameEndpoint(input.endpoint, normalized.resourceRoot)
        ? null
        : input.endpoint.trim(),
    };
    return { ok: true, status: this.status() };
  }

  /** Drops what was entered in the UI and falls back to the environment connection, if any. */
  clear(): ConnectionStatus {
    this.uiConnection = null;
    return this.status();
  }

  resolve(): ResolvedConnection {
    const active = this.current();
    if (!active) {
      throw new LabException(
        labError('not_configured', `No ${this.copy.service} connection is set up yet.`, {
          hint: this.copy.notConfiguredHint,
        }),
      );
    }
    return {
      url: this.urlFor(active.resourceRoot),
      deployment: active.deployment,
      authHeaders: () => this.authHeaders(active),
    };
  }

  /** Forgets the cached Entra token, e.g. after the service answered 401. */
  invalidateAuth(): void {
    this.cachedToken = null;
  }

  /** Secrets currently held, for redacting them from text that must never contain them. */
  secrets(): string[] {
    const secrets: string[] = [];
    for (const connection of [this.uiConnection, this.envConnection]) {
      if (connection && connection.auth.kind === 'apiKey') secrets.push(connection.auth.apiKey);
    }
    if (this.cachedToken) secrets.push(this.cachedToken.token);
    return secrets;
  }

  private async authHeaders(active: ActiveConnection): Promise<Record<string, string>> {
    if (active.auth.kind === 'apiKey') return { 'api-key': active.auth.apiKey };
    const token = await this.entraToken(active.auth.tenantId);
    return { Authorization: `Bearer ${token}` };
  }

  private entraToken(tenantId: string | undefined): Promise<string> {
    const tenantKey = tenantId ?? '';
    if (
      this.cachedToken &&
      this.cachedToken.tenantKey === tenantKey &&
      this.cachedToken.refreshAt > this.now()
    ) {
      return Promise.resolve(this.cachedToken.token);
    }
    if (this.pendingToken && this.pendingToken.tenantKey === tenantKey)
      return this.pendingToken.promise;

    const promise: Promise<string> = this.requestToken(tenantId)
      .then((access) => {
        const refreshAt = Number.isFinite(access.expiresOnTimestamp)
          ? access.expiresOnTimestamp - TOKEN_REFRESH_MARGIN_MS
          : 0;
        this.cachedToken = { tenantKey, token: access.token, refreshAt };
        return access.token;
      })
      .finally(() => {
        if (this.pendingToken?.promise === promise) this.pendingToken = null;
      });
    this.pendingToken = { tenantKey, promise };
    return promise;
  }

  private async requestToken(tenantId: string | undefined): Promise<AccessToken> {
    try {
      const tenantKey = tenantId ?? '';
      if (this.credential?.tenantKey !== tenantKey) {
        const instance = await this.factory(tenantId ? { tenantId } : {});
        this.credential = { tenantKey, instance };
      }
      const access = await this.credential.instance.getToken(ENTRA_SCOPE);
      if (!access?.token) throw new Error('The credential returned no access token.');
      return access;
    } catch (failure) {
      throw new LabException(credentialError(failure, tenantId));
    }
  }
}
