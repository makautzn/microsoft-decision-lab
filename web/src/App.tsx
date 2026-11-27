import { Suspense, useEffect, useRef, useState } from 'react';
import { Spinner, makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { LAB_NAME } from '@shared/index';
import { PAGE_MAX_WIDTH, WORKBENCH_QUERY, formatHash, isWorkbenchTab, tabById } from './nav';
import { AppBar } from './shell/AppBar';
import { Banners } from './shell/Banners';
import { ConnectionPanel } from './shell/ConnectionPanel';
import { NavPane } from './shell/NavPane';
import { useShell } from './shell/ShellContext';
import { TAB_COMPONENTS } from './tabs/registry';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { useMediaQuery } from './ui/useMediaQuery';

/** Below this width the navigation becomes a drawer opened from the top bar. */
const WIDE_QUERY = '(min-width: 900px)';

const useStyles = makeStyles({
  app: {
    position: 'fixed',
    inset: 0,
    display: 'flex',
    flexDirection: 'column',
    color: tokens.colorNeutralForeground1,
    backgroundColor: tokens.colorNeutralBackground2,
  },
  body: { display: 'flex', flexGrow: 1, minHeight: 0 },
  main: {
    flexGrow: 1,
    minWidth: 0,
    overflowY: 'auto',
    padding: `${tokens.spacingVerticalXXL} ${tokens.spacingHorizontalXXL}`,
    outlineStyle: 'none',
    '@media (max-width: 899.98px)': {
      padding: `${tokens.spacingVerticalL} ${tokens.spacingHorizontalL}`,
    },
  },
  // One column width for every tab. The workbench is a tool rather than a page, so it keeps the whole window.
  page: { width: '100%', minWidth: 0, maxWidth: PAGE_MAX_WIDTH },
  pageWorkbench: { display: 'flex', flexDirection: 'column', flexGrow: 1, maxWidth: 'none' },
  // A workbench page takes the height left under the banners; main keeps its own scrollbar as the safety net.
  mainWorkbench: {
    display: 'flex',
    flexDirection: 'column',
    paddingBottom: tokens.spacingVerticalL,
  },
  workbench: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minHeight: '520px',
  },
  skip: {
    position: 'absolute',
    left: '-10000px',
    top: tokens.spacingVerticalS,
    zIndex: 1000,
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
    color: tokens.colorNeutralForeground1,
    backgroundColor: tokens.colorNeutralBackground1,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    boxShadow: tokens.shadow8,
    ':focus': { left: tokens.spacingHorizontalM },
  },
  loading: { padding: tokens.spacingVerticalXXL },
});

export function App() {
  const styles = useStyles();
  const shell = useShell();
  const wide = useMediaQuery(WIDE_QUERY);
  const roomy = useMediaQuery(WORKBENCH_QUERY);
  const [navOpen, setNavOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const shownTab = useRef(shell.route.tab);
  const { tab } = shell.route;
  const { label } = tabById(tab);
  const TabComponent = TAB_COMPONENTS[tab];
  const workbench = roomy && isWorkbenchTab(tab);

  useEffect(() => {
    document.title = `${label} · ${LAB_NAME}`;
    // After navigating, keyboard and screen reader users start at the new page rather than in the navigation.
    if (shownTab.current !== tab) {
      shownTab.current = tab;
      mainRef.current?.scrollTo({ top: 0 });
      mainRef.current?.focus({ preventScroll: true });
    }
  }, [tab, label]);

  return (
    <div className={styles.app}>
      {/* The route lives in the hash, so a plain #main link would change the page. */}
      <a
        className={styles.skip}
        href={formatHash(tab)}
        onClick={(event) => {
          event.preventDefault();
          mainRef.current?.focus();
        }}
      >
        Skip to content
      </a>
      <AppBar narrow={!wide} onToggleNav={() => setNavOpen((open) => !open)} />
      <div className={styles.body}>
        <NavPane
          type={wide ? 'inline' : 'overlay'}
          open={wide || navOpen}
          onOpenChange={setNavOpen}
        />
        <main
          id="main"
          ref={mainRef}
          tabIndex={-1}
          className={mergeClasses(styles.main, workbench && styles.mainWorkbench)}
          aria-label={label}
        >
          <div className={mergeClasses(styles.page, workbench && styles.pageWorkbench)}>
            <Banners />
            <div className={workbench ? styles.workbench : undefined}>
              <ErrorBoundary key={tab}>
                <Suspense
                  fallback={<Spinner className={styles.loading} size="small" label="Loading…" />}
                >
                  <TabComponent />
                </Suspense>
              </ErrorBoundary>
            </div>
          </div>
        </main>
      </div>
      <ConnectionPanel />
    </div>
  );
}
