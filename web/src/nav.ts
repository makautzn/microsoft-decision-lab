export const NAV_GROUPS = [
  { id: 'start', label: 'Start' },
  { id: 'try', label: 'Try' },
  { id: 'measure', label: 'Measure' },
  { id: 'compose', label: 'Compose' },
  { id: 'ship', label: 'Ship' },
] as const;

export type NavGroupId = (typeof NAV_GROUPS)[number]['id'];

export const TABS = [
  {
    id: 'guide',
    group: 'start',
    label: 'Guide',
    summary: 'Guided exercises, a talk track and the responsible-use notes.',
  },
  {
    id: 'scenarios',
    group: 'try',
    label: 'Scenarios',
    summary:
      'Ready-made cases, starting with logistics fraud. One click loads a case into the Playground.',
  },
  {
    id: 'playground',
    group: 'try',
    label: 'Playground',
    summary: 'Write a state and questions, run them, and read the probabilities.',
  },
  {
    id: 'evaluate',
    group: 'measure',
    label: 'Evaluate',
    summary: 'Run a labelled dataset and measure precision, recall, calibration, latency and cost.',
  },
  {
    id: 'policy',
    group: 'measure',
    label: 'Policy',
    summary:
      'Turn scores into approve, review and hold decisions and see what each threshold costs.',
  },
  {
    id: 'robustness',
    group: 'measure',
    label: 'Robustness',
    summary:
      'Shuffle options, reword questions and inject noise to see how stable the answers are.',
  },
  {
    id: 'pipeline',
    group: 'compose',
    label: 'Pipeline',
    summary: 'Chain Decision questions into a gate and see how long each stage takes.',
  },
  {
    id: 'hybrid',
    group: 'compose',
    label: 'Hybrid',
    summary: 'Compare Decision with a generative model, or use Decision to gate it.',
  },
  {
    id: 'deploy',
    group: 'ship',
    label: 'Deploy',
    summary: 'Deploy the model, assign access, connect this lab and fix common errors.',
  },
] as const satisfies readonly { id: string; group: NavGroupId; label: string; summary: string }[];

export type TabId = (typeof TABS)[number]['id'];
export type TabDef = (typeof TABS)[number];

export const DEFAULT_TAB: TabId = 'playground';

export function isTabId(value: string): value is TabId {
  return TABS.some((tab) => tab.id === value);
}

export function tabById(id: TabId): TabDef {
  return TABS.find((tab) => tab.id === id) ?? TABS[0];
}

export function tabsInGroup(group: NavGroupId): TabDef[] {
  return TABS.filter((tab) => tab.group === group);
}

/**
 * Workbench pages fill the height of the window and scroll their own panes, so the question editor and the answer stay
 * in view together. Below this width the panes stack and the page scrolls as usual.
 */
export const WORKBENCH_TABS: readonly TabId[] = ['playground'];
export const WORKBENCH_MIN_WIDTH = 1280;
export const WORKBENCH_QUERY = `(min-width: ${WORKBENCH_MIN_WIDTH}px)`;

/** Every page shares one column width, so the content edge stays put when you change tabs. */
export const PAGE_MAX_WIDTH = '1160px';

export function isWorkbenchTab(id: TabId): boolean {
  return WORKBENCH_TABS.includes(id);
}

export interface Route {
  tab: TabId;
  params: URLSearchParams;
}

/** Parses `#/playground?scenario=f1`. Unknown tabs fall back to the default tab. */
export function parseHash(hash: string): Route {
  const body = hash.replace(/^#\/?/, '');
  const [path = '', query = ''] = body.split('?', 2);
  const id = path.split('/')[0] ?? '';
  return { tab: isTabId(id) ? id : DEFAULT_TAB, params: new URLSearchParams(query) };
}

export function formatHash(tab: TabId, params?: Record<string, string> | URLSearchParams): string {
  const query = new URLSearchParams(params).toString();
  return `#/${tab}${query ? `?${query}` : ''}`;
}
