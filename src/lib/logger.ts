export type LogFields = Record<string, unknown>;
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface Logger {
  level: string;
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  child(bindings: LogFields): Logger;
}

export interface LoggerOptions {
  level?: string;
  base?: LogFields;
  stream?: { write(chunk: string): unknown };
}

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

function isLogLevel(value: string): value is LogLevel {
  return Object.hasOwn(LEVELS, value);
}

function serializeError(err: Error) {
  return { name: err.name, message: err.message, stack: err.stack };
}

/**
 * Minimal structured logger: one JSON object per line on stdout.
 * Keeps the dependency count low while staying machine-parseable.
 */
export function createLogger({ level = 'info', base = {}, stream = process.stdout }: LoggerOptions = {}): Logger {
  const threshold = isLogLevel(level) ? LEVELS[level] : LEVELS.info;

  function emit(lvl: LogLevel, msg: string, fields: LogFields = {}) {
    if (LEVELS[lvl] < threshold) return;
    const record: LogFields = { level: lvl, time: new Date().toISOString(), msg, ...base };
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined) continue;
      record[key] = value instanceof Error ? serializeError(value) : value;
    }
    stream.write(`${JSON.stringify(record)}\n`);
  }

  return {
    level,
    debug: (msg, fields) => emit('debug', msg, fields),
    info: (msg, fields) => emit('info', msg, fields),
    warn: (msg, fields) => emit('warn', msg, fields),
    error: (msg, fields) => emit('error', msg, fields),
    child(bindings) {
      return createLogger({ level, base: { ...base, ...bindings }, stream });
    },
  };
}
