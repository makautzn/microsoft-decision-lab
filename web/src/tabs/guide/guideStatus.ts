import type { LabMode } from '@shared/index';
import type { TabId } from '../../nav';

export type SetupTone = 'ok' | 'todo' | 'problem' | 'neutral';

export type SetupAction =
  | { kind: 'open-connection'; label: string }
  | { kind: 'switch-live'; label: string }
  | { kind: 'link'; label: string; tab: TabId };

export interface SetupRow {
  id: 'connection' | 'chat-model' | 'presenter';
  name: string;
  /** The state in words, so a row never depends on colour or an icon. */
  status: string;
  tone: SetupTone;
  detail: string;
  action: SetupAction | null;
}

export interface SetupInput {
  mode: LabMode;
  configured: boolean;
  /** Shown as given, so pass it through `redact` first and presenter mode keeps it hidden. */
  deployment: string | null;
  /** The last connection test, or null while there has not been one. */
  check: { ok: boolean } | null;
  chatModel: boolean;
  presenter: boolean;
}

const OPEN_CONNECTION: SetupAction = { kind: 'open-connection', label: 'Open connection settings' };

function connectionRow(input: SetupInput): SetupRow {
  const base = { id: 'connection', name: 'Connection' } as const;
  if (input.mode === 'recorded') {
    return {
      ...base,
      status: 'Recorded replay is on',
      tone: 'neutral',
      detail:
        'Answers come from recordings of a real deployment, badged Recorded. Switch to Live to use your own deployment.',
      action: { kind: 'switch-live', label: 'Switch to Live' },
    };
  }
  if (!input.configured) {
    return {
      ...base,
      status: 'Not connected yet',
      tone: 'todo',
      detail:
        'Add your endpoint and deployment name in connection settings, or choose Recorded in the Answer source control.',
      action: OPEN_CONNECTION,
    };
  }
  if (input.check === null) {
    return {
      ...base,
      status: 'Configured, not tested',
      tone: 'todo',
      detail:
        'Connection settings exist but have not been tested. Open them and run the connection test.',
      action: OPEN_CONNECTION,
    };
  }
  if (!input.check.ok) {
    return {
      ...base,
      status: 'Connection test failed',
      tone: 'problem',
      detail:
        'Open connection settings, check the endpoint, the deployment name and the sign-in method, then test again.',
      action: OPEN_CONNECTION,
    };
  }
  return {
    ...base,
    status: input.deployment ? `Connected to ${input.deployment}` : 'Connected',
    tone: 'ok',
    detail: 'The last connection test passed.',
    action: null,
  };
}

function chatModelRow(input: SetupInput): SetupRow {
  const base = { id: 'chat-model', name: 'Chat model for the Hybrid tab' } as const;
  if (input.chatModel) {
    return {
      ...base,
      status: 'Configured',
      tone: 'ok',
      detail: 'The Hybrid tab can compare Decision with a chat model, or let Decision gate it.',
      action: null,
    };
  }
  return {
    ...base,
    status: 'Not configured',
    tone: 'neutral',
    detail: 'Optional. Only the Hybrid tab needs a chat model.',
    action: { kind: 'link', label: 'Open the Hybrid tab', tab: 'hybrid' },
  };
}

function presenterRow(input: SetupInput): SetupRow {
  return {
    id: 'presenter',
    name: 'Presenter mode',
    status: input.presenter ? 'On' : 'Off',
    tone: 'neutral',
    detail: 'Larger type. Hides the endpoint and deployment names.',
    action: null,
  };
}

/** The rows of the setup checklist, with every state written out in words. */
export function describeSetup(input: SetupInput): SetupRow[] {
  return [connectionRow(input), chatModelRow(input), presenterRow(input)];
}
