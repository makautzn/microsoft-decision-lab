import { describe, expect, it } from 'vitest';
import {
  describeSetup,
  type SetupInput,
  type SetupRow,
} from '../../web/src/tabs/guide/guideStatus';

const input = (overrides: Partial<SetupInput> = {}): SetupInput => ({
  mode: 'live',
  configured: true,
  deployment: 'decision-prod',
  check: { ok: true },
  chatModel: false,
  presenter: false,
  ...overrides,
});

const row = (id: SetupRow['id'], overrides: Partial<SetupInput> = {}): SetupRow => {
  const found = describeSetup(input(overrides)).find((candidate) => candidate.id === id);
  if (!found) throw new Error(`The checklist has no ${id} row.`);
  return found;
};

describe('describeSetup', () => {
  it('lists the connection, the chat model and presenter mode, in that order', () => {
    expect(describeSetup(input()).map((candidate) => candidate.id)).toEqual([
      'connection',
      'chat-model',
      'presenter',
    ]);
  });

  it('states every status in words, whatever the setup', () => {
    const setups: Partial<SetupInput>[] = [
      {},
      { configured: false, check: null },
      { check: null },
      { check: { ok: false } },
      { mode: 'recorded' },
      { chatModel: true, presenter: true },
    ];
    for (const setup of setups) {
      for (const candidate of describeSetup(input(setup))) {
        expect(candidate.name).not.toBe('');
        expect(candidate.status).not.toBe('');
        expect(candidate.detail).not.toBe('');
      }
    }
  });
});

describe('connection row', () => {
  it('names the deployment once a connection test has passed', () => {
    const connection = row('connection');
    expect(connection.status).toBe('Connected to decision-prod');
    expect(connection.tone).toBe('ok');
    expect(connection.action).toBeNull();
  });

  it('shows the deployment exactly as given, so a redacted name stays redacted', () => {
    expect(row('connection', { deployment: '[hidden]' }).status).toBe('Connected to [hidden]');
  });

  it('does not invent a deployment name', () => {
    expect(row('connection', { deployment: null }).status).toBe('Connected');
    expect(row('connection', { deployment: '' }).status).toBe('Connected');
  });

  it('says the lab is not connected and offers connection settings', () => {
    const connection = row('connection', { configured: false, deployment: null, check: null });
    expect(connection.status).toBe('Not connected yet');
    expect(connection.tone).toBe('todo');
    expect(connection.action).toEqual({
      kind: 'open-connection',
      label: 'Open connection settings',
    });
  });

  it('says when settings are saved but have not been tested', () => {
    const connection = row('connection', { check: null });
    expect(connection.status).toBe('Configured, not tested');
    expect(connection.status).not.toMatch(/^Connected/);
    expect(connection.action?.kind).toBe('open-connection');
  });

  it('says when the connection test failed, and does not claim a connection', () => {
    const connection = row('connection', { check: { ok: false } });
    expect(connection.status).toBe('Connection test failed');
    expect(connection.tone).toBe('problem');
    expect(connection.status).not.toMatch(/^Connected/);
    expect(connection.action?.kind).toBe('open-connection');
  });

  it('explains recorded replay and offers a way back to Live', () => {
    const connection = row('connection', { mode: 'recorded' });
    expect(connection.status).toBe('Recorded replay is on');
    expect(connection.detail).toContain('recordings of a real deployment');
    expect(connection.detail).toContain('badged Recorded');
    expect(connection.detail).toContain('Switch to Live to use your own deployment');
    expect(connection.action).toEqual({ kind: 'switch-live', label: 'Switch to Live' });
  });

  it('puts recorded replay first, whatever the connection settings are', () => {
    const setups: Partial<SetupInput>[] = [
      { configured: false, check: null },
      { check: { ok: false } },
      { check: { ok: true } },
    ];
    for (const setup of setups) {
      expect(row('connection', { ...setup, mode: 'recorded' }).status).toBe(
        'Recorded replay is on',
      );
    }
  });
});

describe('chat model row', () => {
  it('says the chat model is configured', () => {
    const chat = row('chat-model', { chatModel: true });
    expect(chat.name).toBe('Chat model for the Hybrid tab');
    expect(chat.status).toBe('Configured');
    expect(chat.tone).toBe('ok');
    expect(chat.action).toBeNull();
  });

  it('says the chat model is not configured, calls it optional and links to the Hybrid tab', () => {
    const chat = row('chat-model', { chatModel: false });
    expect(chat.status).toBe('Not configured');
    expect(chat.tone).toBe('neutral');
    expect(chat.detail).toMatch(/optional/i);
    expect(chat.action).toEqual({ kind: 'link', label: 'Open the Hybrid tab', tab: 'hybrid' });
  });
});

describe('presenter row', () => {
  it('says whether presenter mode is on', () => {
    expect(row('presenter', { presenter: true }).status).toBe('On');
    expect(row('presenter', { presenter: false }).status).toBe('Off');
  });

  it('describes what presenter mode does', () => {
    const presenter = row('presenter');
    expect(presenter.detail).toContain('Larger type');
    expect(presenter.detail).toContain('Hides the endpoint and deployment names');
    expect(presenter.action).toBeNull();
  });
});
