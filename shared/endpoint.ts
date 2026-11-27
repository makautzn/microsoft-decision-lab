import { DECISION_API_PATH } from './constants';

export const RESPONSES_PATH = '/openai/v1/responses';
const CHAT_COMPLETIONS_PATH = '/openai/v1/chat/completions';
export type EndpointService = 'decision' | 'chat';

export const DEFAULT_ALLOWED_SUFFIXES = [
  '.services.ai.azure.com',
  '.cognitiveservices.azure.com',
  '.openai.azure.com',
] as const;

export interface EndpointPolicy {
  /** Host-name suffixes that are accepted, each starting with a dot. */
  allowedSuffixes: readonly string[];
  /** Accept http://localhost, 127.0.0.1 and [::1] on any port. For the local mock server and tests only. */
  allowLoopback: boolean;
}

export const DEFAULT_ENDPOINT_POLICY: EndpointPolicy = {
  allowedSuffixes: DEFAULT_ALLOWED_SUFFIXES,
  allowLoopback: false,
};

export interface NormalizedEndpoint {
  ok: true;
  /** Scheme and host (and port for loopback), without a trailing slash or path. */
  resourceRoot: string;
  /** Connection value shown in the form, retaining an explicitly selected API. */
  endpoint: string;
  requestUrl: string;
  host: string;
  /** The input was a project endpoint (…/api/projects/<name>). */
  wasProjectEndpoint: boolean;
  projectName: string | null;
  /** The input contained a path, query or fragment that was removed. */
  stripped: boolean;
  warnings: string[];
}

export interface RejectedEndpoint {
  ok: false;
  code: 'endpoint_rejected';
  message: string;
  hint: string;
}

export type EndpointResult = NormalizedEndpoint | RejectedEndpoint;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const reject = (message: string, hint: string): RejectedEndpoint => ({
  ok: false,
  code: 'endpoint_rejected',
  message,
  hint,
});

function matchesSuffix(host: string, suffixes: readonly string[]): boolean {
  return suffixes.some((suffix) => {
    const normalized = suffix.startsWith('.') ? suffix : `.${suffix}`;
    return host.length > normalized.length && host.endsWith(normalized);
  });
}

/** Validates the host before selecting one of the lab's known API paths. */
export function normalizeEndpoint(
  input: string,
  policy: EndpointPolicy = DEFAULT_ENDPOINT_POLICY,
  service: EndpointService = 'decision',
): EndpointResult {
  const text = input.trim();
  const example = 'https://<resource-name>.services.ai.azure.com';
  if (text === '')
    return reject('The endpoint is empty.', `Paste the resource endpoint, for example ${example}.`);

  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return reject(
      'That is not a valid URL.',
      `Paste the resource endpoint, for example ${example}.`,
    );
  }

  if (url.username !== '' || url.password !== '') {
    return reject(
      'The endpoint must not contain credentials.',
      'Remove the user name and password from the URL and use the connection settings for keys.',
    );
  }

  const host = url.hostname.toLowerCase();
  const loopback = LOOPBACK_HOSTS.has(host);
  if (loopback && !policy.allowLoopback) {
    return reject(
      'Local addresses are not accepted as an endpoint.',
      `Use your Foundry resource endpoint, for example ${example}.`,
    );
  }
  if (!loopback) {
    if (url.protocol !== 'https:') {
      return reject('The endpoint must use https.', `Use ${example}.`);
    }
    if (host.endsWith('.')) {
      return reject('The host name must not end with a dot.', `Use ${example}.`);
    }
    if (!matchesSuffix(host, policy.allowedSuffixes)) {
      return reject(
        `"${host}" is not an Azure AI host name the lab is allowed to call.`,
        `Accepted host names end with ${policy.allowedSuffixes.join(', ')}. Operators can extend the list with ALLOWED_ENDPOINT_SUFFIXES.`,
      );
    }
    if (url.port !== '') {
      return reject('Custom ports are not accepted for Azure endpoints.', `Use ${example}.`);
    }
  } else if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return reject(
      'Only http and https are accepted.',
      'Use http://127.0.0.1:<port> for the local mock server.',
    );
  }

  const path = url.pathname.replace(/\/+$/, '');
  const responses = service === 'chat' && path === RESPONSES_PATH;
  const resourceRoot = url.origin;
  const endpoint = responses ? `${resourceRoot}${RESPONSES_PATH}` : resourceRoot;
  const projectMatch = /\/api\/projects\/([^/]+)/i.exec(path);
  const warnings: string[] = [];
  const stripped = (!responses && path !== '') || url.search !== '' || url.hash !== '';
  if (projectMatch) {
    warnings.push(
      'This is a project endpoint. The lab calls the resource endpoint instead (the same host without the /api/projects path).',
    );
  } else if (path.toLowerCase().endsWith(DECISION_API_PATH)) {
    warnings.push(`The ${DECISION_API_PATH} path was removed: the lab adds it automatically.`);
  } else if (responses && stripped) {
    warnings.push('The query and fragment were removed from the Responses endpoint.');
  } else if (stripped) {
    warnings.push(
      'The path, query and fragment were removed: only the resource endpoint is needed.',
    );
  }

  return {
    ok: true,
    resourceRoot,
    endpoint,
    requestUrl:
      service === 'decision'
        ? decisionUrl(resourceRoot)
        : responses
          ? endpoint
          : `${resourceRoot}${CHAT_COMPLETIONS_PATH}`,
    host: url.host,
    wasProjectEndpoint: projectMatch !== null,
    projectName: projectMatch?.[1] ? decodeURIComponent(projectMatch[1]) : null,
    stripped,
    warnings,
  };
}

export function decisionUrl(resourceRoot: string): string {
  return `${resourceRoot.replace(/\/+$/, '')}${DECISION_API_PATH}`;
}

/** Parses ALLOWED_ENDPOINT_SUFFIXES style input ("a.example.com, .b.example.com"). */
export function parseSuffixList(value: string | undefined): string[] {
  return (value ?? '')
    .split(/[\s,;]+/)
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0)
    .map((part) => (part.startsWith('.') ? part : `.${part}`));
}
