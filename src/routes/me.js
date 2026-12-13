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

  router.get('/dashboard', async (req, res) => {
    const [byUser, activity, series] = await Promise.all([
      stats.forUsers([req.user]),
      stats.historyForUser(req.user),
      stats.seriesForUser(req.user),
    ]);
    const statsValue = byUser.get(String(req.user._id));

    res.json({ data: { ...toSelfProfileView(req.user, statsValue), activity, series } });
  });

  return router;
}
