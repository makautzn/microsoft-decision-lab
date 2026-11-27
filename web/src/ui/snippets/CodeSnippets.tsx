import { useId, useMemo, useState, type ReactElement } from 'react';
import {
  makeStyles,
  Tab,
  TabList,
  tokens,
  type SelectTabData,
  type SelectTabEvent,
} from '@fluentui/react-components';
import {
  SNIPPET_LANGUAGES,
  generateSnippet,
  snippetFileName,
  snippetNote,
  snippetPrerequisites,
  type DecisionRequest,
  type SnippetAuth,
  type SnippetLanguage,
  type WireOptions,
} from '@shared/index';
import { CopyButton } from '../CopyButton';
import { Segmented, type SegmentedOption } from '../Segmented';

/** Longest snippet drawn on screen; copying always takes the whole snippet. */
const MAX_SHOWN = 100_000;

const AUTH_OPTIONS: readonly SegmentedOption<SnippetAuth>[] = [
  { value: 'entra', label: 'Microsoft Entra ID' },
  { value: 'apiKey', label: 'API key' },
];

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalM,
    minWidth: 0,
    maxWidth: '100%',
  },
  tabs: { flexWrap: 'wrap', maxWidth: '100%' },
  panel: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalM, minWidth: 0 },
  authRow: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: tokens.spacingHorizontalM,
    rowGap: tokens.spacingVerticalXS,
  },
  segmented: { flexWrap: 'wrap', maxWidth: '100%' },
  caption: {
    margin: 0,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground2,
  },
  prerequisites: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXXS,
    minWidth: 0,
  },
  list: {
    margin: 0,
    paddingInlineStart: tokens.spacingHorizontalXL,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    color: tokens.colorNeutralForeground1,
    overflowWrap: 'anywhere',
  },
  bar: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: tokens.spacingHorizontalM,
    rowGap: tokens.spacingVerticalXS,
  },
  fileName: {
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground2,
  },
  pre: {
    margin: 0,
    minWidth: 0,
    maxWidth: '100%',
    maxHeight: '420px',
    overflow: 'auto',
    padding: tokens.spacingHorizontalM,
    borderRadius: tokens.borderRadiusMedium,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground2,
    color: tokens.colorNeutralForeground1,
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    whiteSpace: 'pre',
    ':focus-visible': {
      outline: `2px solid ${tokens.colorStrokeFocus2}`,
      outlineOffset: '-2px',
    },
  },
  // Browsers give <code> their own monospace font and size; the block's apply instead.
  code: { fontFamily: 'inherit', fontSize: 'inherit', lineHeight: 'inherit' },
  note: {
    margin: 0,
    maxWidth: '72ch',
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    color: tokens.colorNeutralForeground2,
  },
});

function isSnippetLanguage(value: unknown): value is SnippetLanguage {
  return SNIPPET_LANGUAGES.some((entry) => entry.id === value);
}

export interface CodeSnippetsProps {
  /** The request to send: the same one the editor holds. */
  request: DecisionRequest;
  /** The resource endpoint. A placeholder is written until it is known. */
  endpoint?: string | null;
  /** The deployment name. A placeholder is written until it is known. */
  deployment?: string | null;
  wire?: Partial<WireOptions>;
  defaultLanguage?: SnippetLanguage;
  defaultAuth?: SnippetAuth;
}

/** The request as a runnable program in the chosen language, with a copy button. The parent supplies the heading. */
export function CodeSnippets({
  request,
  endpoint = null,
  deployment = null,
  wire,
  defaultLanguage = 'curl',
  defaultAuth = 'entra',
}: CodeSnippetsProps): ReactElement {
  const styles = useStyles();
  const ids = useId();
  const [language, setLanguage] = useState<SnippetLanguage>(defaultLanguage);
  const [auth, setAuth] = useState<SnippetAuth>(defaultAuth);

  // A fresh `wire` object on every render must not regenerate the snippet, so it is compared by content.
  const wireKey = JSON.stringify(wire ?? {});
  const snippet = useMemo(() => {
    try {
      return generateSnippet(request, {
        language,
        auth,
        endpoint,
        deployment,
        wire: JSON.parse(wireKey),
      });
    } catch {
      return null;
    }
  }, [request, language, auth, endpoint, deployment, wireKey]);

  const tabId = (id: SnippetLanguage) => `${ids}-tab-${id}`;
  const panelId = `${ids}-panel`;
  const prerequisitesId = `${ids}-prerequisites`;
  const languageLabel = SNIPPET_LANGUAGES.find((entry) => entry.id === language)?.label ?? language;
  const clipped = snippet !== null && snippet.length > MAX_SHOWN;

  function onTabSelect(_event: SelectTabEvent, data: SelectTabData) {
    if (isSnippetLanguage(data.value)) setLanguage(data.value);
  }

  return (
    <div className={styles.root}>
      <TabList
        size="small"
        aria-label="Snippet language"
        className={styles.tabs}
        selectedValue={language}
        selectTabOnFocus
        onTabSelect={onTabSelect}
      >
        {SNIPPET_LANGUAGES.map(({ id, label }) => (
          <Tab
            key={id}
            id={tabId(id)}
            value={id}
            aria-controls={id === language ? panelId : undefined}
          >
            {label}
          </Tab>
        ))}
      </TabList>

      <div role="tabpanel" id={panelId} aria-labelledby={tabId(language)} className={styles.panel}>
        <div className={styles.authRow}>
          <span className={styles.caption} aria-hidden="true">
            Authentication
          </span>
          <Segmented
            label="Authentication"
            value={auth}
            options={AUTH_OPTIONS}
            onChange={(next) => setAuth(next)}
            className={styles.segmented}
          />
        </div>

        <div className={styles.prerequisites}>
          <p id={prerequisitesId} className={styles.caption}>
            Prerequisites
          </p>
          <ul aria-labelledby={prerequisitesId} className={styles.list}>
            {snippetPrerequisites(language, auth).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>

        {snippet === null ? (
          <p className={styles.note}>
            This request could not be turned into a snippet. Check it in the editor and try again.
          </p>
        ) : (
          <>
            <div className={styles.bar}>
              <span className={styles.fileName}>{snippetFileName(language)}</span>
              <CopyButton text={snippet} label="Copy snippet" />
            </div>
            <pre
              className={styles.pre}
              role="region"
              tabIndex={0}
              aria-label={`${languageLabel} code`}
            >
              <code className={styles.code}>{clipped ? snippet.slice(0, MAX_SHOWN) : snippet}</code>
            </pre>
            {clipped && (
              <p className={styles.note}>
                Showing the first {MAX_SHOWN.toLocaleString('en-US')} characters. Copy snippet takes
                all of it.
              </p>
            )}
            <p className={styles.note}>{snippetNote(auth, { endpoint, deployment })}</p>
          </>
        )}
      </div>
    </div>
  );
}
