const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

function serializeError(err) {
  return { name: err.name, message: err.message, stack: err.stack };
}

/**
 * Minimal structured logger: one JSON object per line on stdout.
 * Keeps the dependency count low while staying machine-parseable.
 */
export function createLogger({ level = 'info', base = {}, stream = process.stdout } = {}) {
  const threshold = LEVELS[level] ?? LEVELS.info;

  function emit(lvl, msg, fields = {}) {
    if (LEVELS[lvl] < threshold) return;
    const record = { level: lvl, time: new Date().toISOString(), msg, ...base };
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
