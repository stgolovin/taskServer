import { HttpError, badRequest, conflict, notFound } from '../lib/errors.js';

const MAX_ENDPOINT_LENGTH = 2048;
const MAX_USER_AGENT_LENGTH = 300;
const MAX_SUBSCRIPTIONS = 10;
const KEY_PATTERNS = {
  p256dh: /^[A-Za-z0-9_-]{80,120}$/,
  auth: /^[A-Za-z0-9_-]{16,64}$/,
};

function invalid(details) {
  return badRequest('validation_error', 'Некорректные данные', details);
}

function validateSubscription({ endpoint, keys } = {}) {
  const details = [];

  if (typeof endpoint !== 'string' || endpoint.length === 0) {
    details.push({ field: 'endpoint', message: 'Укажите endpoint подписки' });
  } else if (endpoint.length > MAX_ENDPOINT_LENGTH) {
    details.push({ field: 'endpoint', message: 'Слишком длинный endpoint' });
  } else {
    try {
      const url = new URL(endpoint);
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error('invalid');
    } catch {
      details.push({ field: 'endpoint', message: 'Нужен HTTPS endpoint push-сервиса' });
    }
  }

  const keyObject = keys && typeof keys === 'object' ? keys : {};
  for (const [field, pattern] of Object.entries(KEY_PATTERNS)) {
    const value = keyObject[field];
    if (typeof value !== 'string' || !pattern.test(value)) {
      details.push({ field: `keys.${field}`, message: `Некорректный ключ ${field}` });
    }
  }

  if (details.length) throw invalid(details);
  return { endpoint, keys: { p256dh: keyObject.p256dh, auth: keyObject.auth } };
}

function toView(doc) {
  return {
    id: String(doc._id),
    endpoint: doc.endpoint,
    userAgent: doc.userAgent ?? null,
    createdAt: doc.createdAt?.toISOString?.() ?? doc.createdAt,
    lastSeenAt: doc.lastSeenAt?.toISOString?.() ?? doc.lastSeenAt,
  };
}

/**
 * Push subscriptions for the signed-in user. Sending lives in the worker;
 * this service owns validation, ownership and the per-user device cap.
 */
export function createPushService({
  repo,
  vapid = null,
  clock = () => new Date(),
  maxSubscriptions = MAX_SUBSCRIPTIONS,
}) {
  const enabled = Boolean(vapid?.publicKey && vapid?.privateKey);

  function config() {
    return { enabled, publicKey: enabled ? vapid.publicKey : null };
  }

  async function subscribe(user, body = {}, { userAgent = null } = {}) {
    if (!enabled) throw new HttpError(503, 'push_unavailable', 'Уведомления недоступны');

    const { endpoint, keys } = validateSubscription(body);
    const existing = await repo.findByEndpoint(endpoint);

    if (!existing || String(existing.userId) !== String(user._id)) {
      if ((await repo.countForUser(user._id)) >= maxSubscriptions) {
        throw conflict('Слишком много устройств для уведомлений', 'too_many_subscriptions');
      }
    }

    const now = clock();
    const doc = await repo.upsert({
      userId: user._id,
      endpoint,
      keys,
      userAgent: typeof userAgent === 'string' ? userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null,
      now,
    });

    return { created: !existing, subscription: toView(doc) };
  }

  async function list(user) {
    return (await repo.listForUser(user._id)).map(toView);
  }

  async function unsubscribe(user, id) {
    const deleted = await repo.deleteForUser(id, user._id);
    if (!deleted) throw notFound('Подписка не найдена');
  }

  return { config, subscribe, list, unsubscribe };
}
