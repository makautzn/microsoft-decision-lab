import { config as loadEnvFile } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLabContext } from '../server/app';
import { loadConfig, type ConfigOverrides } from '../server/config';
import type { ResolvedConnection } from '../server/connection';
import { toLabError } from '../server/lab-exception';
import { generateFixtureAssets } from '../web/src/images/generators';
import { parseRecordArgs, USAGE } from './recording/args';
import type { CaptureInput } from './recording/capture';
import { readSampleFolder } from './recording/files';
import { buildJobs } from './recording/jobs';
import {
  estimateTokens,
  formatCostLine,
  formatCount,
  formatPlanTable,
  formatProblems,
  formatSummary,
  plural,
  summarizePlan,
} from './recording/report';
import { runRecording } from './recording/run';
import { makeSender } from './recording/send';

const SAMPLES_FOLDER = 'samples';

const NOT_CONFIGURED = [
  'There is no connection to record from. Set these in .env or in your terminal, then run the command again:',
  '  DECISION_ENDPOINT    the endpoint of your Microsoft Foundry resource',
  '  DECISION_DEPLOYMENT  the name of your Microsoft-Decision-1.1 deployment',
  '  DECISION_API_KEY     only if you do not sign in with Microsoft Entra ID (az login)',
  'To look at the plan without a connection, add --dry-run.',
];

export interface MainSettings {
  /** The environment to read the connection from. Without it the command reads `.env` and the real environment. */
  env?: Record<string, string | undefined>;
  /** Replaces settings such as the content and recordings folders. For tests. */
  overrides?: ConfigOverrides;
}

/** The command behind `npm run record`. Returns the exit code instead of exiting, so it can be tested. */
export async function main(argv: readonly string[], settings: MainSettings = {}): Promise<number> {
  const parsed = parseRecordArgs(argv);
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
  // The lab's own limiter sits between the workers and the service, so --concurrency has to size it too.
  const config = loadConfig(settings.env ?? process.env, {
    ...settings.overrides,
    ...(options.concurrency === undefined ? {} : { maxConcurrency: options.concurrency }),
  });
  for (const warning of config.configWarnings) console.warn(`Warning: ${warning}`);
  const ctx = createLabContext(config);
  const samplesDir = path.join(config.recordingsDir, SAMPLES_FOLDER);
  const folder = path.relative(process.cwd(), samplesDir) || samplesDir;

  const { scenarios, warnings } = await ctx.content.listScenarios();
  for (const warning of warnings) console.warn(`Warning: ${warning.file}: ${warning.message}`);
  if (options.scenarioIds) {
    const known = new Set(scenarios.map((scenario) => scenario.id));
    const unknown = options.scenarioIds.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      console.error(
        `No scenario named ${unknown.map((id) => `"${id}"`).join(', ')}. The scenarios are: ${[...known].join(', ')}.`,
      );
      return 2;
    }
  }

  const planned = await buildJobs({
    scenarios,
    loadDataset: (id) => ctx.content.getDataset(id),
    fixtureAssets: async (scenario) => {
      const made = await generateFixtureAssets(scenario.fixtures);
      if (made.problems.length > 0) throw new Error(made.problems.join(' '));
      return made.assets;
    },
    scenarioIds: options.scenarioIds,
    rowLimit: options.rowLimit,
    examplesOnly: options.examplesOnly,
  });
  const have = options.force ? new Map() : readSampleFolder(samplesDir);
  const rows = summarizePlan(planned.jobs, have);
  const todo = planned.jobs.filter((job) => !have.has(job.key));

  console.log(
    `Recording plan: ${formatCount(planned.jobs.length)} ${plural(planned.jobs.length, 'request')} across ${formatCount(rows.length)} ${plural(rows.length, 'scenario')}.`,
  );
  console.log(formatPlanTable(rows).join('\n'));
  if (planned.duplicates > 0) {
    console.log(`  Asked for more than once and sent once: ${formatCount(planned.duplicates)}.`);
  }
  if (planned.problems.length > 0) {
    console.log('\nLeft out:');
    console.log(formatProblems(planned.problems).join('\n'));
  }
  console.log(`\nTo send: ${formatCount(todo.length)}. ${formatCostLine(estimateTokens(todo))}`);

  const leftOut = planned.problems.length > 0;
  if (options.dryRun) {
    console.log(`\nDry run: nothing was sent. Recordings would be saved to ${folder}.`);
    return leftOut ? 1 : 0;
  }
  if (todo.length === 0 && !options.prune) {
    console.log('\nEvery request already has a recording. Add --force to record them again.');
    return leftOut ? 1 : 0;
  }

  let send: CaptureInput['send'] = () =>
    Promise.resolve({ ok: false, code: 'internal', message: 'Nothing is left to send.' });
  if (todo.length > 0) {
    let connection: ResolvedConnection;
    try {
      connection = ctx.state.connection.resolve();
    } catch (error) {
      const problem = toLabError(error);
      console.error(
        `\n${problem.code === 'not_configured' ? NOT_CONFIGURED.join('\n') : `${problem.message} ${problem.hint ?? ''}`.trim()}`,
      );
      return 2;
    }
    console.log(
      `\nRecording from ${connection.url}, deployment "${connection.deployment}". Press Ctrl+C to stop; what was captured is kept.\n`,
    );
    send = makeSender(ctx, connection);
  }

  const controller = new AbortController();
  let interrupted = false;
  const onInterrupt = (): void => {
    if (interrupted) process.exit(130);
    interrupted = true;
    console.log('\nStopping after the requests in flight. Press Ctrl+C again to quit now.');
    controller.abort();
  };
  process.on('SIGINT', onInterrupt);

  const startedAt = Date.now();
  let lastReport = 0;
  let result: Awaited<ReturnType<typeof runRecording>>;
  try {
    result = await runRecording({
      samplesDir,
      jobs: planned.jobs,
      send,
      concurrency: config.maxConcurrency,
      force: options.force,
      prune: options.prune,
      signal: controller.signal,
      onProgress: (progress) => {
        const step = Math.max(1, Math.round(progress.total / 20));
        if (progress.done === progress.total || progress.done - lastReport >= step) {
          lastReport = progress.done;
          console.log(
            `  ${formatCount(progress.done)} of ${formatCount(progress.total)} sent, ${formatCount(progress.recorded)} recorded, ${formatCount(progress.failed)} failed`,
          );
        }
      },
    });
  } finally {
    process.off('SIGINT', onInterrupt);
  }

  console.log(`\n${formatSummary(result, Date.now() - startedAt, folder).join('\n')}`);
  return leftOut || result.failures.length > 0 || result.stop !== null || result.missing > 0
    ? 1
    : 0;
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
