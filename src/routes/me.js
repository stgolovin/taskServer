import { Router } from 'express';
import { toSelfProfileView } from '../lib/profile.js';

/** Session-only endpoints for the signed-in user. */
export function createMeRouter({ stats }) {
  const router = Router();

  router.get('/stats', async (req, res) => {
    const byUser = await stats.forUsers([req.user]);
    const statsValue = byUser.get(String(req.user._id));

    res.json({ data: toSelfProfileView(req.user, statsValue) });
  });

  return router;
}
