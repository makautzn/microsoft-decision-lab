/** What the lab must keep out of anything it prints or saves from a live check. */
export interface ScrubInput {
  /** The resource root, such as https://my-resource.services.ai.azure.com. */
  endpoint: string;
  deployment: string;
  tenantId: string | null;
  /** API keys. Masked wherever they appear. */
  secrets: readonly string[];
}

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Names that a longer word may contain without being the name itself. */
const NAME_BOUNDARY_BEFORE = '(?<![A-Za-z0-9_-])';
const NAME_BOUNDARY_AFTER = '(?![A-Za-z0-9_-])';

interface Candidate {
  text: string;
  label: string;
  /** Whole-name match, so a deployment called "decision" leaves "Microsoft-Decision-1.1" alone. */
  isName: boolean;
}

function hostOf(endpoint: string): string | null {
  try {
    return new URL(endpoint).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** The kind of host the endpoint is, without saying which one: a known Azure suffix, loopback, or other. */
export function hostClass(endpoint: string, allowedSuffixes: readonly string[]): string {
  const host = hostOf(endpoint);
  if (host === null) return 'unknown';
  if (LOOPBACK_HOSTS.has(host)) return 'loopback';
  const suffix = allowedSuffixes.find((candidate) => host.endsWith(candidate.toLowerCase()));
  return suffix ? `*${suffix}` : 'other';
}

/** Patterns that identify a resource, a person or a credential whatever the configuration says. */
const GENERIC_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[token]'],
  [/Bearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [token]'],
  [/\/subscriptions\/[^\s"',;)]+/gi, '[resource id]'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[user]'],
];

/**
 * Builds the function that takes the endpoint, the resource and deployment names, the tenant and every key
 * out of text that came back from the service. Service messages sometimes repeat what the request named.
 */
export function makeScrubber(input: ScrubInput): (text: string) => string {
  const host = hostOf(input.endpoint);
  const candidates: Candidate[] = [];
  const add = (
    text: string | null | undefined,
    label: string,
    isName: boolean,
    minLength: number,
  ): void => {
    const value = text?.trim();
    if (value && value.length >= minLength) candidates.push({ text: value, label, isName });
  };

  const endpoint = input.endpoint.trim().replace(/\/+$/, '');
  if (host !== null && !LOOPBACK_HOSTS.has(host)) {
    add(endpoint, '[endpoint]', false, 8);
    add(host, '[host]', false, 4);
    // The first label is the resource name; an address has no such name.
    if (!/^[0-9.]+$/.test(host)) add(host.split('.')[0], '[resource]', true, 4);
  }
  add(input.deployment, '[deployment]', true, 3);
  add(input.tenantId, '[tenant]', false, 8);

  candidates.sort((a, b) => b.text.length - a.text.length);
  const labels = new Map(
    candidates.map((candidate) => [candidate.text.toLowerCase(), candidate.label] as const),
  );
  const alternatives = candidates.map((candidate) => {
    const body = escapeRegExp(candidate.text);
    return candidate.isName ? `${NAME_BOUNDARY_BEFORE}${body}${NAME_BOUNDARY_AFTER}` : body;
  });
  const configured = alternatives.length > 0 ? new RegExp(alternatives.join('|'), 'gi') : null;

  const keys = [...new Set(input.secrets.filter((secret) => secret.length >= 6))].sort(
    (a, b) => b.length - a.length,
  );
  const keyPattern = keys.length > 0 ? new RegExp(keys.map(escapeRegExp).join('|'), 'g') : null;

  return (text: string): string => {
    let scrubbed = text;
    if (keyPattern) scrubbed = scrubbed.replace(keyPattern, '[redacted]');
    for (const [pattern, replacement] of GENERIC_PATTERNS)
      scrubbed = scrubbed.replace(pattern, replacement);
    if (configured) {
      scrubbed = scrubbed.replace(
        configured,
        (match) => labels.get(match.toLowerCase()) ?? '[redacted]',
      );
    }
    return scrubbed;
  };
}

/** Applies the scrubber to every string inside a value, keys included. */
export function scrubDeep<T>(value: T, scrub: (text: string) => string): T {
  if (typeof value === 'string') return scrub(value) as T;
  if (Array.isArray(value)) return value.map((item: unknown) => scrubDeep(item, scrub)) as T;
  if (typeof value === 'object' && value !== null) {
    const copy: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) copy[scrub(key)] = scrubDeep(item, scrub);
    return copy as T;
  }
  return value;
}
