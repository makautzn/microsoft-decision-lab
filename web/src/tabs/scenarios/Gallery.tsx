import { useEffect, useMemo, useRef, type ReactElement } from 'react';
import { Button, makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { ArrowLeftRegular } from '@fluentui/react-icons';
import { SCENARIO_TRACKS, TRACK_LABELS } from '@shared/scenario';
import type { ContentWarning } from '@shared/index';
import type { Scenario, ScenarioTrack } from '@shared/scenario';
import { WORKBENCH_QUERY } from '../../nav';
import { useSession } from '../../shell/SessionContext';
import { useShell } from '../../shell/ShellContext';
import { useAnnouncer } from '../../ui/Announcer';
import { Segmented } from '../../ui/Segmented';
import { useMediaQuery } from '../../ui/useMediaQuery';
import { LoadWarnings, NoScenarios, ScenarioNotFound } from './Notices';
import { ScenarioDetail } from './ScenarioDetail';
import { ScenarioList } from './ScenarioList';
import { TrackIntroPanel } from './TrackIntroPanel';
import { countByTrack, groupTrack, resolveSelection } from './selection';
import { evaluationTarget, trackIntro } from './text';
import { useDatasetBriefs } from './useDatasetBriefs';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalL,
    minWidth: 0,
  },
  layout: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    rowGap: tokens.spacingVerticalL,
    minWidth: 0,
  },
  layoutWide: {
    gridTemplateColumns: 'minmax(300px, 380px) minmax(0, 1fr)',
    columnGap: tokens.spacingHorizontalXXXL,
    alignItems: 'start',
  },
  listPane: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalM,
    minWidth: 0,
    maxWidth: '44rem',
  },
  // The page scrolls as a whole, so the list stays in view beside a long description and scrolls by itself when it is taller than the window.
  listPaneWide: {
    position: 'sticky',
    top: tokens.spacingVerticalXXL,
    maxHeight: 'calc(100vh - 9rem)',
    maxWidth: 'none',
  },
  switch: {
    alignSelf: 'flex-start',
    flexWrap: 'wrap',
    maxWidth: '100%',
  },
  listScroll: {
    minHeight: 0,
  },
  listScrollWide: {
    flex: '1 1 auto',
    overflowY: 'auto',
  },
  detailPane: {
    minWidth: 0,
    scrollMarginTop: tokens.spacingVerticalXXL,
  },
  back: {
    alignSelf: 'flex-start',
  },
  emptyTrack: {
    margin: 0,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground2,
  },
});

/** After a selection changes, brings the top of the detail back into view when the page was scrolled past it. */
function revealIfAbove(element: HTMLElement | null): void {
  const container = element?.closest('main');
  if (!element || !container) return;
  if (element.getBoundingClientRect().top < container.getBoundingClientRect().top) {
    element.scrollIntoView({ block: 'start' });
  }
}

function focusRow(root: HTMLElement | null, scenarioId: string): void {
  if (!root) return;
  Array.from(root.querySelectorAll<HTMLElement>('[data-scenario]'))
    .find((row) => row.dataset.scenario === scenarioId)
    ?.focus();
}

export interface GalleryProps {
  scenarios: readonly Scenario[];
  warnings: readonly ContentWarning[];
}

export function Gallery({ scenarios, warnings }: GalleryProps): ReactElement {
  const styles = useStyles();
  if (scenarios.length === 0) {
    return (
      <div className={styles.root}>
        <LoadWarnings warnings={warnings} />
        <NoScenarios />
      </div>
    );
  }
  return <GalleryContent scenarios={scenarios} warnings={warnings} />;
}

function GalleryContent({ scenarios, warnings }: GalleryProps): ReactElement {
  const styles = useStyles();
  const { client } = useSession();
  const { route, navigate } = useShell();
  const wide = useMediaQuery(WORKBENCH_QUERY);
  const briefs = useDatasetBriefs(client);
  const { region, announce } = useAnnouncer();

  const selection = useMemo(
    () => resolveSelection(scenarios, route.params),
    [scenarios, route.params],
  );
  const { track, scenario, unknownId } = selection;
  const counts = useMemo(() => countByTrack(scenarios), [scenarios]);
  const groups = useMemo(() => groupTrack(scenarios, track), [scenarios, track]);
  const intro = useMemo(() => trackIntro(track, scenarios), [track, scenarios]);
  const target = scenario ? evaluationTarget(scenario, briefs) : null;

  const rootRef = useRef<HTMLDivElement>(null);
  const detailPaneRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const selectedId = scenario?.id ?? null;
  const selectedTitle = scenario?.title ?? null;
  const lastSelectedId = useRef<string | null | undefined>(undefined);
  const lastTrack = useRef<ScenarioTrack | undefined>(undefined);

  // Skips the first run and runs where nothing was selected or deselected, so loading the page, resizing and strict mode never move focus.
  useEffect(() => {
    const before = lastSelectedId.current;
    lastSelectedId.current = selectedId;
    if (before === undefined || before === selectedId) return;
    if (wide) {
      if (selectedTitle !== null) {
        announce(`Showing ${selectedTitle}`);
        revealIfAbove(detailPaneRef.current);
      }
      return;
    }
    if (selectedId !== null) {
      headingRef.current?.focus({ preventScroll: true });
      rootRef.current?.scrollIntoView({ block: 'start' });
    } else if (before !== null) {
      focusRow(rootRef.current, before);
    }
  }, [selectedId, selectedTitle, wide, announce]);

  useEffect(() => {
    const before = lastTrack.current;
    lastTrack.current = track;
    if (before === undefined || before === track || selectedId !== null) return;
    announce(`Showing ${TRACK_LABELS[track]} scenarios`);
  }, [track, selectedId, announce]);

  // On a narrow screen the detail takes the place of the list; the Back button returns to it.
  const detailOnly = !wide && scenario !== null;

  return (
    <div ref={rootRef} className={styles.root}>
      {region}
      {detailOnly ? (
        <>
          <Button
            appearance="subtle"
            icon={<ArrowLeftRegular />}
            className={styles.back}
            onClick={() => navigate('scenarios', { track })}
          >
            Back to the list
          </Button>
          <ScenarioDetail scenario={scenario} target={target} headingRef={headingRef} />
        </>
      ) : (
        <>
          {unknownId !== null && <ScenarioNotFound id={unknownId} />}
          <LoadWarnings warnings={warnings} />
          <div className={mergeClasses(styles.layout, wide && styles.layoutWide)}>
            <div className={mergeClasses(styles.listPane, wide && styles.listPaneWide)}>
              <Segmented<ScenarioTrack>
                label="Scenario track"
                value={track}
                options={SCENARIO_TRACKS.map((id) => ({
                  value: id,
                  label: `${TRACK_LABELS[id]} (${counts[id]})`,
                }))}
                onChange={(next) => navigate('scenarios', { track: next })}
                className={styles.switch}
              />
              <div className={mergeClasses(styles.listScroll, wide && styles.listScrollWide)}>
                {groups.length > 0 ? (
                  <ScenarioList groups={groups} selectedId={selectedId} />
                ) : (
                  <p className={styles.emptyTrack}>
                    No scenarios in the {TRACK_LABELS[track]} track.
                  </p>
                )}
              </div>
            </div>
            {wide && (
              <div ref={detailPaneRef} className={styles.detailPane}>
                {scenario ? (
                  <ScenarioDetail scenario={scenario} target={target} headingRef={headingRef} />
                ) : (
                  <TrackIntroPanel intro={intro} />
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
