import { HttpError, badRequest, conflict, notFound } from '../lib/errors.ts';
import type { ErrorDetail, PushKeys, PushSubscriptionRecord, UserRecord, VapidConfig } from '../types.ts';
import type { createPushSubscriptionsRepo } from '../repos/pushSubscriptions.ts';

const MAX_ENDPOINT_LENGTH = 2048;
const MAX_USER_AGENT_LENGTH = 300;
const MAX_SUBSCRIPTIONS = 10;
const KEY_PATTERNS: Record<keyof PushKeys, RegExp> = {
  p256dh: /^[A-Za-z0-9_-]{80,120}$/,
  auth: /^[A-Za-z0-9_-]{16,64}$/,
};

function invalid(details: unknown) {
  return badRequest('validation_error', 'Некорректные данные', details);
}

export function validateSubscription({
  endpoint,
  keys,
}: {
  endpoint?: unknown;
  keys?: unknown;
} = {}): { endpoint: string; keys: PushKeys } {
  const details: ErrorDetail[] = [];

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

  const keyObject: Record<string, unknown> = keys && typeof keys === 'object' ? (keys as Record<string, unknown>) : {};
  for (const [field, pattern] of Object.entries(KEY_PATTERNS)) {
    const value = keyObject[field];
    if (typeof value !== 'string' || !pattern.test(value)) {
      details.push({ field: `keys.${field}`, message: `Некорректный ключ ${field}` });
    }
  }

  if (details.length) throw invalid(details);
  return { endpoint: endpoint as string, keys: { p256dh: keyObject.p256dh as string, auth: keyObject.auth as string } };
}

function toView(doc: PushSubscriptionRecord) {
  return {
    id: String(doc._id),
    endpoint: doc.endpoint,
    userAgent: doc.userAgent ?? null,
    createdAt: doc.createdAt?.toISOString?.() ?? doc.createdAt,
    lastSeenAt: doc.lastSeenAt?.toISOString?.() ?? doc.lastSeenAt,
  };
}

export interface PushServiceOptions {
  repo: ReturnType<typeof createPushSubscriptionsRepo>;
  vapid?: VapidConfig | null;
  clock?: () => Date;
  maxSubscriptions?: number;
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
}: PushServiceOptions) {
  const enabled = Boolean(vapid?.publicKey && vapid?.privateKey);

  function config() {
    return { enabled, publicKey: enabled ? (vapid?.publicKey ?? null) : null };
  }

  async function subscribe(
    user: UserRecord,
    body: unknown = {},
    { userAgent = null }: { userAgent?: string | null } = {},
  ) {
    if (!enabled) throw new HttpError(503, 'push_unavailable', 'Уведомления недоступны');

    const { endpoint, keys } = validateSubscription(body as { endpoint?: unknown; keys?: unknown });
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

  async function list(user: UserRecord) {
    return (await repo.listForUser(user._id)).map(toView);
  }

  async function unsubscribe(user: UserRecord, id: string) {
    const deleted = await repo.deleteForUser(id, user._id);
    if (!deleted) throw notFound('Подписка не найдена');
  }

  return { config, subscribe, list, unsubscribe };
}

export type PushService = ReturnType<typeof createPushService>;
