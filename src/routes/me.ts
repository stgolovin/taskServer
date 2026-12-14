import { Router } from 'express';
import { toSelfProfileView } from '../lib/profile.ts';
import { currentUser } from '../middleware/session.ts';
import type { StatsService } from '../stats.ts';

/** Session-only endpoints for the signed-in user. */
export function createMeRouter({ stats }: { stats: StatsService }) {
  const router = Router();

  router.get('/stats', async (req, res) => {
    const user = currentUser(req);
    const byUser = await stats.forUsers([user]);
    const statsValue = byUser.get(String(user._id));

    res.json({ data: toSelfProfileView(user, statsValue) });
  });

  router.get('/dashboard', async (req, res) => {
    const user = currentUser(req);
    const [byUser, activity, series] = await Promise.all([
      stats.forUsers([user]),
      stats.historyForUser(user),
      stats.seriesForUser(user),
    ]);
    const statsValue = byUser.get(String(user._id));

    res.json({ data: { ...toSelfProfileView(user, statsValue), activity, series } });
  });

  return router;
}
