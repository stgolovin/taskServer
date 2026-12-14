import { Router } from 'express';
import type { Request } from 'express';
import { ObjectId } from 'mongodb';
import { toPublicUser } from '../auth/service.ts';
import type { AuthService } from '../auth/service.ts';
import type { SessionService } from '../auth/sessions.ts';
import { toProfileView } from '../lib/profile.ts';
import { isValidDate } from '../domain/time.ts';
import { HttpError, forbidden, notFound, unauthorized } from '../lib/errors.ts';
import { can } from '../policy.ts';
import type { createUsersRepo } from '../repos/users.ts';
import type { DayService } from '../services/days.ts';
import type { StatsService } from '../stats.ts';
import type { UserRecord } from '../types.ts';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

const STATUSES = new Set(['active', 'disabled']);

function parseId(raw: unknown): ObjectId {
  if (typeof raw !== 'string' || !ObjectId.isValid(raw)) {
    throw new HttpError(400, 'invalid_id', 'Id must be a 24-character hex string');
  }
  return new ObjectId(raw);
}

function parsePagination(query: Request['query']): { limit: number; offset: number } {
  const limit = query.limit === undefined ? DEFAULT_LIMIT : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new HttpError(400, 'invalid_query', `Query parameter "limit" must be an integer between 1 and ${MAX_LIMIT}`);
  }

  const offset = query.offset === undefined ? 0 : Number(query.offset);
  if (!Number.isInteger(offset) || offset < 0) {
    throw new HttpError(400, 'invalid_query', 'Query parameter "offset" must be a non-negative integer');
  }

  return { limit, offset };
}

export interface AdminRouterOptions {
  users: ReturnType<typeof createUsersRepo>;
  auth: AuthService;
  sessionService: SessionService;
  stats: StatsService;
  dayService?: DayService | null;
}

export function createAdminRouter({ users, auth, sessionService, stats, dayService = null }: AdminRouterOptions) {
  const router = Router();

  function requireAdminPrincipal(req: Request): void {
    if (!req.principal) throw unauthorized();
    if (req.principal.type === 'service') return;
    if (req.principal.role !== 'admin') throw forbidden('Недостаточно прав');
  }

  async function loadUser(rawId: string): Promise<UserRecord> {
    const user = await users.findById(parseId(rawId));
    if (!user) throw notFound('Пользователь не найден');
    return user;
  }

  // GET /api/admin/users
  router.get('/users', async (req, res) => {
    requireAdminPrincipal(req);
    if (!can(req.principal, 'admin.users.list')) throw forbidden('Недостаточно прав');

    const { limit, offset } = parsePagination(req.query);
    const { total, docs } = await users.list({ limit, offset });
    const statsByUser = await stats.forUsers(docs);

    res.json({
      data: docs.map((user) => toProfileView(user, statsByUser.get(String(user._id)))),
      pagination: { total, limit, offset },
    });
  });

  // GET /api/admin/users/:id
  router.get('/users/:id', async (req, res) => {
    requireAdminPrincipal(req);
    const user = await loadUser(req.params.id);
    if (!can(req.principal, 'admin.users.read', { userId: user._id })) throw forbidden('Недостаточно прав');

    const statsByUser = await stats.forUsers([user]);
    res.json({ data: toProfileView(user, statsByUser.get(String(user._id))) });
  });

  // GET /api/admin/users/:id/days?from&to — read-only calendar range
  router.get('/users/:id/days', async (req, res) => {
    requireAdminPrincipal(req);
    const user = await loadUser(req.params.id);
    if (!can(req.principal, 'admin.days.read', { userId: user._id })) throw forbidden('Недостаточно прав');
    if (!dayService) throw notFound('Календарь недоступен');

    const { from, to } = req.query;
    if (!isValidDate(from) || !isValidDate(to)) {
      throw new HttpError(400, 'invalid_date', 'Даты в формате YYYY-MM-DD');
    }

    res.json({ data: await dayService.getRange(user, from, to) });
  });

  // GET /api/admin/users/:id/days/:date — read-only day
  router.get('/users/:id/days/:date', async (req, res) => {
    requireAdminPrincipal(req);
    const user = await loadUser(req.params.id);
    if (!can(req.principal, 'admin.days.read', { userId: user._id })) throw forbidden('Недостаточно прав');
    if (!dayService) throw notFound('Календарь недоступен');
    if (!isValidDate(req.params.date)) throw new HttpError(400, 'invalid_date', 'Дата в формате YYYY-MM-DD');

    const day = await dayService.getDay(user, req.params.date);
    res.json({ data: { ...day, editable: false, readOnly: true } });
  });

  // GET /api/admin/users/:id/weeks/:week — read-only weekly goals
  router.get('/users/:id/weeks/:week', async (req, res) => {
    requireAdminPrincipal(req);
    const user = await loadUser(req.params.id);
    if (!can(req.principal, 'admin.days.read', { userId: user._id })) throw forbidden('Недостаточно прав');
    if (!dayService) throw notFound('Календарь недоступен');

    res.json({ data: await dayService.getWeek(user, req.params.week) });
  });

  // POST /api/admin/users — created users are always regular users
  router.post('/users', async (req, res) => {
    requireAdminPrincipal(req);
    if (!can(req.principal, 'admin.users.create')) throw forbidden('Недостаточно прав');

    const { username, password, timezone } = req.body ?? {};
    const user = await auth.adminCreateUser({ username, password, timezone });
    res.status(201).json({ data: { user: toPublicUser(user) } });
  });

  // PATCH /api/admin/users/:id — { status: "active" | "disabled" }
  router.patch('/users/:id', async (req, res) => {
    requireAdminPrincipal(req);

    const status = req.body?.status;
    if (!STATUSES.has(status)) {
      throw new HttpError(400, 'validation_error', 'Некорректные данные', [
        { field: 'status', message: 'status должен быть "active" или "disabled"' },
      ]);
    }

    const target = await loadUser(req.params.id);

    if (req.principal?.type === 'user' && String(target._id) === String(req.principal.id) && status === 'disabled') {
      throw new HttpError(400, 'cannot_disable_self', 'Нельзя отключить собственный аккаунт');
    }

    if (status === 'disabled' && target.role === 'admin') {
      throw new HttpError(400, 'cannot_disable_admin', 'Нельзя отключить администратора');
    }

    if (!can(req.principal, 'admin.users.updateStatus', { userId: target._id })) {
      throw forbidden('Недостаточно прав');
    }

    const updated = await users.setStatus(target._id, status === 'disabled' ? 'disabled' : 'active');
    if (!updated) throw notFound('Пользователь не найден');
    if (status === 'disabled') await sessionService.revokeAll(target._id);

    const statsByUser = await stats.forUsers([updated]);
    res.json({ data: toProfileView(updated, statsByUser.get(String(updated._id))) });
  });

  return router;
}
