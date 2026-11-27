export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export interface LogSink {
  out(line: string): void;
  err(line: string): void;
}

const consoleSink: LogSink = {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
};

/** One line per message; callers are responsible for never passing bodies, headers, keys or tokens. */
export function createLogger(
  sink: LogSink = consoleSink,
  now: () => Date = () => new Date(),
): Logger {
  const write = (level: string, message: string, target: (line: string) => void) => {
    target(`${now().toISOString()} ${level} ${message.replace(/[\r\n]+/g, ' ')}`);
  };
  return {
    info: (message) => write('INFO', message, sink.out),
    warn: (message) => write('WARN', message, sink.err),
    error: (message) => write('ERROR', message, sink.err),
  };
}

const MIN_SECRET_LENGTH = 6;

/** Defense in depth: masks any secret that was supplied by the user, wherever it ends up in a message. */
export function redactingLogger(inner: Logger, secrets: () => readonly string[]): Logger {
  const redact = (message: string) => {
    let result = message;
    for (const secret of secrets()) {
      if (secret.length >= MIN_SECRET_LENGTH) result = result.split(secret).join('[redacted]');
    }
    return result;
  };
  return {
    info: (message) => inner.info(redact(message)),
    warn: (message) => inner.warn(redact(message)),
    error: (message) => inner.error(redact(message)),
  };
}
