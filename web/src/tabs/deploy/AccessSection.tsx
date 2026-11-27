import { useState, type ReactElement } from 'react';
import { makeStyles } from '@fluentui/react-components';
import { LINKS, ROLES } from '@shared/constants';
import { Segmented } from '../../ui/Segmented';
import { CodeBlock } from './CodeBlock';
import { buildRoleCommand, type RoleKey, type Shell } from './commands';
import { EntryLink, ExternalLink } from './parts';
import { Section } from './Section';
import { useDeployStyles } from './styles';
import { TextField } from './TextField';
import { blockedReason, FIELD_LABEL, visibleMessage } from './validation';

const GIT_BASH_DOC = 'https://github.com/Azure/azure-cli/blob/dev/doc/use_cli_with_git_bash.md';

const useStyles = makeStyles({
  segmented: {
    flexWrap: 'wrap',
    maxWidth: '100%',
  },
});

const ROLE_OPTIONS = [
  { value: 'call', label: ROLES.call },
  { value: 'deploy', label: ROLES.deploy },
] as const satisfies readonly { value: RoleKey; label: string }[];

export interface AccessSectionProps {
  shell: Shell;
  /** From the deploy form: the command looks up the resource ID from these. */
  account: string;
  resourceGroup: string;
  onReveal: () => void;
}

export function AccessSection({
  shell,
  account,
  resourceGroup,
  onReveal,
}: AccessSectionProps): ReactElement {
  const styles = useDeployStyles();
  const local = useStyles();
  const [assignee, setAssignee] = useState('');
  const [assigneeTouched, setAssigneeTouched] = useState(false);
  const [role, setRole] = useState<RoleKey>('call');
  const result = buildRoleCommand({ role, assignee, account, resourceGroup, shell });

  return (
    <Section title="Give people access">
      <p className={styles.prose}>Assign both roles on the Foundry resource.</p>
      <ul className={styles.list}>
        <li>{ROLES.deploy}: for whoever creates the deployment.</li>
        <li>
          {ROLES.call}: for everyone who calls the model with Microsoft Entra ID, including whoever
          runs this lab. The Owner and Contributor roles do not give inference access.
        </li>
      </ul>
      <p className={styles.prose}>
        Assigning a role needs permission to write role assignments, for example the Owner or User
        Access Administrator role. Use a security group where you can, and add people to the group.
      </p>
      <p className={styles.prose}>
        A new role assignment can take up to 5 minutes to take effect, so wait before the first
        call. Until then you may see <EntryLink id="forbidden" onReveal={onReveal} />. Adding or
        removing people in a security group takes effect immediately.{' '}
        <ExternalLink href={LINKS.configureEntra}>
          Configure keyless authentication with Microsoft Entra ID
        </ExternalLink>
      </p>

      <div className={styles.fields}>
        <TextField
          label={FIELD_LABEL.assignee}
          value={assignee}
          onChange={setAssignee}
          onBlur={() => setAssigneeTouched(true)}
          message={visibleMessage('assignee', result.issues, assignee, assigneeTouched)}
          placeholder="name@contoso.com"
          hint="A user sign-in name, a service principal name or an object ID. For a group, use its object ID."
        />
      </div>

      <div className={styles.stack}>
        <p className={styles.label} aria-hidden="true">
          Role to assign
        </p>
        <Segmented<RoleKey>
          label="Role to assign"
          value={role}
          options={ROLE_OPTIONS}
          onChange={setRole}
          className={local.segmented}
        />
      </div>

      <CodeBlock
        label="Role assignment command"
        code={result.command}
        copyLabel="Copy role command"
        blockedReason={blockedReason(result.issues, ['account', 'resourceGroup'])}
      />

      {shell === 'bash' && (
        <p className={styles.note}>
          In Git Bash on Windows, put <code className={styles.code}>MSYS_NO_PATHCONV=1</code> in
          front of <code className={styles.code}>az role assignment create</code>. Otherwise Git
          Bash rewrites the scope, which starts with{' '}
          <code className={styles.code}>/subscriptions</code>, as a file path.{' '}
          <ExternalLink href={GIT_BASH_DOC}>Use Azure CLI with Git Bash</ExternalLink>
        </p>
      )}
    </Section>
  );
}
