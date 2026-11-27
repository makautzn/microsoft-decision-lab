import { useState, type ReactElement } from 'react';
import {
  Button,
  Hamburger,
  Menu,
  MenuItemRadio,
  MenuList,
  MenuPopover,
  MenuTrigger,
  ToggleButton,
  Tooltip,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  CheckmarkCircleFilled,
  DesktopRegular,
  ErrorCircleFilled,
  PlugConnectedRegular,
  PlugDisconnectedRegular,
  PresenterFilled,
  PresenterRegular,
  WarningFilled,
  WeatherMoonRegular,
  WeatherSunnyRegular,
} from '@fluentui/react-icons';
import { DECISION_MODEL_NAME, LAB_NAME, type LabMode } from '@shared/index';
import { DEFAULT_TAB, formatHash } from '../nav';
import type { ThemePreference } from '../prefs';
import { Logo } from '../ui/Logo';
import { Segmented } from '../ui/Segmented';
import { useMediaQuery } from '../ui/useMediaQuery';
import { useSession } from './SessionContext';
import { useShell } from './ShellContext';
import { describeConnection, type StatusTone } from './status';

const useStyles = makeStyles({
  bar: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: tokens.spacingHorizontalM,
    boxSizing: 'border-box',
    minHeight: '48px',
    flexShrink: 0,
    paddingBlock: tokens.spacingVerticalXS,
    paddingInline: tokens.spacingHorizontalL,
    backgroundColor: tokens.colorNeutralBackground1,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    '@media (max-width: 399.98px)': {
      columnGap: tokens.spacingHorizontalXS,
      paddingInline: tokens.spacingHorizontalS,
    },
  },
  brand: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    color: tokens.colorNeutralForeground1,
    textDecorationLine: 'none',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
    whiteSpace: 'nowrap',
    borderRadius: tokens.borderRadiusSmall,
    ':focus-visible': { outline: `2px solid ${tokens.colorStrokeFocus2}`, outlineOffset: '2px' },
  },
  model: {
    padding: `1px ${tokens.spacingHorizontalS}`,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusCircular,
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    whiteSpace: 'nowrap',
  },
  spacer: { flexGrow: 1 },
  // Below about 350px the controls no longer fit beside the brand, so they wrap to a row of their own.
  controls: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    marginInlineStart: 'auto',
    gap: tokens.spacingHorizontalS,
    '@media (max-width: 399.98px)': { columnGap: tokens.spacingHorizontalXS },
  },
  ok: { color: tokens.colorStatusSuccessForeground1 },
  warning: { color: tokens.colorStatusWarningForeground1 },
  error: { color: tokens.colorStatusDangerForeground1 },
  neutral: { color: tokens.colorNeutralForeground2 },
  // On a phone the icon-only buttons grow to a 40px target. Fluent pins both the minimum and the maximum width.
  touch: {
    '@media (max-width: 719.98px)': { minWidth: '40px', maxWidth: '40px', minHeight: '40px' },
  },
});

export interface AppBarProps {
  /** Show the navigation toggle (when the navigation is an overlay). */
  narrow: boolean;
  onToggleNav(): void;
}

const THEME_LABELS: Record<ThemePreference, string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
};
const THEME_ICONS: Record<ThemePreference, ReactElement> = {
  system: <DesktopRegular />,
  light: <WeatherSunnyRegular />,
  dark: <WeatherMoonRegular />,
};

function isThemePreference(value: string | undefined): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

function StatusIcon({ tone, mode }: { tone: StatusTone; mode: LabMode }) {
  const styles = useStyles();
  switch (tone) {
    case 'ok':
      return <CheckmarkCircleFilled className={styles.ok} />;
    case 'warning':
      return <WarningFilled className={styles.warning} />;
    case 'error':
      return <ErrorCircleFilled className={styles.error} />;
    default:
      return mode === 'recorded' ? (
        <PlugDisconnectedRegular className={styles.neutral} />
      ) : (
        <PlugConnectedRegular className={styles.neutral} />
      );
  }
}

export function AppBar({ narrow, onToggleNav }: AppBarProps) {
  const styles = useStyles();
  const shell = useShell();
  const session = useSession();
  const compact = useMediaQuery('(max-width: 719.98px)');
  const [pendingMode, setPendingMode] = useState<LabMode | null>(null);
  const { mode, connection } = session.info;
  const status = describeConnection({
    mode,
    configured: connection.configured,
    check: shell.connectionCheck,
  });

  async function changeMode(next: LabMode) {
    shell.setNotice(null);
    setPendingMode(next);
    const result = await session.setMode(next);
    setPendingMode(null);
    if (!result.ok) shell.setNotice(result.error);
  }

  return (
    <header className={styles.bar}>
      {narrow && (
        <Hamburger aria-label="Open navigation" className={styles.touch} onClick={onToggleNav} />
      )}
      <a
        className={styles.brand}
        href={formatHash(DEFAULT_TAB)}
        aria-label={compact ? LAB_NAME : undefined}
      >
        <Logo />
        {!compact && <span>{LAB_NAME}</span>}
      </a>
      {!compact && <span className={styles.model}>{DECISION_MODEL_NAME}</span>}
      <div className={styles.spacer} />
      <div className={styles.controls}>
        <Segmented<LabMode>
          label="Answer source"
          value={pendingMode ?? mode}
          onChange={(next) => void changeMode(next)}
          options={[
            { value: 'live', label: 'Live', title: 'Call your Azure deployment' },
            {
              value: 'recorded',
              label: 'Recorded',
              title: 'Replay saved answers. Nothing is sent to Azure.',
            },
          ]}
        />
        <Tooltip content={status.detail} relationship="description">
          <Button
            appearance="subtle"
            className={styles.touch}
            icon={<StatusIcon tone={status.tone} mode={mode} />}
            aria-label={compact ? `Connection: ${status.label}` : undefined}
            onClick={shell.openConnection}
          >
            {!compact && status.label}
          </Button>
        </Tooltip>
        <ToggleButton
          appearance="subtle"
          className={styles.touch}
          checked={shell.presenter}
          icon={shell.presenter ? <PresenterFilled /> : <PresenterRegular />}
          aria-label={compact ? 'Presenter mode' : undefined}
          onClick={() => shell.setPresenter(!shell.presenter)}
        >
          {!compact && 'Presenter'}
        </ToggleButton>
        <Menu
          checkedValues={{ theme: [shell.themePreference] }}
          onCheckedValueChange={(_, data) => {
            const next = data.checkedItems[0];
            if (isThemePreference(next)) shell.setThemePreference(next);
          }}
        >
          <MenuTrigger disableButtonEnhancement>
            <Button
              appearance="subtle"
              className={styles.touch}
              icon={THEME_ICONS[shell.themePreference]}
              aria-label={`Theme: ${THEME_LABELS[shell.themePreference]}`}
            />
          </MenuTrigger>
          <MenuPopover>
            <MenuList>
              {(Object.keys(THEME_LABELS) as ThemePreference[]).map((value) => (
                <MenuItemRadio key={value} name="theme" value={value} icon={THEME_ICONS[value]}>
                  {THEME_LABELS[value]}
                </MenuItemRadio>
              ))}
            </MenuList>
          </MenuPopover>
        </Menu>
      </div>
    </header>
  );
}
