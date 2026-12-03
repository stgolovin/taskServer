import { Router } from 'express';

/** HTTP surface for Web Push subscriptions and the VAPID public key. */
export function createPushRouter({ push, middleware }) {
  const router = Router();

  // Public by design: the key is shipped to every browser that subscribes.
  router.get('/config', (req, res) => {
    res.json({ data: push.config() });
  });

  router.get('/subscriptions', middleware.requireUser, async (req, res) => {
    res.json({ data: await push.list(req.user) });
  });

  router.post('/subscriptions', middleware.requireUser, async (req, res) => {
    const result = await push.subscribe(req.user, req.body ?? {}, { userAgent: req.get('user-agent') ?? null });
    res.status(result.created ? 201 : 200).json({ data: result.subscription });
  });

  router.delete('/subscriptions/:id', middleware.requireUser, async (req, res) => {
    await push.unsubscribe(req.user, req.params.id);
    res.status(204).end();
  });

  return router;
}
