import { Router } from 'express';
import { toPublicUser } from '../auth/service.js';
import { clearCookie, parseCookies, serializeCookie } from '../lib/cookies.js';
import { assertSameOrigin } from '../middleware/session.js';

const SESSION_COOKIE = 'sid';

export function createAuthRouter({ auth, sessionService, config, middleware }) {
  const router = Router();
  const cookieOptions = {
    httpOnly: true,
    secure: Boolean(config.cookieSecure),
    sameSite: 'Lax',
    path: '/',
  };
  const maxAgeSeconds = Math.floor(sessionService.ttlMs / 1000);

  function setSessionCookie(res, token) {
    res.setHeader('Set-Cookie', serializeCookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: maxAgeSeconds }));
  }

  router.post('/register', async (req, res) => {
    assertSameOrigin(req);
    const { user, token } = await auth.register(req.body ?? {}, {
      userAgent: req.get('user-agent') ?? null,
    });
    setSessionCookie(res, token);
    res.status(201).json({ data: { user: toPublicUser(user) } });
  });

  router.post('/login', async (req, res) => {
    assertSameOrigin(req);
    const { user, token } = await auth.login({
      ...(req.body ?? {}),
      ip: req.ip,
      userAgent: req.get('user-agent') ?? null,
    });
    setSessionCookie(res, token);
    res.json({ data: { user: toPublicUser(user) } });
  });

  router.post('/logout', async (req, res) => {
    assertSameOrigin(req);
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    await auth.logout(token);
    res.setHeader('Set-Cookie', clearCookie(SESSION_COOKIE, cookieOptions));
    res.status(204).end();
  });

  router.get('/me', middleware.requireUser, (req, res) => {
    res.json({ data: { user: toPublicUser(req.user) } });
  });

  router.patch('/me', middleware.requireUser, async (req, res) => {
    const updated = await auth.changeTimezone(req.user, req.body?.timezone);
    res.json({ data: { user: toPublicUser(updated) } });
  });

  router.post('/password', middleware.requireUser, async (req, res) => {
    const { currentPassword, newPassword } = req.body ?? {};
    await auth.changePassword(req.user, { currentPassword, newPassword }, { currentToken: req.sessionToken });
    res.status(204).end();
  });

  return router;
}
