import { timingSafeEqual } from 'node:crypto';
import { unauthorized } from '../lib/errors.js';
import { assertSameOrigin, attachSessionUser, resolveSessionUser } from './session.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function safeEqual(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Resolves one of two principals:
 *   - service: a valid x-api-key, full access (documented as a trusted secret)
 *   - user:    a browser session cookie, scoped to its own data
 */
export function createPrincipalResolver({ apiKey, sessionService = null, users = null }) {
  const expected = String(apiKey ?? '');

  return async function resolvePrincipal(req, res, next) {
    try {
      const provided = req.get('x-api-key') ?? '';

      if (provided) {
        if (expected && safeEqual(provided, expected)) {
          req.principal = { type: 'service' };
          return next();
        }
        return next(unauthorized('Неверный API-ключ'));
      }

      if (!sessionService || !users) return next(unauthorized());

      const context = await resolveSessionUser(req, { sessionService, users });
      if (!context) return next(unauthorized());

      if (!SAFE_METHODS.has(req.method)) assertSameOrigin(req);

      attachSessionUser(req, context);
      req.principal = { type: 'user', id: context.user._id, role: context.user.role };
      return next();
    } catch (error) {
      return next(error);
    }
  };
}
