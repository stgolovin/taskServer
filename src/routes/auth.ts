import { Router } from 'express';
import type { RequestHandler, Response } from 'express';
import { toPublicUser } from '../auth/service.ts';
import type { AuthService } from '../auth/service.ts';
import type { SessionService } from '../auth/sessions.ts';
import { clearCookie, parseCookies, serializeCookie } from '../lib/cookies.ts';
import type { CookieOptions } from '../lib/cookies.ts';
import { assertSameOrigin, currentUser } from '../middleware/session.ts';
import type { AppConfig } from '../types.ts';

const SESSION_COOKIE = 'sid';

export function createAuthRouter({
  auth,
  sessionService,
  config,
  middleware,
}: {
  auth: AuthService;
  sessionService: SessionService;
  config: Partial<AppConfig>;
  middleware: { requireUser: RequestHandler };
}) {
  const router = Router();
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    secure: Boolean(config.cookieSecure),
    sameSite: 'Lax',
    path: '/',
  };
  const maxAgeSeconds = Math.floor(sessionService.ttlMs / 1000);

  function setSessionCookie(res: Response, token: string) {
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
    res.json({ data: { user: toPublicUser(currentUser(req)) } });
  });

  router.patch('/me', middleware.requireUser, async (req, res) => {
    const body = req.body ?? {};
    let user = currentUser(req);
    if (body.timezone !== undefined) user = await auth.changeTimezone(user, body.timezone);
    if (body.notifications !== undefined) user = await auth.changeNotifications(user, body.notifications);
    res.json({ data: { user: toPublicUser(user) } });
  });

  router.post('/password', middleware.requireUser, async (req, res) => {
    const { currentPassword, newPassword } = req.body ?? {};
    await auth.changePassword(currentUser(req), { currentPassword, newPassword }, { currentToken: req.sessionToken });
    res.status(204).end();
  });

  return router;
}
