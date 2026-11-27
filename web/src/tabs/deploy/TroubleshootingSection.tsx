import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { TROUBLESHOOTING, type TroubleshootingEntry } from '@shared/troubleshooting';
import { ExternalLink, InlineText } from './parts';
import { Section } from './Section';
import { useDeployStyles } from './styles';

// Entries open and close at once; the only movement on this tab is the scroll to a linked entry.
const NO_MOTION = { duration: 1, animateOpacity: false };

const useStyles = makeStyles({
  accordion: {
    maxWidth: '760px',
  },
  item: {
    scrollMarginTop: tokens.spacingVerticalL,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    ':first-child': {
      borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    },
  },
  body: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalL,
    minWidth: 0,
    paddingBottom: tokens.spacingVerticalL,
  },
  group: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXS,
    minWidth: 0,
  },
});

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function EntryBody({ entry }: { entry: TroubleshootingEntry }): ReactElement {
  const styles = useDeployStyles();
  const local = useStyles();
  const causesId = useId();
  const fixesId = useId();
  const linksId = useId();

  return (
    <div className={local.body}>
      <p className={styles.prose}>
        <InlineText text={entry.symptom} />
      </p>
      <div className={local.group}>
        <p id={causesId} className={styles.subhead}>
          Likely causes
        </p>
        <ul className={styles.list} aria-labelledby={causesId}>
          {entry.causes.map((cause, index) => (
            <li key={index}>
              <InlineText text={cause} />
            </li>
          ))}
        </ul>
      </div>
      <div className={local.group}>
        <p id={fixesId} className={styles.subhead}>
          How to fix it
        </p>
        <ul className={styles.list} aria-labelledby={fixesId}>
          {entry.fixes.map((fix, index) => (
            <li key={index}>
              <InlineText text={fix} />
            </li>
          ))}
        </ul>
      </div>
      {entry.links.length > 0 && (
        <div className={local.group}>
          <p id={linksId} className={styles.subhead}>
            Read more
          </p>
          <ul className={styles.list} aria-labelledby={linksId}>
            {entry.links.map((link) => (
              <li key={link.url}>
                <ExternalLink href={link.url}>{link.label}</ExternalLink>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export interface TroubleshootingSectionProps {
  /** Id of the entry to open and bring into view, or null. */
  topic: string | null;
  /** Increases each time a link asks for the current topic to be shown again. */
  revealCount: number;
}

export function TroubleshootingSection({
  topic,
  revealCount,
}: TroubleshootingSectionProps): ReactElement {
  const styles = useDeployStyles();
  const local = useStyles();
  const itemRefs = useRef(new Map<string, HTMLElement>());
  const [openItems, setOpenItems] = useState<string[]>(() => (topic === null ? [] : [topic]));

  // A new topic, or a repeated request for the same one, opens its entry even if it was closed by hand.
  const revealKey = `${topic ?? ''}|${revealCount}`;
  const [seenKey, setSeenKey] = useState(revealKey);
  if (seenKey !== revealKey) {
    setSeenKey(revealKey);
    if (topic !== null && !openItems.includes(topic)) setOpenItems([...openItems, topic]);
  }

  useEffect(() => {
    if (topic === null) return undefined;
    // The shell scrolls to the top when the tab changes; wait a frame so this scroll is the last one.
    const frame = requestAnimationFrame(() => {
      const item = itemRefs.current.get(topic);
      if (!item) return;
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      item.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
      item.querySelector('button')?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [topic, revealCount]);

  return (
    <Section title="Troubleshooting">
      <p className={styles.prose}>
        A failed call in another tab links to its entry here. Open any entry to see the symptom, the
        likely causes and how to fix it.
      </p>
      <Accordion
        className={local.accordion}
        collapsible
        multiple
        openItems={openItems}
        onToggle={(_event, data) => setOpenItems(data.openItems.filter(isString))}
      >
        {TROUBLESHOOTING.map((entry) => (
          <AccordionItem
            key={entry.id}
            value={entry.id}
            className={local.item}
            ref={(node) => {
              if (node) itemRefs.current.set(entry.id, node);
              else itemRefs.current.delete(entry.id);
            }}
          >
            <AccordionHeader>{entry.title}</AccordionHeader>
            <AccordionPanel collapseMotion={NO_MOTION}>
              <EntryBody entry={entry} />
            </AccordionPanel>
          </AccordionItem>
        ))}
      </Accordion>
    </Section>
  );
}
