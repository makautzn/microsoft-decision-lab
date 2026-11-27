import { z } from 'zod';
import type { ApiFailure, CallTiming, ConnectionStatus, ConnectionTestResponse } from './api';
import { ConnectionInputSchema } from './api';
import type { Usage } from './decision/parse';

/**
 * The optional chat model behind the Hybrid and Pipeline tabs. The browser sends neutral chat messages;
 * the lab server turns them into the service's wire format, so the UI does not depend on which API the
 * deployment speaks. The rest of the lab works without it.
 */
export const LLM_ROUTES = {
  /** GET reads the status, PUT saves a connection, DELETE clears it. */
  connection: '/api/llm/connection',
  connectionTest: '/api/llm/connection/test',
  respond: '/api/llm/respond',
} as const;

/** The chat deployment uses the same connection fields as the Decision deployment. */
export const LlmConnectionInputSchema = ConnectionInputSchema;

export const LlmMessageSchema = z.strictObject({
  role: z.enum(['system', 'user', 'assistant']),
  content: z.string().min(1).max(200_000),
});

/** `json_schema` asks for structured output, so a head-to-head against Decision is fair. */
export const LlmFormatSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('text') }),
  z.strictObject({
    type: z.literal('json_schema'),
    name: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'Use letters, digits, "_" or "-".'),
    schema: z.record(z.string(), z.unknown()),
  }),
]);

export const LlmRequestSchema = z.strictObject({
  messages: z.array(LlmMessageSchema).min(1).max(40),
  format: LlmFormatSchema.optional(),
  maxOutputTokens: z.number().int().min(16).max(32_000).optional(),
  /** Leave unset by default: several chat models reject a temperature. */
  temperature: z.number().min(0).max(2).optional(),
  meta: z.strictObject({ label: z.string().max(200).optional() }).optional(),
});

export type LlmMessage = z.infer<typeof LlmMessageSchema>;
export type LlmFormat = z.infer<typeof LlmFormatSchema>;
export type LlmRequest = z.infer<typeof LlmRequestSchema>;

export interface LlmSuccess {
  ok: true;
  text: string;
  /** The parsed reply when the format was `json_schema` and the text was valid JSON; otherwise null. */
  json: unknown;
  /** Token counts as the service reports them. For reasoning models the output includes reasoning tokens. */
  usage: Usage | null;
  timing: CallTiming;
  model: { deployment: string; responseModel: string | null };
  finishReason: string | null;
  warnings: string[];
}

export type LlmResponse = LlmSuccess | ApiFailure;

/** What the server reveals about the chat connection. Never contains the API key. */
export type LlmStatus = ConnectionStatus;
export type LlmTestResponse = ConnectionTestResponse;
