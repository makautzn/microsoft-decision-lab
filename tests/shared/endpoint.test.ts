import { describe, expect, it } from 'vitest';
import {
  DECISION_API_PATH,
  DEFAULT_ENDPOINT_POLICY,
  decisionUrl,
  isAbstentionOption,
  normalizeEndpoint,
  parseSuffixList,
  type NormalizedEndpoint,
} from '@shared/index';

function accepted(input: string, policy = DEFAULT_ENDPOINT_POLICY): NormalizedEndpoint {
  const result = normalizeEndpoint(input, policy);
  if (!result.ok) throw new Error(`${input} was rejected: ${result.message}`);
  return result;
}

const loopbackPolicy = { allowedSuffixes: [], allowLoopback: true };

describe('normalizeEndpoint: accepted input', () => {
  it('accepts a resource endpoint unchanged', () => {
    expect(accepted('https://contoso.services.ai.azure.com')).toMatchObject({
      resourceRoot: 'https://contoso.services.ai.azure.com',
      host: 'contoso.services.ai.azure.com',
      stripped: false,
      wasProjectEndpoint: false,
      projectName: null,
      warnings: [],
    });
  });

  it('ignores a trailing slash and surrounding spaces', () => {
    const result = accepted('  https://contoso.services.ai.azure.com/  ');
    expect(result.resourceRoot).toBe('https://contoso.services.ai.azure.com');
    expect(result.stripped).toBe(false);
  });

  it.each(['x.cognitiveservices.azure.com', 'x.openai.azure.com'])('accepts %s', (host) => {
    expect(accepted(`https://${host}`).resourceRoot).toBe(`https://${host}`);
  });

  it('assumes https for a bare host and lowercases it', () => {
    expect(accepted('Contoso.Services.AI.Azure.com').resourceRoot).toBe(
      'https://contoso.services.ai.azure.com',
    );
  });

  it('drops the default port', () => {
    expect(accepted('https://x.services.ai.azure.com:443').resourceRoot).toBe(
      'https://x.services.ai.azure.com',
    );
  });

  it('recognises a project endpoint and reduces it to the resource', () => {
    const result = accepted('https://contoso.services.ai.azure.com/api/projects/fraud-lab');
    expect(result).toMatchObject({
      resourceRoot: 'https://contoso.services.ai.azure.com',
      wasProjectEndpoint: true,
      projectName: 'fraud-lab',
      stripped: true,
    });
    expect(result.warnings.join(' ')).toContain('project endpoint');
  });

  it('removes the Decision path the lab adds itself', () => {
    const result = accepted(`https://contoso.services.ai.azure.com${DECISION_API_PATH}/`);
    expect(result.resourceRoot).toBe('https://contoso.services.ai.azure.com');
    expect(result.warnings.join(' ')).toContain(DECISION_API_PATH);
  });

  it('removes a query and fragment with a warning', () => {
    const result = accepted('https://contoso.services.ai.azure.com/?api-version=1#top');
    expect(result.stripped).toBe(true);
    expect(result.warnings).toHaveLength(1);
  });

  it('accepts host names from a custom suffix list', () => {
    const policy = {
      allowedSuffixes: parseSuffixList('internal.example.com'),
      allowLoopback: false,
    };
    expect(accepted('https://a.internal.example.com', policy).host).toBe('a.internal.example.com');
  });
});

describe('normalizeEndpoint: rejected input', () => {
  it.each([
    ['an empty string', ''],
    ['only spaces', '   '],
    ['a URL that cannot be parsed', 'https://'],
    ['plain http', 'http://contoso.services.ai.azure.com'],
    ['another scheme', 'ftp://contoso.services.ai.azure.com'],
    ['a host outside the allow-list', 'https://evil.com'],
    ['the suffix with nothing before it', 'https://services.ai.azure.com'],
    ['the suffix as a prefix of another host', 'https://contoso.services.ai.azure.com.evil.com'],
    ['the suffix in the path', 'https://evil.com/.services.ai.azure.com'],
    ['a trailing-dot host', 'https://contoso.services.ai.azure.com.'],
    ['credentials in the URL', 'https://user:pass@contoso.services.ai.azure.com'],
    ['a real host hidden in the user name', 'https://contoso.services.ai.azure.com@evil.com'],
    ['a backslash trick', 'https://evil.com\\@contoso.services.ai.azure.com'],
    ['a custom port on an Azure host', 'https://contoso.services.ai.azure.com:8443'],
    ['the cloud metadata address', 'https://169.254.169.254'],
    ['a private address', 'http://10.0.0.5'],
    ['localhost', 'http://localhost:8080'],
    ['a loopback address', 'http://127.0.0.1:8080'],
    ['an IPv6 loopback address', 'http://[::1]:8080'],
  ])('rejects %s', (_label, input) => {
    const result = normalizeEndpoint(input);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('endpoint_rejected');
      expect(result.message).toBeTruthy();
      expect(result.hint).toBeTruthy();
    }
  });

  it('names the host and the accepted suffixes when the host is not allowed', () => {
    const result = normalizeEndpoint('https://evil.com');
    expect(!result.ok && result.message).toContain('evil.com');
    expect(!result.ok && result.hint).toContain('.services.ai.azure.com');
  });

  it('keeps rejecting non-loopback hosts when loopback is allowed', () => {
    expect(normalizeEndpoint('http://evil.com', loopbackPolicy).ok).toBe(false);
    expect(normalizeEndpoint('https://evil.com', loopbackPolicy).ok).toBe(false);
  });
});

describe('normalizeEndpoint: loopback for the mock server', () => {
  it('accepts loopback addresses on any port when allowed', () => {
    expect(accepted('http://127.0.0.1:9000', loopbackPolicy)).toMatchObject({
      resourceRoot: 'http://127.0.0.1:9000',
      host: '127.0.0.1:9000',
    });
    expect(accepted('http://localhost:5000/anything', loopbackPolicy)).toMatchObject({
      resourceRoot: 'http://localhost:5000',
      stripped: true,
    });
    expect(accepted('http://[::1]:7000', loopbackPolicy).resourceRoot).toBe('http://[::1]:7000');
  });

  it('accepts only http and https on loopback', () => {
    expect(normalizeEndpoint('ftp://localhost', loopbackPolicy).ok).toBe(false);
  });
});

describe('parseSuffixList and decisionUrl', () => {
  it('splits on commas, semicolons and whitespace, lowercases and adds the leading dot', () => {
    expect(parseSuffixList('a.example.com, .b.example.com;C.Example.com  d.example.com')).toEqual([
      '.a.example.com',
      '.b.example.com',
      '.c.example.com',
      '.d.example.com',
    ]);
    expect(parseSuffixList(undefined)).toEqual([]);
    expect(parseSuffixList(' , ')).toEqual([]);
  });

  it('appends the Decision path once', () => {
    expect(decisionUrl('https://x.services.ai.azure.com/')).toBe(
      `https://x.services.ai.azure.com${DECISION_API_PATH}`,
    );
    expect(decisionUrl('http://127.0.0.1:9000')).toBe(`http://127.0.0.1:9000${DECISION_API_PATH}`);
  });
});

describe('isAbstentionOption', () => {
  it.each([
    'cannot_tell',
    "can't tell",
    'cant-decide',
    'unable to determine',
    'unknown',
    'Unsure',
    'not sure',
    'insufficient_info',
    'abstain',
  ])('recognises %s', (option) => {
    expect(isAbstentionOption(option)).toBe(true);
  });

  it.each(['billing', 'fraud', 'review', 'approve', 'tell_customer'])(
    'does not flag %s',
    (option) => {
      expect(isAbstentionOption(option)).toBe(false);
    },
  );
});
