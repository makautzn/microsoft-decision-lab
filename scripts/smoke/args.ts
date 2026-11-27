export interface SmokeOptions {
  /** Also probe the size limits. Sends a few larger requests. */
  limits: boolean;
  /** Where the JSON report goes. Unset means recordings/user/live-smoke.json. */
  reportPath: string | undefined;
  help: boolean;
}

export type ParsedArgs = { ok: true; options: SmokeOptions } | { ok: false; message: string };

export const USAGE = `Checks a live Microsoft-Decision-1.1 deployment against what the lab assumes about it.

Usage: npm run smoke:live -- [options]

  --limits          Also probe the size limits: context length, questions per request, and the number of
                    options and levels. It sends a few larger requests; the run still costs a fraction of a cent.
  --report <path>   Where to write the JSON report. Default: recordings/user/live-smoke.json.
  -h, --help        Show this text.

The connection comes from the same environment variables the lab reads: DECISION_ENDPOINT,
DECISION_DEPLOYMENT and, when you do not sign in with Microsoft Entra ID (az login), DECISION_API_KEY.
DECISION_QUESTION_KEY (instructions or question) sets the field the lab puts the question text in.

The check sends about thirty small requests one after another (about forty with --limits). They hold
invented orders, never your data. The report holds only the kind of host, the sign-in method and what each
check found. It never holds the endpoint, the deployment name, a tenant or a key. Exit code 0 means the
basic request works; findings that differ from what the lab assumes are listed in the report and do not
change the exit code.`;

/** Options that switch something on. `--limits=false` must not quietly mean `--limits`. */
const FLAGS: ReadonlySet<string> = new Set(['-h', '--help', '--limits']);

/** Reads the command line; reports the first problem in plain words rather than guessing. */
export function parseSmokeArgs(argv: readonly string[]): ParsedArgs {
  const options: SmokeOptions = { limits: false, reportPath: undefined, help: false };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? '';
    const equals = argument.startsWith('--') ? argument.indexOf('=') : -1;
    const name = equals > 0 ? argument.slice(0, equals) : argument;
    const inline = equals > 0 ? argument.slice(equals + 1) : undefined;
    const value = (): string | undefined => {
      if (inline !== undefined) return inline;
      const next = argv[index + 1];
      if (next === undefined || next.startsWith('-')) return undefined;
      index += 1;
      return next;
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
      case '--limits':
        options.limits = true;
        break;
      case '--report': {
        const raw = value()?.trim();
        if (raw === undefined || raw === '')
          return { ok: false, message: '--report needs a file path.' };
        options.reportPath = raw;
        break;
      }
      default:
        return { ok: false, message: `Unknown option "${argument}".` };
    }
  }
  return { ok: true, options };
}
