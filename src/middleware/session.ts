import type { Request, RequestHandler } from 'express';
import type { ObjectId } from 'mongodb';
import { parseCookies } from '../lib/cookies.ts';
import { forbidden, unauthorized } from '../lib/errors.ts';
import type { SessionContext, UserRecord } from '../types.ts';
import type { SessionService } from '../auth/sessions.ts';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface SessionLookup {
  sessionService: SessionService;
  users: { findById(id: ObjectId): Promise<UserRecord | null> };
}

/**
 * Defence-in-depth next to SameSite=Lax: a browser always sends Origin on
 * cross-site unsafe requests, so a mismatch is a red flag. Non-browser clients
 * (curl, scripts) usually omit it and authenticate with the service key.
 */
export function assertSameOrigin(req: Request): void {
  const origin = req.get('origin');
  if (!origin) return;

  let host;
  try {
    host = new URL(origin).host;
  } catch {
    throw forbidden('Некорректный Origin', 'forbidden_origin');
  }

  if (host !== req.get('host')) {
    throw forbidden('Запрос с чужого источника', 'forbidden_origin');
  }
}

/** Shared cookie → session → active user resolution for all auth paths. */
export async function resolveSessionUser(
  req: Request,
  { sessionService, users }: SessionLookup,
): Promise<SessionContext | null> {
  const token = parseCookies(req.headers.cookie).sid;
  if (!token) return null;

  const session = await sessionService.resolve(token);
  if (!session) return null;

  const user = await users.findById(session.userId);
  if (!user || user.status !== 'active') {
    await sessionService.revoke(token);
    return null;
  }

  return { user, session, token };
}

export function attachSessionUser(req: Request, context: SessionContext): void {
  req.user = context.user;
  req.session = context.session;
  req.sessionToken = context.token;
}

/** Session middleware guarantees the user; this keeps handlers honest. */
export function currentUser(req: Request): UserRecord {
  if (!req.user) throw unauthorized('Требуется вход');
  return req.user;
}

export function createSessionAuth({ sessionService, users }: SessionLookup) {
  async function resolve(req: Request) {
    return resolveSessionUser(req, { sessionService, users });
  }

  const requireUser: RequestHandler = async (req, _res, next) => {
    try {
      const context = await resolve(req);
      if (!context) return next(unauthorized());
      if (!SAFE_METHODS.has(req.method)) assertSameOrigin(req);
      attachSessionUser(req, context);
      return next();
    } catch (error) {
      return next(error);
    }
  };

  return { resolve, requireUser };
}
