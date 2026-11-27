import { labError, requestForRecord, type LabError, type LabMode } from '@shared/index';
import type { LabClient } from '../../api/client';
import { latencyOf } from '../../eval/runEvaluation';
import { pathText } from './batch';
import {
  chainSignature,
  enabledStages,
  replayChain,
  screeningReadings,
  settleDecision,
  type ChainConfig,
  type ChainOutcome,
  type ReplayRow,
} from './chain';
import type { OrderChoice } from './orders';
import {
  MAX_HISTORY,
  getPipeline,
  onPipelineReset,
  patchPipeline,
  type SingleRun,
  type StageRun,
  type SummaryState,
} from './pipelineStore';
import type { StagePlan } from './plan';
import { STAGE_DEFINITIONS, type PipelinePreset, type StageKind } from './presets';
import { bookingTextOf, buildSummaryRequest } from './summaryPrompt';

/**
 * "Try one order": the real chain. Each enabled stage is one Decision call with one question about the booking.
 * The walk stops asking at the first stage that settles the order or fails. When the chain has the summary stage
 * and the order reaches the queue, a chat model writes the case summary. Runs continue if the tab is left.
 */

export interface SingleRunArgs {
  client: Pick<LabClient, 'decide' | 'llm'>;
  mode: LabMode;
  /** True when the server has a chat deployment, so the summary stage can run. */
  chatModel: boolean;
  preset: PipelinePreset;
  plan: StagePlan;
  chain: ChainConfig;
  /** The names of the priority levels, lowest first. */
  labels: readonly string[];
  order: OrderChoice;
}

let controller: AbortController | null = null;
let counter = 0;

onPipelineReset(() => {
  controller?.abort();
  controller = null;
  counter = 0;
});

const isRunning = (): boolean => getPipeline().single?.status === 'running';

/** Stops the run. Answers that arrive afterwards are ignored. */
export function cancelSingle(): void {
  controller?.abort();
}

/** Takes the result off the page. A run in progress is kept. */
export function clearSingle(): void {
  if (!isRunning()) patchPipeline({ single: null });
}

function failedStage(kind: StageKind, error: LabError): StageRun {
  return {
    kind,
    answer: null,
    signal: null,
    verdict: 'unresolved',
    outcome: null,
    latencyMs: null,
    usage: null,
    source: null,
    error,
  };
}

/** The answers of one order as saved-run readings, so the replay decides where the order ended up. */
function replayRowOf(order: OrderChoice, asked: readonly StageRun[]): ReplayRow {
  const stages: ReplayRow['stages'] = {};
  for (const run of asked) {
    stages[run.kind] = {
      answer: run.answer,
      latencyMs: run.latencyMs,
      usage: run.usage,
      error: run.error ? { code: run.error.code, message: run.error.message } : null,
    };
  }
  return { id: order.id, record: order.record ?? {}, stages };
}

function summaryStateFor(
  chain: ChainConfig,
  mode: LabMode,
  chatModel: boolean,
  outcome: ChainOutcome | null,
): SummaryState {
  if (!chain.llmSummary) return { status: 'off' };
  if (outcome?.status !== 'queue') return { status: 'not_needed' };
  if (mode === 'recorded') return { status: 'unavailable', reason: 'recorded' };
  if (!chatModel) return { status: 'unavailable', reason: 'no_chat' };
  return { status: 'running' };
}

const wasCancelled = (signal: AbortSignal, error: LabError | null): boolean =>
  signal.aborted || error?.code === 'cancelled';

/** Runs the chain on one order. Resolves with the run, or null when another run is going or the page was reset. */
export async function runSingle(args: SingleRunArgs): Promise<SingleRun | null> {
  if (isRunning()) return null;
  const { client, mode, chatModel, preset, plan, chain, labels, order } = args;
  const own = new AbortController();
  controller = own;
  counter += 1;

  let run: SingleRun = {
    id: `single-${counter}`,
    orderId: order.id,
    presetId: preset.id,
    mode,
    signature: chainSignature(chain),
    chain,
    status: 'running',
    asking: null,
    asked: [],
    outcome: null,
    summary: { status: 'off' },
  };
  const show = (change: Partial<SingleRun>): void => {
    run = { ...run, ...change };
    patchPipeline({ single: run });
  };
  const live = (): boolean => controller === own;
  show({});

  const asked: StageRun[] = [];
  let cancelled = false;
  for (const config of enabledStages(chain)) {
    const definition = STAGE_DEFINITIONS[config.kind];
    const stageTask = plan.tasks.find((entry) => entry.stage === config.kind);
    if (!stageTask) {
      asked.push(
        failedStage(
          config.kind,
          labError(
            'invalid_request',
            `The ${definition.name} stage is not available, so the chain cannot run.`,
          ),
        ),
      );
      break;
    }

    show({ asking: config.kind });
    const result = await client.decide(
      {
        ...requestForRecord(stageTask.task, order.state),
        meta: {
          label: `Pipeline ${definition.name} ${order.id}`.slice(0, 200),
          scenarioId: definition.scenarioId,
        },
      },
      { signal: own.signal },
    );
    if (!live()) return null;
    if (wasCancelled(own.signal, result.ok ? null : result.error)) {
      cancelled = true;
      break;
    }
    if (!result.ok) {
      asked.push(failedStage(config.kind, result.error));
      break;
    }

    const answer = result.value.result.answers[definition.question] ?? null;
    const decision = settleDecision(config.kind, answer, config.rule);
    asked.push({
      kind: config.kind,
      answer,
      signal: decision.signal,
      verdict: decision.verdict,
      outcome: decision.outcome,
      latencyMs: latencyOf(result.value),
      usage: result.value.result.usage,
      source: result.value.source,
      error:
        decision.verdict === 'unresolved'
          ? labError(
              'invalid_response',
              `The answer to "${definition.question}" could not be read as a ${definition.answerType} answer.`,
            )
          : null,
    });
    show({ asked: [...asked] });
    if (decision.verdict !== 'passed') break;
  }

  if (cancelled) {
    show({ status: 'cancelled', asking: null, asked: [...asked] });
    controller = null;
    return run;
  }

  const outcome = replayChain(chain, [replayRowOf(order, asked)], labels)[0] ?? null;
  let summary = summaryStateFor(chain, mode, chatModel, outcome);
  show({
    status: summary.status === 'running' ? 'running' : 'finished',
    asking: null,
    asked: [...asked],
    outcome,
    summary,
  });
  if (outcome) {
    const entry = {
      id: run.id,
      orderId: order.id,
      presetId: preset.id,
      signature: run.signature,
      path: pathText(outcome, labels),
      status: outcome.status,
      outcome: outcome.outcome,
      totalMs: outcome.chainMs,
    };
    patchPipeline({ history: [entry, ...getPipeline().history].slice(0, MAX_HISTORY) });
  }

  if (summary.status === 'running' && outcome) {
    const result = await client.llm(
      buildSummaryRequest({
        bookingText: bookingTextOf(order.state),
        readings: screeningReadings(chain, outcome.steps, labels),
        orderId: order.id,
      }),
      { signal: own.signal },
    );
    if (!live()) return null;
    if (wasCancelled(own.signal, result.ok ? null : result.error))
      summary = { status: 'cancelled' };
    else if (!result.ok) summary = { status: 'failed', error: result.error };
    else {
      summary = {
        status: 'done',
        text: result.value.text,
        ms: result.value.timing.upstreamMs ?? result.value.timing.totalMs,
        usage: result.value.usage,
        model: result.value.model.deployment,
      };
    }
    show({ status: 'finished', summary });
  }

  controller = null;
  return run;
}
