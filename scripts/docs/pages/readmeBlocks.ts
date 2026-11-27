import { NAV_GROUPS, TABS } from '../../../web/src/nav';
import { table } from '../markdown';

export const TABS_START = '<!-- tabs:start -->';
export const TABS_END = '<!-- tabs:end -->';

/** The tabs of the lab, in the order and under the group names of the navigation. */
export function tabsTable(): string {
  return table(
    ['Group', 'Tab', 'What it does'],
    NAV_GROUPS.flatMap((group) =>
      TABS.filter((tab) => tab.group === group.id).map((tab) => [
        group.label,
        tab.label,
        tab.summary,
      ]),
    ),
  );
}

/**
 * Puts the generated table of tabs into the README, which is otherwise hand-written. A missing marker is an error,
 * so the table cannot silently stop being updated.
 */
export function fillReadme(source: string): string {
  const start = source.indexOf(TABS_START);
  const end = source.indexOf(TABS_END);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(
      `README.md needs ${TABS_START} and ${TABS_END}, in that order, around the table of tabs.`,
    );
  }
  return `${source.slice(0, start + TABS_START.length)}\n\n${tabsTable()}\n\n${source.slice(end)}`;
}
