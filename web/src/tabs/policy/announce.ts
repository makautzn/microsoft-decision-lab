import { createContext, useContext } from 'react';

export type Announce = (message: string) => void;

const ignore: Announce = () => undefined;

/** Carries the page's one polite announcer to the parts that change settings. */
export const AnnounceContext = createContext<Announce>(ignore);

/** Speaks a message through the page's live region. Does nothing where no region is mounted. */
export const useAnnounce = (): Announce => useContext(AnnounceContext);
