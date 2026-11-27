import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactElement,
} from 'react';
import {
  Button,
  Menu,
  MenuButton,
  MenuGroup,
  MenuGroupHeader,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  ArrowUploadRegular,
  CheckmarkRegular,
  CopyRegular,
  DeleteRegular,
  ErrorCircleRegular,
  ImageAddRegular,
  ImageRegular,
  WarningRegular,
} from '@fluentui/react-icons';
import { assetRef } from '@shared/index';
import type { Draft } from '../questions/draft';
import { flushFocus, requestFocus, useFocusTarget } from '../questions/focus';
import { copyText } from '../ui/clipboard';
import {
  ASSET_LIMIT_MESSAGE,
  addAsset,
  assetCountLabel,
  assetFocusId,
  assetMeta,
  assetRoom,
  assetSummaries,
  assetUsage,
  describeAdded,
  describeRemoved,
  focusAfterRemoval,
  readUploads,
  removeAsset,
  type AssetSummary,
} from './assetEdit';
import { generateFixtureAsset } from './generators';
import { SAMPLE_GROUPS, sampleFixture, type SampleImage } from './samples';

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalS, minWidth: 0 },
  head: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    columnGap: tokens.spacingHorizontalM,
    rowGap: tokens.spacingVerticalXS,
  },
  heading: {
    margin: 0,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground1,
  },
  hint: {
    margin: 0,
    maxWidth: '68ch',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground2,
  },
  code: {
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    overflowWrap: 'anywhere',
  },
  meta: {
    margin: 0,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground3,
  },
  list: {
    listStyleType: 'none',
    margin: 0,
    padding: 0,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  item: {
    minWidth: 0,
    padding: `${tokens.spacingVerticalXS} 0`,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  row: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: tokens.spacingHorizontalM,
    rowGap: tokens.spacingVerticalXS,
  },
  thumb: {
    width: '64px',
    height: '48px',
    flexShrink: 0,
    boxSizing: 'border-box',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusSmall,
    backgroundColor: tokens.colorNeutralBackground3,
    color: tokens.colorNeutralForeground3,
  },
  thumbImage: { display: 'block', width: '100%', height: '100%', objectFit: 'contain' },
  placeholder: { fontSize: '24px' },
  info: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '9rem',
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXXS,
  },
  name: {
    minWidth: 0,
    overflowWrap: 'anywhere',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground1,
  },
  detail: {
    minWidth: 0,
    overflowWrap: 'anywhere',
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground3,
  },
  warning: {
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    columnGap: tokens.spacingHorizontalXS,
    alignItems: 'start',
    minWidth: 0,
    overflowWrap: 'anywhere',
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorStatusWarningForeground1,
  },
  actions: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: tokens.spacingHorizontalXS,
    rowGap: tokens.spacingVerticalXXS,
  },
  controls: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: tokens.spacingHorizontalS,
    rowGap: tokens.spacingVerticalXS,
  },
  problems: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXS,
    minWidth: 0,
  },
  problem: {
    margin: 0,
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    columnGap: tokens.spacingHorizontalS,
    alignItems: 'start',
    minWidth: 0,
    overflowWrap: 'anywhere',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground1,
  },
  problemIcon: {
    flexShrink: 0,
    marginTop: '2px',
    fontSize: '16px',
    color: tokens.colorStatusDangerForeground1,
  },
  smallIcon: { flexShrink: 0, marginTop: '1px', fontSize: '14px' },
});

/** How long "Copied" stays on a button before it goes back to "Copy reference". */
const FEEDBACK_MS = 2000;

interface CopyReferenceProps {
  name: string;
  announce: (message: string) => void;
}

/** Copies `image:<name>`, so that it can be pasted into the situation or a question. */
function CopyReferenceButton({ name, announce }: CopyReferenceProps): ReactElement {
  // A new object for every click, so that a second click restarts the timer.
  const [feedback, setFeedback] = useState<{ copied: boolean } | null>(null);

  useEffect(() => {
    if (feedback === null) return;
    const timer = window.setTimeout(() => setFeedback(null), FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const copy = async (): Promise<void> => {
    const reference = assetRef(name);
    const copied = await copyText(reference);
    setFeedback({ copied });
    announce(
      copied
        ? `Copied ${reference} to the clipboard.`
        : `Could not copy. Type ${reference} instead.`,
    );
  };

  const label = feedback === null ? 'Copy reference' : feedback.copied ? 'Copied' : 'Copy failed';
  return (
    <Button
      size="small"
      appearance="subtle"
      icon={
        feedback === null ? (
          <CopyRegular />
        ) : feedback.copied ? (
          <CheckmarkRegular />
        ) : (
          <ErrorCircleRegular />
        )
      }
      aria-label={feedback === null ? `Copy reference for ${name}` : `${label} for ${name}`}
      onClick={() => void copy()}
    >
      {label}
    </Button>
  );
}

interface AssetRowProps {
  summary: AssetSummary;
  onRemove: (summary: AssetSummary) => void;
  announce: (message: string) => void;
}

function AssetRow({ summary, onRemove, announce }: AssetRowProps): ReactElement {
  const styles = useStyles();
  const removeRef = useFocusTarget(assetFocusId.remove(summary.name));
  const { name } = summary;
  return (
    <li className={styles.item}>
      <div className={styles.row}>
        <div className={styles.thumb}>
          {summary.dataUrl === null ? (
            <ImageRegular className={styles.placeholder} aria-hidden />
          ) : (
            <img className={styles.thumbImage} src={summary.dataUrl} alt={name} decoding="async" />
          )}
        </div>
        <div className={styles.info}>
          <span className={styles.name}>{name}</span>
          <span className={styles.detail}>{assetMeta(summary)}</span>
          <span className={styles.detail}>{assetUsage(summary)}</span>
          {summary.problem !== null && (
            <span className={styles.warning}>
              <WarningRegular className={styles.smallIcon} aria-hidden />
              <span>{summary.problem}</span>
            </span>
          )}
        </div>
        <div className={styles.actions}>
          <CopyReferenceButton name={name} announce={announce} />
          <Button
            ref={removeRef}
            size="small"
            appearance="subtle"
            icon={<DeleteRegular />}
            aria-label={`Remove ${name}`}
            onClick={() => onRemove(summary)}
          >
            Remove
          </Button>
        </div>
      </div>
    </li>
  );
}

interface Problems {
  /** Changes with every report, so that a repeated problem is announced again. */
  round: number;
  messages: readonly string[];
}

export interface AssetsEditorProps {
  draft: Draft;
  edit: (change: (draft: Draft) => Draft) => void;
  announce: (message: string) => void;
}

/**
 * The images of a request: what is attached, and the buttons that attach a picture from a file or a sample from
 * the lab's own generators. The Playground supplies the heading above it and calls `flushFocus` after it renders.
 */
export function AssetsEditor({ draft, edit, announce }: AssetsEditorProps): ReactElement {
  const styles = useStyles();
  const headingId = useId();
  const noteId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const uploadRef = useFocusTarget(assetFocusId.upload);
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [problems, setProblems] = useState<Problems>({ round: 0, messages: [] });
  const summaries = useMemo(() => assetSummaries(draft), [draft]);
  const atLimit = assetRoom(draft) === 0;
  const blocked = busy || atLimit;
  const note = busy ? 'Adding image…' : atLimit ? ASSET_LIMIT_MESSAGE : null;

  // Moves focus to the control requested by a removal, now that the rows have changed.
  useEffect(() => {
    flushFocus();
  });

  const report = (messages: readonly string[]): void => {
    setProblems((current) => ({ round: current.round + 1, messages }));
  };
  const clearProblems = (): void => {
    setProblems((current) =>
      current.messages.length === 0 ? current : { round: current.round, messages: [] },
    );
  };

  const upload = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    // Clearing the field lets the same file be chosen again later.
    input.value = '';
    if (files.length === 0 || blocked) return;
    clearProblems();
    setBusy(true);
    try {
      const result = await readUploads(files, Object.keys(draft.assets));
      if (result.accepted.length > 0) {
        edit((current) =>
          result.accepted.reduce((next, image) => addAsset(next, image.name, image.asset), current),
        );
        announce(describeAdded(result.accepted.map((image) => image.name)));
      }
      if (result.problems.length > 0) report(result.problems);
    } finally {
      setBusy(false);
    }
  };

  const addSample = async (sample: SampleImage): Promise<void> => {
    if (blocked) return;
    clearProblems();
    setBusy(true);
    try {
      const result = await generateFixtureAsset(sampleFixture(sample, Object.keys(draft.assets)));
      if (!result.ok) {
        report([result.message]);
        return;
      }
      edit((current) => addAsset(current, result.name, result.asset));
      announce(describeAdded([result.name]));
    } finally {
      setBusy(false);
    }
  };

  const remove = (summary: AssetSummary): void => {
    clearProblems();
    requestFocus(
      focusAfterRemoval(
        summaries.map((item) => item.name),
        summary.name,
      ),
    );
    edit((current) => removeAsset(current, summary.name));
    announce(describeRemoved(summary.name, summary.referenced));
  };

  return (
    <section className={styles.root} aria-labelledby={headingId}>
      <div className={styles.head}>
        <h3 id={headingId} className={styles.heading}>
          Images
        </h3>
        {summaries.length > 0 && (
          <span className={styles.meta}>{assetCountLabel(summaries.length)}</span>
        )}
      </div>
      <p className={styles.hint}>
        Attach pictures and refer to them as <code className={styles.code}>image:&lt;name&gt;</code>{' '}
        in the situation or in a question&apos;s instructions.
      </p>
      {summaries.length === 0 ? (
        <p className={styles.hint}>No images are attached yet.</p>
      ) : (
        <ul className={styles.list} role="list">
          {summaries.map((summary) => (
            <AssetRow key={summary.name} summary={summary} onRemove={remove} announce={announce} />
          ))}
        </ul>
      )}
      <div className={styles.controls}>
        <Button
          ref={uploadRef}
          size="small"
          icon={<ArrowUploadRegular />}
          disabledFocusable={blocked}
          aria-describedby={note === null ? undefined : noteId}
          onClick={() => inputRef.current?.click()}
        >
          Upload image
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,.png,.jpg,.jpeg"
          multiple
          hidden
          tabIndex={-1}
          onChange={(event) => void upload(event)}
        />
        <Menu open={menuOpen} onOpenChange={(_, data) => setMenuOpen(data.open && !blocked)}>
          <MenuTrigger disableButtonEnhancement>
            <MenuButton
              size="small"
              icon={<ImageAddRegular />}
              disabledFocusable={blocked}
              aria-describedby={note === null ? undefined : noteId}
            >
              Add sample image
            </MenuButton>
          </MenuTrigger>
          <MenuPopover>
            <MenuList>
              {SAMPLE_GROUPS.map((group) => (
                <MenuGroup key={group.label}>
                  <MenuGroupHeader>{group.label}</MenuGroupHeader>
                  {group.samples.map((sample) => (
                    <MenuItem key={sample.id} onClick={() => void addSample(sample)}>
                      {sample.label}
                    </MenuItem>
                  ))}
                </MenuGroup>
              ))}
            </MenuList>
          </MenuPopover>
        </Menu>
      </div>
      {note !== null && (
        <p id={noteId} className={styles.meta}>
          {note}
        </p>
      )}
      {problems.messages.length > 0 && (
        <div key={problems.round} className={styles.problems} role="alert">
          {problems.messages.map((message, index) => (
            <p key={`${index}:${message}`} className={styles.problem}>
              <ErrorCircleRegular className={styles.problemIcon} aria-hidden />
              <span>{message}</span>
            </p>
          ))}
        </div>
      )}
      <p className={styles.meta}>
        Sample images are synthetic illustrations, not photographs, so they demonstrate how
        attaching images works rather than how accurate the model is on real photos.
      </p>
    </section>
  );
}
