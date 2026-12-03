import { sendNotification } from 'web-push';

const DEFAULT_TTL_SECONDS = 12 * 60 * 60;

/**
 * Thin, injectable wrapper over web-push: VAPID signing and payload encryption
 * live here; choosing recipients and de-duplication live in the reminder
 * service. Failures are classified, not thrown, so the caller can clean up.
 */
export function createPushSender({ vapid, send = sendNotification, ttlSeconds = DEFAULT_TTL_SECONDS } = {}) {
  if (!vapid?.publicKey || !vapid?.privateKey || !vapid?.subject) {
    throw new Error('VAPID keys are required to send push notifications');
  }

  const vapidDetails = {
    subject: vapid.subject,
    publicKey: vapid.publicKey,
    privateKey: vapid.privateKey,
  };

  return {
    async send(subscription, payload) {
      try {
        await send({ endpoint: subscription.endpoint, keys: subscription.keys }, JSON.stringify(payload), {
          vapidDetails,
          TTL: ttlSeconds,
        });
        return { delivered: true, gone: false, statusCode: null };
      } catch (error) {
        const statusCode = Number(error?.statusCode) || null;
        return {
          delivered: false,
          gone: statusCode === 404 || statusCode === 410,
          statusCode,
        };
      }
    },
  };
}
