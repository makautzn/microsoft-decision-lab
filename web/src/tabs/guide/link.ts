import { formatHash, type TabId } from '../../nav';

/** A place in the lab: a tab, the address parameters that set it up, and the words on the link to it. */
export interface GuideLink {
  tab: TabId;
  params?: Readonly<Record<string, string>>;
  label: string;
}

/** The address of a place in the lab. It is a plain hash, so Ctrl-click and copy link address work. */
export function guideHref(link: Pick<GuideLink, 'tab' | 'params'>): string {
  return formatHash(link.tab, link.params ? { ...link.params } : undefined);
}
