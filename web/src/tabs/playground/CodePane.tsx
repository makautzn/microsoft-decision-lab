import type { ReactElement } from 'react';
import { makeStyles, tokens } from '@fluentui/react-components';
import type { DecisionRequest } from '@shared/index';
import { useSession } from '../../shell/SessionContext';
import { useShell } from '../../shell/ShellContext';
import { CodeSnippets } from '../../ui/snippets/CodeSnippets';

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalS, minWidth: 0 },
  heading: {
    margin: 0,
    fontSize: tokens.fontSizeBase400,
    lineHeight: tokens.lineHeightBase400,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground1,
  },
  text: {
    margin: 0,
    maxWidth: '68ch',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground2,
  },
});

export interface CodePaneProps {
  /** The request the editor currently describes, or null while its state cannot be read. */
  request: DecisionRequest | null;
}

/** The current request as a program that calls the Decision API. */
export function CodePane({ request }: CodePaneProps): ReactElement {
  const styles = useStyles();
  const { info } = useSession();
  const { presenter } = useShell();
  const { connection } = info;

  return (
    <div className={styles.root}>
      <h2 className={styles.heading}>Call it from code</h2>
      {request === null ? (
        <p className={styles.text}>
          There is no request to show yet. Fix the problems listed on the left.
        </p>
      ) : (
        <>
          <p className={styles.text}>
            The same request as a program you can run. It uses your endpoint and deployment once you
            have connected them, and placeholders until then.
          </p>
          <CodeSnippets
            request={request}
            endpoint={presenter ? null : connection.endpoint}
            deployment={presenter ? null : connection.deployment}
            wire={info.wire}
          />
        </>
      )}
    </div>
  );
}
