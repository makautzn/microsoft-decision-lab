import { DEFAULT_PORT } from '@shared/constants';
import { formatHash, type TabId } from '../../web/src/nav';
import { guideHref, type GuideLink } from '../../web/src/tabs/guide/link';

/** Where `npm start` serves the lab. The links in the documents point here. */
export const LAB_ORIGIN = `http://127.0.0.1:${DEFAULT_PORT}`;

/** An address inside the lab, for a document that someone reads next to a running lab. */
export const labUrl = (hash: string): string => `${LAB_ORIGIN}/${hash}`;

export const tabUrl = (tab: TabId, params?: Record<string, string>): string =>
  labUrl(formatHash(tab, params));

export const guideUrl = (link: Pick<GuideLink, 'tab' | 'params'>): string =>
  labUrl(guideHref(link));
