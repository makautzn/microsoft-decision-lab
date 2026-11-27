import { useMemo, type ReactElement } from 'react';
import { makeStyles, tokens } from '@fluentui/react-components';
import { toWireBody, type DecisionRequest } from '@shared/index';
import { useSession } from '../../shell/SessionContext';
import { useShell } from '../../shell/ShellContext';
import { RawJson } from '../../ui/viz/RawJson';
import { previewBody } from './preview';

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

export interface RequestPreviewProps {
  /** The request the editor currently describes, or null while its state cannot be read. */
  request: DecisionRequest | null;
}

/** The JSON body the lab sends for the current draft, exactly as the wire format shapes it. */
export function RequestPreview({ request }: RequestPreviewProps): ReactElement {
  const styles = useStyles();
  const { info } = useSession();
  const { presenter } = useShell();
  const deployment = (presenter ? null : info.connection.deployment) ?? '<deployment-name>';
  const bodies = useMemo(
    () =>
      request === null
        ? null
        : {
            shown: previewBody(request, deployment, info.wire),
            full: toWireBody(request, deployment, info.wire),
          },
    [request, deployment, info.wire],
  );
  const hasImages = request !== null && Object.keys(request.assets ?? {}).length > 0;

  return (
    <div className={styles.root}>
      <h2 className={styles.heading}>Request</h2>
      {bodies === null ? (
        <p className={styles.text}>
          There is no request to show yet. Fix the problems listed on the left.
        </p>
      ) : (
        <>
          <p className={styles.text}>
            This is the JSON the lab sends to your deployment for the request on the left.
            {hasImages ? ' Image data is shortened here; Copy JSON takes it in full.' : ''}
          </p>
          <RawJson noun="request" defaultOpen value={bodies.shown} copyValue={bodies.full} />
        </>
      )}
    </div>
  );
}
