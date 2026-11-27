import { useState, type ReactElement } from 'react';
import {
  Button,
  Field,
  Input,
  MessageBar,
  MessageBarBody,
  Textarea,
} from '@fluentui/react-components';
import { formatInteger } from '../../format';
import { CopyButton } from '../../ui/CopyButton';
import { Disclosure } from './Disclosure';
import {
  DEFAULT_SYSTEM_PROMPT,
  MAX_SYSTEM_PROMPT_LENGTH,
  previewRequest,
  readReplyTokens,
} from './llmPrompt';
import { DEFAULT_CHAT_LABEL } from './llmRun';
import { Section } from './Section';
import { useHybridStyles } from './styles';
import { useHybridSettings } from './useHybridSettings';
import type { HybridSource } from './useHybridSource';

// Text that could still become a whole number, so a half-typed value is not flagged before the field is left.
const PARTIAL_TOKENS = /^[\d,\s]*$/;

function RequestView({ source }: { source: HybridSource }): ReactElement {
  const styles = useHybridStyles();
  const { settings } = useHybridSettings();
  const { scenario, chosen } = source;
  const first = chosen?.records[0];
  const tokens = readReplyTokens(settings.maxReplyTokens);

  if (!scenario || !first) {
    return <p className={styles.note}>The request can be shown once the orders have loaded.</p>;
  }
  const preview = previewRequest(scenario.evaluation, first, {
    systemPrompt: settings.systemPrompt,
    maxOutputTokens: tokens.ok ? tokens.value : null,
    label: DEFAULT_CHAT_LABEL,
  });
  if (!preview.ok) {
    return (
      <MessageBar intent="warning" layout="multiline">
        <MessageBarBody>{preview.problem}</MessageBarBody>
      </MessageBar>
    );
  }
  const json = JSON.stringify(preview.request, null, 2);
  return (
    <div className={styles.tight}>
      <div className={styles.controls}>
        <CopyButton text={json} label="Copy the request" />
      </div>
      <pre
        className={styles.json}
        tabIndex={0}
        role="region"
        aria-label="The exact request for the first order"
      >
        {json}
      </pre>
    </div>
  );
}

/** The editor and the exact request, inside the disclosure. Exported so that tests can draw it while it is open. */
export function PromptEditor({ source }: { source: HybridSource }): ReactElement {
  const styles = useHybridStyles();
  const { settings, update } = useHybridSettings();
  const [left, setLeft] = useState(false);
  const tokens = readReplyTokens(settings.maxReplyTokens);
  const tokenProblem =
    !tokens.ok && (left || !PARTIAL_TOKENS.test(settings.maxReplyTokens)) ? tokens.message : null;

  return (
    <>
      <div className={styles.stack}>
        <div className={styles.fieldsWide}>
          <Field
            label="System prompt"
            hint={`${formatInteger(settings.systemPrompt.length)} of ${formatInteger(MAX_SYSTEM_PROMPT_LENGTH)} characters. Sent first. Leave it empty to send none.`}
          >
            <Textarea
              className={styles.promptBox}
              rows={6}
              resize="vertical"
              maxLength={MAX_SYSTEM_PROMPT_LENGTH}
              value={settings.systemPrompt}
              onChange={(_event, data) => {
                update({ systemPrompt: data.value });
              }}
            />
          </Field>
        </div>
        <div className={styles.controls}>
          <Button
            disabledFocusable={settings.systemPrompt === DEFAULT_SYSTEM_PROMPT}
            onClick={() => {
              update({ systemPrompt: DEFAULT_SYSTEM_PROMPT });
            }}
          >
            Reset to the default prompt
          </Button>
        </div>
      </div>

      <div className={styles.stack}>
        <h3 className={styles.subhead}>What the lab adds</h3>
        <ul className={styles.list}>
          <li>The order&apos;s text, built from the same fields as the text Decision gets.</li>
          <li>
            The questions, with their instructions and the criteria for each answer, written out as
            a task.
          </li>
          <li>
            A fixed answer format: one JSON object with an entry for each question and a confidence
            from 0 to 1 for each answer.
          </li>
        </ul>
        <p className={styles.note}>
          Nothing asks the model to be calibrated. The confidence it gives is its own statement, and
          the comparison uses it as a score.
        </p>
      </div>

      <div className={styles.stack}>
        <h3 className={styles.subhead}>Show the exact request for one order</h3>
        <RequestView source={source} />
      </div>

      <div className={styles.stack}>
        <h3 className={styles.subhead}>Advanced</h3>
        <div className={styles.fieldsWide}>
          <Field
            label="Reply length limit (tokens)"
            hint={
              tokenProblem
                ? undefined
                : 'Leave blank to use the server\u2019s default. A reply that stops at the limit counts as a failed order.'
            }
            validationState={tokenProblem ? 'error' : 'none'}
            validationMessage={tokenProblem ?? undefined}
          >
            <Input
              value={settings.maxReplyTokens}
              inputMode="numeric"
              autoComplete="off"
              onChange={(_event, data) => {
                setLeft(false);
                update({ maxReplyTokens: data.value });
              }}
              onBlur={() => {
                setLeft(true);
              }}
            />
          </Field>
        </div>
      </div>
    </>
  );
}

export interface PromptSectionProps {
  source: HybridSource;
}

/** What the chat model is told, shown in full and open to editing. */
export function PromptSection({ source }: PromptSectionProps): ReactElement {
  const styles = useHybridStyles();
  return (
    <Section title="Prompt">
      <div className={styles.stack}>
        <p className={styles.prose}>
          The chat model sees the same order text and the same questions as Decision, and answers in
          a fixed JSON format. The prompt is plain instructions, and you can read and change it.
        </p>
        <Disclosure label="Prompt and exact request">
          <PromptEditor source={source} />
        </Disclosure>
      </div>
    </Section>
  );
}
