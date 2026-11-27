import { buildAdversarialNotes } from './adversarial-notes';
import type { DatasetBuild } from './common';

/**
 * Builders for the fraud-track datasets that are written outside the main generator, for example
 * `adversarial-notes`. Add a builder here and nowhere else.
 */
export const EXTRA_BUILDERS: readonly (() => DatasetBuild)[] = [buildAdversarialNotes];
