import { useRef, useState, type ReactElement } from 'react';
import { Button, Switch, makeStyles, tokens } from '@fluentui/react-components';
import {
  CheckmarkCircleFilled,
  CircleRegular,
  ErrorCircleFilled,
  InfoRegular,
} from '@fluentui/react-icons';
import { useSession } from '../../shell/SessionContext';
import { useShell } from '../../shell/ShellContext';
import { describeSetup, type SetupRow, type SetupTone } from './guideStatus';
import { guideHref } from './link';
import { Section } from './Section';
import { useGuideStyles } from './styles';

const useStyles = makeStyles({
  list: {
    display: 'flex',
    flexDirection: 'column',
    margin: 0,
    padding: 0,
    listStyleType: 'none',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  row: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: tokens.spacingHorizontalXXL,
    rowGap: tokens.spacingVerticalXS,
    padding: `${tokens.spacingVerticalM} 0`,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  name: {
    flex: '1 1 18ch',
    minWidth: 0,
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
    overflowWrap: 'anywhere',
  },
  body: {
    flex: '3 1 30ch',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    rowGap: tokens.spacingVerticalXS,
    minWidth: 0,
  },
  status: {
    display: 'flex',
    alignItems: 'center',
    columnGap: tokens.spacingHorizontalS,
    margin: 0,
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    overflowWrap: 'anywhere',
  },
  icon: {
    display: 'inline-flex',
    flexShrink: 0,
    fontSize: tokens.fontSizeBase400,
  },
  ok: { color: tokens.colorStatusSuccessForeground1 },
  todo: { color: tokens.colorStatusWarningForeground1 },
  problem: { color: tokens.colorStatusDangerForeground1 },
  neutral: { color: tokens.colorNeutralForeground2 },
});

function ToneIcon({ tone }: { tone: SetupTone }): ReactElement {
  const styles = useStyles();
  const icons: Record<SetupTone, ReactElement> = {
    ok: <CheckmarkCircleFilled />,
    todo: <CircleRegular />,
    problem: <ErrorCircleFilled />,
    neutral: <InfoRegular />,
  };
  return (
    <span className={`${styles.icon} ${styles[tone]}`} aria-hidden="true">
      {icons[tone]}
    </span>
  );
}

/** The state of the person's own setup, in words, with a way to change each part. */
export function SetupChecklist({
  announce,
}: {
  announce: (message: string) => void;
}): ReactElement {
  const session = useSession();
  const shell = useShell();
  const guide = useGuideStyles();
  const styles = useStyles();
  const [switching, setSwitching] = useState(false);
  const connectionStatus = useRef<HTMLParagraphElement>(null);

  const { info } = session;
  const rows = describeSetup({
    mode: info.mode,
    configured: info.connection.configured,
    deployment: shell.redact(info.connection.deployment),
    check: shell.connectionCheck,
    chatModel: info.features.hybridLlm,
    presenter: shell.presenter,
  });

  const switchToLive = async (): Promise<void> => {
    setSwitching(true);
    shell.setNotice(null);
    const result = await session.setMode('live');
    setSwitching(false);
    if (!result.ok) {
      shell.setNotice(result.error);
      return;
    }
    announce('Switched to Live.');
    // The Switch to Live button is gone once the mode changes, so keyboard focus moves to the status line.
    connectionStatus.current?.focus();
  };

  const renderAction = (row: SetupRow): ReactElement | null => {
    if (row.id === 'presenter') {
      return (
        <Switch
          label="Use presenter mode"
          checked={shell.presenter}
          onChange={(_event, data) => shell.setPresenter(data.checked)}
        />
      );
    }
    const { action } = row;
    if (!action) return null;
    if (action.kind === 'open-connection') {
      return <Button onClick={() => shell.openConnection()}>{action.label}</Button>;
    }
    if (action.kind === 'switch-live') {
      return (
        <Button disabledFocusable={switching} onClick={() => void switchToLive()}>
          {action.label}
        </Button>
      );
    }
    return (
      <Button as="a" href={guideHref({ tab: action.tab })}>
        {action.label}
      </Button>
    );
  };

  return (
    <Section title="Before you start">
      <p className={guide.prose}>
        Check these before you start. The rows update as you change the setup.
      </p>
      <ul className={styles.list} role="list">
        {rows.map((row) => (
          <li key={row.id} className={styles.row}>
            <span className={styles.name}>{row.name}</span>
            <div className={styles.body}>
              <p
                ref={row.id === 'connection' ? connectionStatus : undefined}
                tabIndex={row.id === 'connection' ? -1 : undefined}
                className={styles.status}
              >
                <ToneIcon tone={row.tone} />
                <span>{row.status}</span>
              </p>
              <p className={guide.note}>{row.detail}</p>
              {renderAction(row)}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
