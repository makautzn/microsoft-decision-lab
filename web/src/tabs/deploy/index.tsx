import { useCallback, useState, type ReactElement } from 'react';
import { makeStyles, tokens } from '@fluentui/react-components';
import { DECISION_MODEL_NAME } from '@shared/constants';
import { TROUBLESHOOTING } from '@shared/troubleshooting';
import { tabById } from '../../nav';
import { useShell } from '../../shell/ShellContext';
import { PageHeader } from '../../ui/PageHeader';
import { Segmented } from '../../ui/Segmented';
import { AccessSection } from './AccessSection';
import { detectShell, SHELLS, type Shell } from './commands';
import { ConnectSection } from './ConnectSection';
import { DeploySection, type DeployForm } from './DeploySection';
import { LimitsSection } from './LimitsSection';
import { PrerequisitesSection } from './PrerequisitesSection';
import { useDeployStyles } from './styles';
import { resolveTopic } from './topic';
import { TroubleshootingSection } from './TroubleshootingSection';

const useStyles = makeStyles({
  page: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXXL,
    minWidth: 0,
  },
  shellChoice: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: tokens.spacingHorizontalS,
    rowGap: tokens.spacingVerticalXS,
  },
  shellLabel: {
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
  },
  shellOptions: {
    flexWrap: 'wrap',
    maxWidth: '100%',
  },
});

const INITIAL_FORM: DeployForm = {
  account: '',
  resourceGroup: '',
  deployment: DECISION_MODEL_NAME,
  sku: 'GlobalStandard',
  capacity: '1',
};

export default function DeployTab(): ReactElement {
  const styles = useDeployStyles();
  const local = useStyles();
  const { presenter, route } = useShell();
  const [form, setForm] = useState<DeployForm>(INITIAL_FORM);
  const [shell, setShell] = useState<Shell>(() => detectShell(navigator.userAgent));
  const [revealCount, setRevealCount] = useState(0);

  const update = useCallback(
    (patch: Partial<DeployForm>) => setForm((current) => ({ ...current, ...patch })),
    [],
  );
  const reveal = useCallback(() => setRevealCount((count) => count + 1), []);
  const topic = resolveTopic(route.params.get('topic'), TROUBLESHOOTING);

  return (
    <>
      <PageHeader
        title={tabById('deploy').label}
        description={`Get ${DECISION_MODEL_NAME} running in Microsoft Foundry and connected to this lab. Generate the commands, then use the troubleshooting guide when a call fails.`}
        actions={
          <div className={local.shellChoice}>
            <span className={local.shellLabel}>Commands for</span>
            <Segmented<Shell>
              label="Shell for generated commands"
              value={shell}
              options={SHELLS}
              onChange={setShell}
              className={local.shellOptions}
            />
          </div>
        }
      />
      <div className={local.page}>
        {presenter && (
          <p className={styles.note}>
            Presenter mode hides saved connection details only. Values you type in this tab, and the
            commands built from them, are shown as typed.
          </p>
        )}
        <PrerequisitesSection />
        <DeploySection form={form} onChange={update} shell={shell} />
        <AccessSection
          shell={shell}
          account={form.account}
          resourceGroup={form.resourceGroup}
          onReveal={reveal}
        />
        <ConnectSection
          shell={shell}
          account={form.account}
          resourceGroup={form.resourceGroup}
          deployment={form.deployment}
          onReveal={reveal}
        />
        <LimitsSection onReveal={reveal} />
        <TroubleshootingSection topic={topic} revealCount={revealCount} />
      </div>
    </>
  );
}
