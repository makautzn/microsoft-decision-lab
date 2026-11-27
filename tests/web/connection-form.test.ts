import { describe, expect, it } from 'vitest';
import type { ConnectionStatus } from '@shared/index';
import {
  describeEndpoint,
  initialFormValues,
  isFormDirty,
  validateConnectionForm,
  type ConnectionFormValues,
} from '../../web/src/shell/connectionForm';
import { describeConnection, pickBanner } from '../../web/src/shell/status';

const saved: ConnectionStatus = {
  configured: true,
  endpoint: 'https://contoso.services.ai.azure.com',
  deployment: 'decision',
  authKind: 'entra',
  tenantId: null,
  apiKeySet: false,
  source: 'ui',
  warnings: [],
  normalizedFrom: null,
};

const empty: ConnectionStatus = {
  configured: false,
  endpoint: null,
  deployment: null,
  authKind: null,
  tenantId: null,
  apiKeySet: false,
  source: null,
  warnings: [],
  normalizedFrom: null,
};

const valid: ConnectionFormValues = {
  endpoint: 'https://contoso.services.ai.azure.com',
  deployment: 'decision',
  authKind: 'entra',
  tenantId: '',
  apiKey: '',
};

describe('connection form', () => {
  it('starts empty, on Entra, when nothing is configured', () => {
    expect(initialFormValues(empty)).toEqual({
      endpoint: '',
      deployment: '',
      authKind: 'entra',
      tenantId: '',
      apiKey: '',
    });
  });

  it('seeds from the server but never invents an API key', () => {
    const values = initialFormValues({ ...saved, authKind: 'apiKey', apiKeySet: true });
    expect(values.authKind).toBe('apiKey');
    expect(values.apiKey).toBe('');
  });

  it('accepts a complete Entra connection and drops an empty tenant', () => {
    const result = validateConnectionForm(valid);
    expect(result).toEqual({
      ok: true,
      input: { endpoint: valid.endpoint, deployment: 'decision', auth: { kind: 'entra' } },
    });
  });

  it('keeps a tenant ID when one is given', () => {
    const result = validateConnectionForm({ ...valid, tenantId: ' contoso.onmicrosoft.com ' });
    expect(result.ok && result.input.auth).toEqual({
      kind: 'entra',
      tenantId: 'contoso.onmicrosoft.com',
    });
  });

  it('names every missing field', () => {
    const result = validateConnectionForm({
      endpoint: ' ',
      deployment: '',
      authKind: 'apiKey',
      tenantId: '',
      apiKey: '',
    });
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(Object.keys(result.errors).sort()).toEqual(['apiKey', 'deployment', 'endpoint']);
  });

  it('maps schema failures to their field', () => {
    const result = validateConnectionForm({
      ...valid,
      deployment: 'bad name!',
      tenantId: 'not a tenant',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.deployment).toMatch(/letters, digits/);
      expect(result.errors.tenantId).toMatch(/tenant ID/);
    }
  });

  it('requires an API key only for key authentication', () => {
    expect(
      validateConnectionForm({ ...valid, authKind: 'apiKey', apiKey: 'k'.repeat(32) }).ok,
    ).toBe(true);
    expect(validateConnectionForm({ ...valid, authKind: 'apiKey', apiKey: '' }).ok).toBe(false);
  });

  it('is dirty when nothing is saved, and clean when the form matches', () => {
    expect(isFormDirty(valid, empty)).toBe(true);
    expect(isFormDirty(valid, saved)).toBe(false);
  });

  it('treats an equivalent endpoint spelling as unchanged', () => {
    expect(isFormDirty({ ...valid, endpoint: 'contoso.services.ai.azure.com/' }, saved)).toBe(
      false,
    );
  });

  it('is dirty after changing the deployment, the auth kind, the tenant or typing a key', () => {
    expect(isFormDirty({ ...valid, deployment: 'other' }, saved)).toBe(true);
    expect(isFormDirty({ ...valid, authKind: 'apiKey' }, saved)).toBe(true);
    expect(isFormDirty({ ...valid, tenantId: 'contoso.onmicrosoft.com' }, saved)).toBe(true);
    expect(
      isFormDirty(
        { ...valid, authKind: 'apiKey', apiKey: 'secret' },
        { ...saved, authKind: 'apiKey', apiKeySet: true },
      ),
    ).toBe(true);
    expect(
      isFormDirty(
        { ...valid, authKind: 'apiKey' },
        { ...saved, authKind: 'apiKey', apiKeySet: true },
      ),
    ).toBe(false);
  });
});

describe('endpoint hint', () => {
  it('stays quiet while the field is empty', () => {
    expect(describeEndpoint('  ')).toEqual({ tone: 'none', message: '' });
  });

  it('shows what the lab will call, and explains a project endpoint', () => {
    expect(describeEndpoint('https://contoso.services.ai.azure.com').message).toBe(
      'The lab will call https://contoso.services.ai.azure.com.',
    );
    const project = describeEndpoint('https://contoso.services.ai.azure.com/api/projects/demo');
    expect(project.tone).toBe('ok');
    expect(project.message).toMatch(/Project endpoint detected \(demo\)/);
  });

  it('warns, without blocking, about hosts the default policy refuses', () => {
    const hint = describeEndpoint('https://example.com');
    expect(hint.tone).toBe('warning');
    expect(hint.message).toMatch(/not an Azure AI host name/);
  });
});

describe('connection status', () => {
  it('labels every state in words, so colour is never the only signal', () => {
    const base = { configured: true, check: null };
    expect(describeConnection({ mode: 'recorded', ...base }).label).toBe('Offline');
    expect(describeConnection({ mode: 'live', configured: false, check: null }).label).toBe(
      'Not connected',
    );
    expect(describeConnection({ mode: 'live', ...base }).label).toBe('Configured');
    expect(
      describeConnection({
        mode: 'live',
        configured: true,
        check: { ok: true, latencyMs: 412.4, responseModel: null },
      }),
    ).toMatchObject({
      tone: 'ok',
      label: 'Connected',
      detail: 'The last test answered in 412 ms.',
    });
    expect(
      describeConnection({
        mode: 'live',
        configured: true,
        check: { ok: false, error: { code: 'unauthorized', message: 'Token rejected.' } },
      }),
    ).toMatchObject({ tone: 'error', label: 'Connection failed', detail: 'Token rejected.' });
  });
});

describe('status banner', () => {
  const base = {
    mode: 'live',
    configured: true,
    recordedCount: 0,
    sampleCount: 5,
    tab: 'playground',
  } as const;

  it('asks for a connection only in Live mode without one', () => {
    expect(pickBanner({ ...base, configured: false })).toBe('connect');
    expect(pickBanner(base)).toBeNull();
  });

  it('warns when Recorded mode has nothing to replay, and otherwise explains the mode', () => {
    expect(pickBanner({ ...base, mode: 'recorded', sampleCount: 0 })).toBe('no-recordings');
    expect(pickBanner({ ...base, mode: 'recorded' })).toBe('recorded-info');
    expect(pickBanner({ ...base, mode: 'recorded', sampleCount: 0, recordedCount: 2 })).toBe(
      'recorded-info',
    );
  });

  it('stays out of the way on the pages that explain or set up the connection', () => {
    expect(pickBanner({ ...base, configured: false, tab: 'guide' })).toBeNull();
    expect(pickBanner({ ...base, mode: 'recorded', tab: 'deploy' })).toBeNull();
  });
});
