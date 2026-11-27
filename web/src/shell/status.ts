import type { LabMode } from '@shared/index';
import type { TabId } from '../nav';
import type { ConnectionCheck } from './ShellContext';

export type StatusTone = 'neutral' | 'ok' | 'warning' | 'error';

export interface ConnectionStatusView {
  tone: StatusTone;
  /** Short, always shown next to an icon so the state never relies on colour alone. */
  label: string;
  detail: string;
}

export interface ConnectionStatusInput {
  mode: LabMode;
  configured: boolean;
  check: ConnectionCheck | null;
}

export function describeConnection({
  mode,
  configured,
  check,
}: ConnectionStatusInput): ConnectionStatusView {
  if (mode === 'recorded') {
    return {
      tone: 'neutral',
      label: 'Offline',
      detail: 'Answers are replayed from saved calls. Nothing is sent to Azure.',
    };
  }
  if (!configured) {
    return {
      tone: 'warning',
      label: 'Not connected',
      detail: 'Add an endpoint and a deployment name to call the model.',
    };
  }
  if (check?.ok === true) {
    return {
      tone: 'ok',
      label: 'Connected',
      detail: `The last test answered in ${Math.round(check.latencyMs)} ms.`,
    };
  }
  if (check?.ok === false) {
    return { tone: 'error', label: 'Connection failed', detail: check.error.message };
  }
  return { tone: 'neutral', label: 'Configured', detail: 'Open the connection panel to test it.' };
}

export type BannerKind = 'connect' | 'no-recordings' | 'recorded-info';

export interface BannerInput {
  mode: LabMode;
  configured: boolean;
  recordedCount: number;
  sampleCount: number;
  tab: TabId;
}

/** Pages that explain or set up the connection already, so a banner there would only repeat them. */
const QUIET_TABS: ReadonlySet<TabId> = new Set<TabId>(['guide', 'deploy']);

/** Chooses the one status banner to show above the page, if any. */
export function pickBanner({
  mode,
  configured,
  recordedCount,
  sampleCount,
  tab,
}: BannerInput): BannerKind | null {
  if (QUIET_TABS.has(tab)) return null;
  if (mode === 'live') return configured ? null : 'connect';
  return recordedCount + sampleCount === 0 ? 'no-recordings' : 'recorded-info';
}
