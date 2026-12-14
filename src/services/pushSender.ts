import { sendNotification } from 'web-push';
import type { PushKeys, PushPayload, VapidConfig } from '../types.ts';

const DEFAULT_TTL_SECONDS = 12 * 60 * 60;

export interface PushTarget {
  endpoint: string;
  keys: PushKeys;
}

export interface PushResult {
  delivered: boolean;
  gone: boolean;
  statusCode: number | null;
}

export interface PushSenderOptions {
  vapid?: Partial<VapidConfig> | null;
  send?: typeof sendNotification;
  ttlSeconds?: number;
}

/**
 * Thin, injectable wrapper over web-push: VAPID signing and payload encryption
 * live here; choosing recipients and de-duplication live in the reminder
 * service. Failures are classified, not thrown, so the caller can clean up.
 */
export function createPushSender({
  vapid,
  send = sendNotification,
  ttlSeconds = DEFAULT_TTL_SECONDS,
}: PushSenderOptions = {}) {
  if (!vapid?.publicKey || !vapid?.privateKey || !vapid?.subject) {
    throw new Error('VAPID keys are required to send push notifications');
  }

  const vapidDetails = {
    subject: vapid.subject,
    publicKey: vapid.publicKey,
    privateKey: vapid.privateKey,
  };

  return {
    async send(subscription: PushTarget, payload: PushPayload): Promise<PushResult> {
      try {
        await send({ endpoint: subscription.endpoint, keys: subscription.keys }, JSON.stringify(payload), {
          vapidDetails,
          TTL: ttlSeconds,
        });
        return { delivered: true, gone: false, statusCode: null };
      } catch (error) {
        const statusCode = Number((error as { statusCode?: unknown } | null)?.statusCode) || null;
        return {
          delivered: false,
          gone: statusCode === 404 || statusCode === 410,
          statusCode,
        };
      }
    },
  };
}

export type PushSender = ReturnType<typeof createPushSender>;
