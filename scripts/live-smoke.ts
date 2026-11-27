import { config as loadEnvFile } from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { labError } from '@shared/index';
import { createLabContext } from '../server/app';
import { loadConfig, type ConfigOverrides } from '../server/config';
import type { ResolvedConnection } from '../server/connection';
import type { LabContext } from '../server/context';
import { callDecision } from '../server/decision-client';
import { toLabError } from '../server/lab-exception';
import { parseSmokeArgs, USAGE } from './smoke/args';
import { runProbes } from './smoke/probes';
import {
  buildReport,
  formatFooter,
  formatHeader,
  formatNextSteps,
  formatResult,
  formatStart,
  type AuthMode,
  type SmokeReport,
} from './smoke/report';
import { hostClass, makeScrubber } from './smoke/scrub';
import type { Outcome, ProbeContext, Send } from './smoke/types';

const NOT_CONFIGURED = [
  'There is no connection to check. Set these in .env or in your terminal, then run the command again:',
  '  DECISION_ENDPOINT    the endpoint of your Microsoft Foundry resource',
  '  DECISION_DEPLOYMENT  the name of your Microsoft-Decision-1.1 deployment',
  '  DECISION_API_KEY     only if you do not sign in with Microsoft Entra ID (az login)',
];

const REPORT_FOLDER = 'user';
const REPORT_FILE = 'live-smoke.json';

export interface MainSettings {
  /** The environment to read the connection from. Without it the command reads `.env` and the real environment. */
  env?: Record<string, string | undefined>;
  /** Replaces settings such as the recordings folder and the retry delays. For tests. */
  overrides?: ConfigOverrides;
}

interface Tally {
  requests: number;
  /** Requests the service answered only after the lab sent them again. */
  retried: number;
}

/**
 * Sends a request the way the lab's Decide route does: same URL, credentials, timeout and retries, and no
 * more concurrency than one. A failure is a value, so a check never has to catch anything.
 */
function makeSend(
  ctx: LabContext,
  connection: ResolvedConnection,
  signal: AbortSignal,
  tally: Tally,
): Send {
  const store = ctx.state.connection;
  return async (body, options = {}): Promise<Outcome> => {
    const ownCredentials = options.headers !== undefined;
    let headers = options.headers;
    if (headers === undefined) {
      try {
        headers = await connection.authHeaders();
      } catch (error) {
        return { ok: false, status: null, ms: 0, error: toLabError(error) };
      }
    }
    if (signal.aborted) {
      return {
        ok: false,
        status: null,
        ms: 0,
        error: labError('cancelled', 'The request was cancelled before it started.'),
      };
    }

    tally.requests += 1;
    const outcome = await callDecision({
      url: connection.url,
      headers,
      body,
      signal,
      timeoutMs: ctx.config.upstreamTimeoutMs,
      retry: ctx.config.retry,
      ...(ctx.fetchImpl ? { fetchImpl: ctx.fetchImpl } : {}),
      ...(ctx.sleep ? { sleep: ctx.sleep } : {}),
      ...(ctx.random ? { random: ctx.random } : {}),
    });
    if (outcome.attempts > 1) tally.retried += 1;

    if (outcome.ok) {
      return {
        ok: true,
        status: outcome.status,
        ms: outcome.upstreamMs,
        raw: outcome.raw,
        ...(outcome.requestId ? { requestId: outcome.requestId } : {}),
      };
    }
    // A wrong key on purpose must not throw away a good Entra token.
    if (outcome.error.code === 'unauthorized' && !ownCredentials) store.invalidateAuth();
    return {
      ok: false,
      status: outcome.response?.status ?? outcome.error.status ?? null,
      ms: outcome.upstreamMs,
      error: outcome.error,
      ...(outcome.response ? { bodyText: outcome.response.text } : {}),
      ...(outcome.error.requestId ? { requestId: outcome.error.requestId } : {}),
    };
  };
}

function displayPath(file: string): string {
  const relative = path.relative(process.cwd(), file);
  return relative === '' || relative.startsWith('..') || path.isAbsolute(relative)
    ? file
    : relative;
}

/** A report that cannot be saved is a warning, not a failure: the findings were already printed. */
function saveReport(file: string, report: SmokeReport): boolean {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    return true;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`Warning: the report could not be saved to ${displayPath(file)}: ${reason}`);
    return false;
  }
}

/** The command behind `npm run smoke:live`. Returns the exit code instead of exiting, so it can be tested. */
export async function main(argv: readonly string[], settings: MainSettings = {}): Promise<number> {
  const parsed = parseSmokeArgs(argv);
  if (!parsed.ok) {
    console.error(`${parsed.message}\n\n${USAGE}`);
    return 2;
  }
  const { options } = parsed;
  if (options.help) {
    console.log(USAGE);
    return 0;
  }

  if (settings.env === undefined) loadEnvFile({ quiet: true });
  const config = loadConfig(settings.env ?? process.env, settings.overrides ?? {});
  for (const warning of config.configWarnings) console.warn(`Warning: ${warning}`);
  const ctx = createLabContext(config);

  let connection: ResolvedConnection;
  try {
    connection = ctx.state.connection.resolve();
  } catch (error) {
    const problem = toLabError(error);
    console.error(
      problem.code === 'not_configured'
        ? NOT_CONFIGURED.join('\n')
        : `${problem.message} ${problem.hint ?? ''}`.trim(),
    );
    return 2;
  }

  const status = ctx.state.connection.status();
  const endpoint = status.endpoint ?? connection.url;
  const auth: AuthMode | null = status.authKind;
  const scrub = makeScrubber({
    endpoint,
    deployment: connection.deployment,
    tenantId: status.tenantId,
    secrets: ctx.allSecrets(),
  });

  const controller = new AbortController();
  let interrupted = false;
  const onInterrupt = (): void => {
    if (interrupted) process.exit(130);
    interrupted = true;
    console.log('\nStopping after the request in flight. Press Ctrl+C again to quit now.');
    controller.abort();
  };
  process.on('SIGINT', onInterrupt);

  console.log(
    formatHeader({
      endpoint,
      deployment: connection.deployment,
      auth,
      configuredKey: config.questionKey,
      limits: options.limits,
    }).join('\n'),
  );
  console.log('');

  const tally: Tally = { requests: 0, retried: 0 };
  const probeContext: ProbeContext = {
    deployment: connection.deployment,
    configuredKey: config.questionKey,
    send: makeSend(ctx, connection, controller.signal, tally),
    scrub,
    signal: controller.signal,
  };

  let run: Awaited<ReturnType<typeof runProbes>>;
  try {
    run = await runProbes(
      probeContext,
      { limits: options.limits },
      {
        // On a terminal the line is replaced by the result; elsewhere it would only add noise.
        onStart: (_id, title) => {
          if (process.stdout.isTTY) process.stdout.write(`${formatStart(title)}\r`);
        },
        onResult: (result) => console.log(formatResult(result).join('\n')),
      },
    );
  } finally {
    process.off('SIGINT', onInterrupt);
  }

  const report = buildReport({
    ranAt: new Date(),
    hostClass: hostClass(endpoint, config.endpointPolicy.allowedSuffixes),
    auth,
    facts: run.facts,
    configuredKey: config.questionKey,
    accepted: run.accepted,
    read: run.read,
    baselineWorks: run.baselineWorks,
    requests: tally.requests,
    retried: tally.retried,
    results: run.results,
  });
  const reportFile = options.reportPath
    ? path.resolve(options.reportPath)
    : path.join(config.recordingsDir, REPORT_FOLDER, REPORT_FILE);
  const saved = saveReport(reportFile, report);

  const next = formatNextSteps(report.results);
  if (next.length > 0) console.log(`\n${next.join('\n')}`);
  console.log(`\n${formatFooter(report, saved ? displayPath(reportFile) : null).join('\n')}`);

  return interrupted || !run.baselineWorks ? 1 : 0;
}

const isEntryPoint =
  process.argv[1] !== undefined &&
  path.normalize(path.resolve(process.argv[1])).toLowerCase() ===
    path.normalize(fileURLToPath(import.meta.url)).toLowerCase();

if (isEntryPoint) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    },
  );
}
