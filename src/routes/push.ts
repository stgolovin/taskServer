import { Router } from 'express';
import type { RequestHandler } from 'express';
import { currentUser } from '../middleware/session.ts';
import type { PushService } from '../services/push.ts';

/** HTTP surface for Web Push subscriptions and the VAPID public key. */
export function createPushRouter({
  push,
  middleware,
}: {
  push: PushService;
  middleware: { requireUser: RequestHandler };
}) {
  const router = Router();

  // Public by design: the key is shipped to every browser that subscribes.
  router.get('/config', (_req, res) => {
    res.json({ data: push.config() });
  });

  router.get('/subscriptions', middleware.requireUser, async (req, res) => {
    res.json({ data: await push.list(currentUser(req)) });
  });

  router.post('/subscriptions', middleware.requireUser, async (req, res) => {
    const result = await push.subscribe(currentUser(req), req.body ?? {}, {
      userAgent: req.get('user-agent') ?? null,
    });
    res.status(result.created ? 201 : 200).json({ data: result.subscription });
  });

  router.delete('/subscriptions/:id', middleware.requireUser, async (req, res) => {
    await push.unsubscribe(currentUser(req), req.params.id);
    res.status(204).end();
  });

  return router;
}
