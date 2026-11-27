import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { TabId } from '../nav';

/** Each page loads on first visit, so opening the lab does not pay for the pages you never use. */
export const TAB_COMPONENTS: Record<TabId, LazyExoticComponent<ComponentType>> = {
  guide: lazy(() => import('./guide')),
  scenarios: lazy(() => import('./scenarios')),
  playground: lazy(() => import('./playground')),
  evaluate: lazy(() => import('./evaluate')),
  policy: lazy(() => import('./policy')),
  robustness: lazy(() => import('./robustness')),
  pipeline: lazy(() => import('./pipeline')),
  hybrid: lazy(() => import('./hybrid')),
  deploy: lazy(() => import('./deploy')),
};
