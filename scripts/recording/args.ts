export interface RecordOptions {
  scenarioIds: string[] | undefined;
  /** Rows per dataset run; unset records every row the Evaluate tab would send. */
  rowLimit: number | undefined;
  examplesOnly: boolean;
  dryRun: boolean;
  force: boolean;
  prune: boolean;
  concurrency: number | undefined;
  help: boolean;
}

export type ParsedArgs = { ok: true; options: RecordOptions } | { ok: false; message: string };

export const USAGE = `Records answers from the Decision service so the lab can replay them in Recorded mode.

Usage: npm run record -- [options]

  --scenario <id>      Only this scenario. Repeat the option or separate ids with commas.
  --limit <n>          Only the first n rows of each dataset run, of each robustness variant and of each
                       Pipeline stage (the examples are always included).
  --examples-only      Only the example request of each scenario, and of each Pipeline stage for its
                       example order, no dataset rows or variants.
  --dry-run            Print what would be sent and where it would be saved, and send nothing.
  --force              Send requests that already have a recording and replace it.
  --prune              Drop recordings that no request asks for any more from the scenarios in this run.
                       With --limit or --examples-only that also drops the rows the run leaves out.
  --concurrency <n>    Requests in flight at once (1 to 32). Default: MAX_CONCURRENCY, or 4.
  -h, --help           Show this text.

The connection comes from the same environment variables the lab reads: DECISION_ENDPOINT,
DECISION_DEPLOYMENT and, when you do not sign in with Microsoft Entra ID (az login), DECISION_API_KEY.
Recordings are saved to recordings/samples/<scenario>.jsonl. Run it again after an interruption and it
continues with the requests that are still missing.`;

const MAX_CONCURRENCY = 32;

/** Options that switch something on. `--prune=false` must not quietly mean `--prune`. */
const FLAGS: ReadonlySet<string> = new Set([
  '-h',
  '--help',
  '--examples-only',
  '--dry-run',
  '--force',
  '--prune',
]);

function readCount(
  name: string,
  value: string | undefined,
  min: number,
  max: number,
): number | string {
  if (value === undefined || value.trim() === '') return `${name} needs a number.`;
  if (!/^\d+$/.test(value.trim())) return `${name} needs a whole number, not "${value}".`;
  const parsed = Number(value);
  if (parsed < min || parsed > max) return `${name} must be between ${min} and ${max}.`;
  return parsed;
}

/** Reads the command line; reports the first problem in plain words rather than guessing. */
export function parseRecordArgs(argv: readonly string[]): ParsedArgs {
  const options: RecordOptions = {
    scenarioIds: undefined,
    rowLimit: undefined,
    examplesOnly: false,
    dryRun: false,
    force: false,
    prune: false,
    concurrency: undefined,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? '';
    const equals = argument.startsWith('--') ? argument.indexOf('=') : -1;
    const name = equals > 0 ? argument.slice(0, equals) : argument;
    const inline = equals > 0 ? argument.slice(equals + 1) : undefined;
    const value = (): string | undefined => {
      if (inline !== undefined) return inline;
      index += 1;
      return argv[index];
    };
    if (inline !== undefined && FLAGS.has(name)) {
      return {
        ok: false,
        message: `${name} does not take a value. Leave it out to switch it off.`,
      };
    }

    switch (name) {
      case '-h':
      case '--help':
        options.help = true;
        break;
      case '--examples-only':
        options.examplesOnly = true;
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      case '--force':
        options.force = true;
        break;
      case '--prune':
        options.prune = true;
        break;
      case '--scenario': {
        const raw = value();
        const ids = (raw ?? '')
          .split(',')
          .map((id) => id.trim())
          .filter((id) => id !== '');
        if (ids.length === 0) return { ok: false, message: '--scenario needs a scenario id.' };
        options.scenarioIds = [...(options.scenarioIds ?? []), ...ids];
        break;
      }
      case '--limit': {
        const count = readCount('--limit', value(), 1, 100_000);
        if (typeof count === 'string') return { ok: false, message: count };
        options.rowLimit = count;
        break;
      }
      case '--concurrency': {
        const count = readCount('--concurrency', value(), 1, MAX_CONCURRENCY);
        if (typeof count === 'string') return { ok: false, message: count };
        options.concurrency = count;
        break;
      }
      default:
        return { ok: false, message: `Unknown option "${argument}".` };
    }
  }
  return { ok: true, options };
}
