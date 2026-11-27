import { useId, useMemo, useState, type ReactElement } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  DialogTrigger,
  Textarea,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { ClipboardPasteRegular } from '@fluentui/react-icons';
import { checkDecisionRequestJson } from '@shared/index';
import { plural } from '../../format';
import { countIssues } from '../../questions/draft';
import { IssueList } from '../../questions/IssueList';
import { summarizeProblems } from '../../questions/labels';
import { loadRequest } from './playgroundStore';

const useStyles = makeStyles({
  content: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalS, minWidth: 0 },
  text: {
    margin: 0,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground2,
  },
  area: { width: '100%' },
  mono: {
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
  },
  status: {
    margin: 0,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground1,
  },
});

export interface PasteDialogProps {
  announce: (message: string) => void;
}

/** Loads a request pasted as JSON, checking it as it is pasted. A request with problems can still be loaded and fixed in the editor. */
export function PasteDialog({ announce }: PasteDialogProps): ReactElement {
  const styles = useStyles();
  const issuesId = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const check = useMemo(() => (text.trim() === '' ? null : checkDecisionRequestJson(text)), [text]);
  const request = check?.request ?? null;
  const problems = check === null ? '' : summarizeProblems(countIssues(check.issues));

  function load(): void {
    if (request === null) return;
    loadRequest(request, null);
    announce('Loaded the pasted request.');
    setOpen(false);
  }

  let status = 'Paste a request to check it.';
  if (check !== null) {
    if (request === null)
      status = `This cannot be loaded${problems === '' ? '.' : `: ${problems}.`}`;
    else if (problems === '')
      status = `Ready to load: ${plural(Object.keys(request.questions).length, 'question')}.`;
    else status = `Can be loaded, with ${problems}.`;
  }

  return (
    <Dialog
      modalType="modal"
      open={open}
      onOpenChange={(_event, data) => {
        setOpen(data.open);
        if (data.open) setText('');
      }}
    >
      <DialogTrigger disableButtonEnhancement>
        <Button icon={<ClipboardPasteRegular />}>Paste JSON</Button>
      </DialogTrigger>
      <DialogSurface>
        <DialogBody>
          <DialogTitle>Paste a request</DialogTitle>
          <DialogContent className={styles.content}>
            <p className={styles.text}>
              Paste the JSON body of a Decision request: its state, questions and optional assets. A
              “model” field is ignored because the lab uses your deployment. Loading replaces your
              current draft, and Undo brings it back.
            </p>
            <Textarea
              className={styles.area}
              textarea={{ className: styles.mono }}
              aria-label="Request JSON"
              aria-describedby={check !== null && check.issues.length > 0 ? issuesId : undefined}
              rows={12}
              resize="vertical"
              spellCheck={false}
              value={text}
              onChange={(_, data) => setText(data.value)}
            />
            <p className={styles.status} aria-live="polite">
              {status}
            </p>
            {check !== null && <IssueList issues={check.issues} id={issuesId} />}
          </DialogContent>
          <DialogActions>
            <DialogTrigger disableButtonEnhancement>
              <Button appearance="secondary">Cancel</Button>
            </DialogTrigger>
            <Button appearance="primary" disabledFocusable={request === null} onClick={load}>
              Load request
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
