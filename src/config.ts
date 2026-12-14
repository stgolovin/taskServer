/**
 * Reads configuration from the environment and fails fast on bad values.
 * Exposed as a function (not a module-level constant) so tests can build
 * configs from a synthetic env object.
 */
export function loadConfig(env = process.env) {
  const vapid = {
    publicKey: env.VAPID_PUBLIC_KEY ?? '',
    privateKey: env.VAPID_PRIVATE_KEY ?? '',
    subject: env.VAPID_SUBJECT ?? '',
  };
  const pushConfigured = Boolean(vapid.publicKey || vapid.privateKey || vapid.subject);

  const config = {
    nodeEnv: env.NODE_ENV ?? 'development',
    port: Number(env.PORT ?? 3000),
    mongoUri: env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017',
    mongoDb: env.MONGODB_DB ?? 'tasks',
    apiKey: env.API_KEY ?? '',
    logLevel: env.LOG_LEVEL ?? 'info',
    shutdownTimeoutMs: Number(env.SHUTDOWN_TIMEOUT_MS ?? 10_000),
    registrationOpen: env.REGISTRATION_OPEN !== 'false',
    cookieSecure: env.COOKIE_SECURE === 'true',
    vapid: pushConfigured ? vapid : null,
  };

  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65_535) {
    throw new Error(`Invalid PORT: ${env.PORT}`);
  }
  if (!config.apiKey) {
    throw new Error('API_KEY is required — copy .env.example to .env and set a value');
  }
  if (pushConfigured && !(vapid.publicKey && vapid.privateKey && vapid.subject)) {
    throw new Error('VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT must be set together');
  }
  if (pushConfigured && !/^(mailto:|https:\/\/)/.test(vapid.subject)) {
    throw new Error('VAPID_SUBJECT must be a mailto: or https:// URL');
  }
  if (!Number.isFinite(config.shutdownTimeoutMs) || config.shutdownTimeoutMs <= 0) {
    throw new Error(`Invalid SHUTDOWN_TIMEOUT_MS: ${env.SHUTDOWN_TIMEOUT_MS}`);
  }

  return config;
}
