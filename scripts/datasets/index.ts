import type { DatasetBuild } from './common';
import { buildAddressChange } from './address-change';
import { buildDamageClaims } from './damage-claims';
import { buildInvoiceBol } from './invoice-bol';
import { buildLogisticsOrders } from './logistics-orders';
import { buildRedFlag } from './red-flag';
import { EXTRA_BUILDERS } from './extra-registry';
import { WARMUP_BUILDERS } from './warmup-registry';

/** Every shipped dataset, in the order it is generated and listed. Fraud first, then the warm-ups. */
export const DATASET_BUILDERS: readonly (() => DatasetBuild)[] = [
  buildLogisticsOrders,
  buildAddressChange,
  buildDamageClaims,
  buildInvoiceBol,
  buildRedFlag,
  ...EXTRA_BUILDERS,
  ...WARMUP_BUILDERS,
];
