import { useEffect, useId, useMemo, useRef, type ReactElement, type SyntheticEvent } from 'react';
import {
  Button,
  Field,
  MessageBar,
  MessageBarBody,
  Textarea,
  ToggleButton,
  makeStyles,
  mergeClasses,
  tokens,
} from '@fluentui/react-components';
import { CheckmarkRegular } from '@fluentui/react-icons';
import {
  selectInputColumns,
  selectStateIssues,
  selectStatePreview,
  selectTaskIssues,
  setStateModeTo,
  setStateTemplate,
  toggleStateField,
  useEvalSelector,
} from '../../eval/evalStore';
import { insertPlaceholder, type StateMode } from '../../eval/taskBuilder';
import { IssueList } from '../../questions/IssueList';
import { Segmented } from '../../ui/Segmented';
import { partitionTaskIssues } from './issues';
import { Section } from './Section';
import { useEvaluateStyles } from './styles';

const MODES: ReadonlyArray<{ value: StateMode; label: string }> = [
  { value: 'template', label: 'Text template' },
  { value: 'json', label: 'JSON of fields' },
];

const useStyles = makeStyles({
  chips: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: tokens.spacingHorizontalS,
    rowGap: tokens.spacingVerticalS,
    minWidth: 0,
  },
  preview: {
    margin: 0,
    maxWidth: '100%',
    maxHeight: '280px',
    overflow: 'auto',
    padding: tokens.spacingVerticalS,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground2,
    color: tokens.colorNeutralForeground1,
    fontFamily: tokens.fontFamilyBase,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    ':focus-visible': { outline: `2px solid ${tokens.colorStrokeFocus2}`, outlineOffset: '2px' },
  },
  json: {
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
  },
});

export interface StateSectionProps {
  announce: (message: string) => void;
}

/** What each request tells the model about a record: a text template with fields, or those fields as JSON. */
export function StateSection({ announce }: StateSectionProps): ReactElement {
  const styles = useStyles();
  const shared = useEvaluateStyles();
  const chipsLabelId = useId();
  const hasDataset = useEvalSelector((state) => state.dataset !== null);
  const stateMode = useEvalSelector((state) => state.stateMode);
  const template = useEvalSelector((state) => state.stateTemplate);
  const fields = useEvalSelector((state) => state.stateFields);
  const running = useEvalSelector((state) => state.activeRun !== null);
  const columns = useEvalSelector(selectInputColumns);
  const preview = useEvalSelector(selectStatePreview);
  const draftIssues = useEvalSelector(selectStateIssues);
  const taskIssues = useEvalSelector(selectTaskIssues);
  const issues = useMemo(
    () => [...draftIssues, ...partitionTaskIssues(taskIssues).state],
    [draftIssues, taskIssues],
  );

  const areaRef = useRef<HTMLTextAreaElement>(null);
  const selection = useRef<{ start: number; end: number } | null>(null);
  const pendingCaret = useRef<number | null>(null);

  // After a chip adds a placeholder the textarea has its new value; put the caret behind the placeholder.
  useEffect(() => {
    const caret = pendingCaret.current;
    const area = areaRef.current;
    if (caret === null || !area) return;
    pendingCaret.current = null;
    area.focus();
    area.setSelectionRange(caret, caret);
    selection.current = { start: caret, end: caret };
  });

  function rememberSelection(event: SyntheticEvent<HTMLTextAreaElement>): void {
    const { selectionStart, selectionEnd } = event.currentTarget;
    selection.current = { start: selectionStart, end: selectionEnd };
  }

  function insert(field: string): void {
    const result = insertPlaceholder(template, field, selection.current ?? undefined);
    pendingCaret.current = result.caret;
    setStateTemplate(result.text);
    announce(`Added ${field} to the text.`);
  }

  if (!hasDataset) {
    return (
      <Section title="What the model sees">
        <p className={shared.prose}>
          Choose a dataset first. Its fields are what you pick from here.
        </p>
      </Section>
    );
  }

  const templateMode = stateMode === 'template';
  const hasErrors = issues.some((issue) => issue.severity === 'error');
  return (
    <Section title="What the model sees">
      <p className={shared.prose}>
        The model reads a description of each record. Write it as text, and put a field name in
        double braces, like {'{{field}}'}, where that record’s value should go. Or send the fields
        you choose as JSON. The correct answers, the grouping columns and the current system’s score
        are never offered, so the model cannot see them.
      </p>
      <Segmented<StateMode>
        label="How each record is written"
        value={stateMode}
        options={MODES}
        disabled={running}
        onChange={setStateModeTo}
      />

      <div className={shared.tight}>
        <span id={chipsLabelId} className={shared.note}>
          {templateMode ? 'Add a field to the text at the cursor' : 'Fields sent to the model'}
        </span>
        <div className={styles.chips} role="group" aria-labelledby={chipsLabelId}>
          {columns.map((name) =>
            templateMode ? (
              <Button
                key={name}
                size="small"
                disabledFocusable={running}
                aria-label={`Add ${name} to the text`}
                onClick={() => {
                  insert(name);
                }}
              >
                {name}
              </Button>
            ) : (
              <ToggleButton
                key={name}
                size="small"
                checked={fields.includes(name)}
                disabledFocusable={running}
                icon={fields.includes(name) ? <CheckmarkRegular /> : undefined}
                onClick={() => {
                  toggleStateField(name);
                }}
              >
                {name}
              </ToggleButton>
            ),
          )}
        </div>
      </div>

      {templateMode && (
        <Field
          label="Text for each record"
          hint={'Put {{field}} where a record’s value should go.'}
        >
          <Textarea
            ref={areaRef}
            rows={8}
            resize="vertical"
            disabled={running}
            aria-invalid={hasErrors || undefined}
            value={template}
            onChange={(_event, data) => {
              setStateTemplate(data.value);
            }}
            onSelect={rememberSelection}
          />
        </Field>
      )}

      <IssueList issues={issues} />

      {preview && (
        <div className={shared.stack}>
          <h3 className={shared.subhead}>
            {preview.recordId
              ? `What the model gets for record ${preview.recordId}`
              : 'What the model gets for the first record'}
          </h3>
          {preview.missing.length > 0 && (
            <MessageBar intent="warning" layout="multiline">
              <MessageBarBody>
                The first record has no value for {preview.missing.join(', ')}. A record with a
                missing field fails without being sent to the model.
              </MessageBarBody>
            </MessageBar>
          )}
          <pre
            className={mergeClasses(styles.preview, preview.isJson && styles.json)}
            role="region"
            aria-label="What the model gets for the first record"
            tabIndex={0}
          >
            {preview.text}
          </pre>
        </div>
      )}
    </Section>
  );
}
