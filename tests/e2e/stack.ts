/** What the end-to-end stack (serve.ts) listens on and accepts; the specs import this, not serve.ts. */
export const E2E_PORT = Number(process.env.E2E_PORT ?? 8791);
export const E2E_MOCK_PORT = Number(process.env.E2E_MOCK_PORT ?? 8792);
export const E2E_CHAT_PORT = Number(process.env.E2E_CHAT_PORT ?? 8793);
export const E2E_LATENCY_MS = Number(process.env.E2E_LATENCY_MS ?? 20);

export const E2E_DEPLOYMENT = 'decision-dev';
export const E2E_CHAT_DEPLOYMENT = 'chat-dev';
export const E2E_API_KEY = 'test-key';
