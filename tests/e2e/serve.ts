import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ALLOWED_SUFFIXES } from '@shared/index';
import { createApp } from '../../server/app';
import { loadConfig } from '../../server/config';
import { startMockDecision } from '../mock/decision-mock';
import { startMockLlm } from '../mock/llm-mock';
import {
  E2E_API_KEY,
  E2E_CHAT_DEPLOYMENT,
  E2E_CHAT_PORT,
  E2E_DEPLOYMENT,
  E2E_LATENCY_MS,
  E2E_MOCK_PORT,
  E2E_PORT,
} from './stack';

/**
 * The stack the end-to-end tests run against: the built lab (dist/web) served by the real server and
 * connected to the mock Decision service and the mock chat model. Nothing leaves this machine, and
 * recordings go to a scratch folder, so the tests never read or change the real recordings.
 */
const labPort = E2E_PORT;
const decisionPort = E2E_MOCK_PORT;
const chatPort = E2E_CHAT_PORT;
const latencyMs = E2E_LATENCY_MS;

const rootDir = fileURLToPath(new URL('../..', import.meta.url));
const scratchRoot = path.join(rootDir, 'node_modules', '.cache', 'decision-lab-e2e');

// Only one run at a time uses this folder, so whatever an earlier run left behind can go.
fs.rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 3 });
fs.mkdirSync(scratchRoot, { recursive: true });
const scratch = fs.mkdtempSync(path.join(scratchRoot, 'run-'));

const decision = await startMockDecision({
  port: decisionPort,
  deployments: [E2E_DEPLOYMENT],
  apiKeys: [E2E_API_KEY],
  latencyMs,
});
const chat = await startMockLlm({
  port: chatPort,
  deployments: [E2E_CHAT_DEPLOYMENT],
  apiKeys: [E2E_API_KEY],
  latencyMs,
});

const config = loadConfig(
  {},
  {
    port: labPort,
    initialMode: 'live',
    configWarnings: [],
    endpointPolicy: { allowedSuffixes: [...DEFAULT_ALLOWED_SUFFIXES], allowLoopback: true },
    envConnection: {
      endpoint: decision.url,
      deployment: E2E_DEPLOYMENT,
      auth: { kind: 'apiKey', apiKey: E2E_API_KEY },
    },
    llmEnvConnection: {
      endpoint: chat.url,
      deployment: E2E_CHAT_DEPLOYMENT,
      auth: { kind: 'apiKey', apiKey: E2E_API_KEY },
    },
    recordingsDir: path.join(scratch, 'recordings'),
  },
);

const lab = createApp(config);
const server = http.createServer(lab.app);
await new Promise<void>((resolve, reject) => {
  server.once('error', reject);
  server.listen(labPort, config.host, () => resolve());
});
console.log(`End-to-end stack ready: lab http://${config.host}:${labPort}`);

let stopping = false;
async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  await lab.close();
  server.closeAllConnections();
  server.close();
  await Promise.all([decision.close(), chat.close()]);
  fs.rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 3 });
  process.exit(0);
}

process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
