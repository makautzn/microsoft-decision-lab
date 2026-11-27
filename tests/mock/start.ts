import { startMockDecision } from './decision-mock';

const port = Number(process.env.MOCK_PORT ?? 8799);
const latencyMs = Number(process.env.MOCK_LATENCY_MS ?? 0);

const mock = await startMockDecision({ port, latencyMs });

console.log(`Mock Decision service listening at ${mock.url}`);
console.log('Point the lab at it with these settings (in .env or as environment variables):');
console.log(`  DECISION_ENDPOINT=${mock.url}`);
console.log('  ALLOW_LOOPBACK_ENDPOINTS=true');
console.log('  DECISION_DEPLOYMENT=decision-dev');
console.log('  DECISION_API_KEY=test-key');

function stop(): void {
  void mock.close().then(() => process.exit(0));
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
