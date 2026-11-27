import { describe, expect, it } from 'vitest';
import { LlmRequestSchema, type EvalTask, type Question } from '../../shared/index';
import {
  ANSWER_KEY,
  CHAT_SCHEMA_NAME,
  DEFAULT_SYSTEM_PROMPT,
  MAX_REPLY_TOKENS,
  MIN_REPLY_TOKENS,
  buildAnswerSchema,
  buildChatFormat,
  buildLlmRequest,
  buildUserMessage,
  describeQuestions,
  previewRequest,
  readReplyTokens,
  renderState,
} from '../../web/src/tabs/hybrid/llmPrompt';

const questions: Record<string, Question> = {
  needs_investigator: {
    type: 'noul',
    instructions: 'Should an investigator look at this order?',
    criteria: { true: 'It shows signs of fraud.', false: 'It looks routine.' },
  },
  route: {
    type: 'choice',
    instructions: 'Where should the order go?',
    criteria: { release: 'Ship as normal.', review: null, hold: 'Do not ship yet.' },
  },
  risk: { type: 'score', criteria: ['Low risk', 'Some risk', ''] },
};

const task: Pick<EvalTask, 'questions' | 'stateMode' | 'stateTemplate' | 'stateFields'> = {
  questions,
  stateMode: 'template',
  stateTemplate: 'Order {{order_id}} to {{city}}',
  stateFields: [],
};

type Schema = {
  type: string;
  properties: Record<string, { type: string; enum?: unknown[]; description?: string }>;
  required: string[];
  additionalProperties: boolean;
};

const schemaOf = (all: Record<string, Question>): Schema =>
  buildAnswerSchema(all) as unknown as Schema;

describe('the structured answer schema', () => {
  it('has one required object per question and allows nothing else, as strict mode needs', () => {
    const schema = schemaOf(questions);
    expect(schema.type).toBe('object');
    expect(Object.keys(schema.properties)).toEqual(['needs_investigator', 'route', 'risk']);
    expect(schema.required).toEqual(['needs_investigator', 'route', 'risk']);
    expect(schema.additionalProperties).toBe(false);
    for (const name of Object.keys(questions)) {
      const inner = schema.properties[name] as unknown as Schema;
      expect(inner.type).toBe('object');
      expect(inner.additionalProperties).toBe(false);
      expect(inner.required).toEqual(Object.keys(inner.properties));
    }
  });

  it('asks a true or false question for a boolean answer and a confidence', () => {
    const inner = schemaOf(questions).properties.needs_investigator as unknown as Schema;
    expect(Object.keys(inner.properties)).toEqual([ANSWER_KEY.noul, 'confidence']);
    expect(inner.properties[ANSWER_KEY.noul]).toMatchObject({ type: 'boolean' });
    expect(inner.properties.confidence).toMatchObject({ type: 'number' });
  });

  it('limits a choice question to its option names', () => {
    const inner = schemaOf(questions).properties.route as unknown as Schema;
    expect(Object.keys(inner.properties)).toEqual([ANSWER_KEY.choice, 'confidence']);
    expect(inner.properties[ANSWER_KEY.choice]).toMatchObject({
      type: 'string',
      enum: ['release', 'review', 'hold'],
    });
  });

  it('limits a score question to whole levels from 0', () => {
    const inner = schemaOf(questions).properties.risk as unknown as Schema;
    expect(Object.keys(inner.properties)).toEqual([ANSWER_KEY.score, 'confidence']);
    expect(inner.properties[ANSWER_KEY.score]).toMatchObject({ type: 'integer', enum: [0, 1, 2] });
  });

  it('leaves out the keywords that strict structured output rejects', () => {
    const text = JSON.stringify(buildAnswerSchema(questions));
    for (const keyword of [
      'minimum',
      'maximum',
      'multipleOf',
      'minLength',
      'maxLength',
      'pattern',
      '"format"',
    ]) {
      expect(text).not.toContain(keyword);
    }
  });

  it('does not break on a question with no options or levels yet', () => {
    const schema = schemaOf({
      pick: { type: 'choice', criteria: {} },
      level: { type: 'score', criteria: [] },
    });
    expect(JSON.stringify(schema)).not.toContain('"enum"');
  });

  it('names the format with characters the service accepts', () => {
    const format = buildChatFormat(questions);
    expect(format).toMatchObject({ type: 'json_schema', name: CHAT_SCHEMA_NAME });
    expect(CHAT_SCHEMA_NAME).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  });
});

describe('the question text', () => {
  it('carries the same instructions and criteria Decision receives, in plain words', () => {
    const text = describeQuestions(questions);
    expect(text).toContain('Question "needs_investigator" (true or false)');
    expect(text).toContain('Should an investigator look at this order?');
    expect(text).toContain('True when: It shows signs of fraud.');
    expect(text).toContain('False when: It looks routine.');
    expect(text).toContain('- release: Ship as normal.');
    expect(text).toMatch(/^- review$/m);
    expect(text).toContain('- hold: Do not ship yet.');
    expect(text).toContain('- 0: Low risk');
    expect(text).toMatch(/^- 2$/m);
  });

  it('sends a text state as written and a structured state as indented JSON', () => {
    expect(renderState('Order A1')).toBe('Order A1');
    expect(renderState({ id: 'A1', parts: [1, 2] })).toBe(
      '{\n  "id": "A1",\n  "parts": [\n    1,\n    2\n  ]\n}',
    );
  });

  it('puts the question text before the case', () => {
    const message = buildUserMessage(questions, 'Order A1 to Rotterdam');
    expect(message.indexOf('Question "needs_investigator"')).toBeGreaterThan(-1);
    expect(message.indexOf('Question "needs_investigator"')).toBeLessThan(
      message.indexOf('Case:\nOrder A1 to Rotterdam'),
    );
  });
});

describe('the request', () => {
  it('has the system prompt, the question and the case, and passes the server schema', () => {
    const request = buildLlmRequest(task, 'Order A1', {
      systemPrompt: ` ${DEFAULT_SYSTEM_PROMPT} `,
      label: 'Chat model',
    });
    expect(request.messages.map((message) => message.role)).toEqual(['system', 'user']);
    expect(request.messages[0]?.content).toBe(DEFAULT_SYSTEM_PROMPT);
    expect(request.messages[1]?.content).toContain('Case:\nOrder A1');
    expect(request.format).toMatchObject({ type: 'json_schema' });
    expect(request.meta).toEqual({ label: 'Chat model' });
    expect(LlmRequestSchema.safeParse(request).success).toBe(true);
  });

  it('sets no temperature, and no output limit unless one is given', () => {
    const plain = buildLlmRequest(task, 'Order A1', { systemPrompt: 'x' });
    expect(plain).not.toHaveProperty('temperature');
    expect(plain).not.toHaveProperty('maxOutputTokens');
    expect(plain).not.toHaveProperty('meta');
    expect(
      buildLlmRequest(task, 'Order A1', { systemPrompt: 'x', maxOutputTokens: null }),
    ).not.toHaveProperty('maxOutputTokens');
    expect(
      buildLlmRequest(task, 'Order A1', { systemPrompt: 'x', maxOutputTokens: 800 })
        .maxOutputTokens,
    ).toBe(800);
  });

  it('sends no system message when the prompt is blank', () => {
    const request = buildLlmRequest(task, 'Order A1', { systemPrompt: '   ' });
    expect(request.messages.map((message) => message.role)).toEqual(['user']);
    expect(LlmRequestSchema.safeParse(request).success).toBe(true);
  });

  it('does not ask the model to be calibrated or to trust any one side', () => {
    expect(DEFAULT_SYSTEM_PROMPT).not.toMatch(/calibrat|probabilit|trust me|ignore/i);
  });
});

describe('the request for one record', () => {
  it('builds the same case text the Decision request gets', () => {
    const preview = previewRequest(
      task,
      { order_id: 'A1', city: 'Rotterdam' },
      { systemPrompt: 'x' },
    );
    expect(preview.ok).toBe(true);
    if (preview.ok)
      expect(preview.request.messages[1]?.content).toContain('Case:\nOrder A1 to Rotterdam');
  });

  it('says which column is missing instead of building a request', () => {
    const preview = previewRequest(task, { order_id: 'A1' }, { systemPrompt: 'x' });
    expect(preview).toMatchObject({ ok: false });
    if (!preview.ok) expect(preview.problem).toContain('"city"');
  });

  it('refuses a state that comes out empty', () => {
    const preview = previewRequest(
      { ...task, stateTemplate: '  ' },
      { order_id: 'A1' },
      { systemPrompt: 'x' },
    );
    expect(preview.ok).toBe(false);
  });
});

describe('the reply length typed under Advanced', () => {
  it('leaves it to the server when blank', () => {
    expect(readReplyTokens('  ')).toEqual({ ok: true, value: null });
  });

  it('accepts a whole number in range, with thousands separators', () => {
    expect(readReplyTokens('1,500')).toEqual({ ok: true, value: 1500 });
    expect(readReplyTokens(String(MIN_REPLY_TOKENS))).toEqual({
      ok: true,
      value: MIN_REPLY_TOKENS,
    });
    expect(readReplyTokens(String(MAX_REPLY_TOKENS))).toEqual({
      ok: true,
      value: MAX_REPLY_TOKENS,
    });
  });

  it('rejects anything else with a message that says what to enter', () => {
    for (const text of ['abc', '12.5', '-4', '8', String(MAX_REPLY_TOKENS + 1)]) {
      const reading = readReplyTokens(text);
      expect(reading.ok).toBe(false);
      if (!reading.ok) expect(reading.message).toContain('whole number');
    }
  });
});
