import type { DatasetBuild } from './common';
import { buildIncidentSeverity } from './warmup-incident-severity';
import { buildRefundPromise } from './warmup-refund-promise';
import { buildSupportTickets } from './warmup-support-tickets';
import { buildToolRouter } from './warmup-tool-router';

/**
 * Builders for the warm-up datasets: `support-tickets`, `incident-severity`, `refund-promise` and
 * `tool-router`. Add a builder here and nowhere else.
 */
export const WARMUP_BUILDERS: readonly (() => DatasetBuild)[] = [
  buildSupportTickets,
  buildIncidentSeverity,
  buildRefundPromise,
  buildToolRouter,
];
