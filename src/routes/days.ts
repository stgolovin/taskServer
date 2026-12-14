import { Router } from 'express';
import type { Request } from 'express';
import { ObjectId } from 'mongodb';
import { isValidDate, todayIn } from '../domain/time.ts';
import { HttpError, badRequest, forbidden, notFound } from '../lib/errors.ts';
import type { createUsersRepo } from '../repos/users.ts';
import type { DayService } from '../services/days.ts';
import type { SeriesService } from '../services/series.ts';
import type { UserRecord } from '../types.ts';

function assertDate(value: unknown): asserts value is string {
  if (!isValidDate(value)) throw new HttpError(400, 'invalid_date', 'Дата в формате YYYY-MM-DD');
}

export interface UserLookup {
  users: ReturnType<typeof createUsersRepo>;
}

/**
 * Session users act on themselves; the service key must name a user,
 * because a calendar day only exists inside somebody's time zone.
 */
async function resolveUser(req: Request, users: ReturnType<typeof createUsersRepo>): Promise<UserRecord> {
  if (req.principal?.type === 'service') {
    const raw = req.query.userId ?? req.body?.userId;
    if (typeof raw !== 'string' || !ObjectId.isValid(raw)) {
      throw badRequest('validation_error', 'Для сервисного ключа обязателен userId', [
        { field: 'userId', message: 'Укажите userId в query или теле запроса' },
      ]);
    }
    const user = await users.findById(new ObjectId(raw));
    if (!user) throw notFound('Пользователь не найден');
    return user;
  }

  if (!req.user) throw notFound('Пользователь не найден');
  return req.user;
}

function todayFor(user: UserRecord, clock: () => Date): string {
  return todayIn(user.timezone ?? 'UTC', clock());
}

export function createDaysRouter({
  dayService,
  seriesService,
  users,
  clock = () => new Date(),
}: UserLookup & { dayService: DayService; seriesService: SeriesService; clock?: () => Date }) {
  const router = Router();

  router.get('/', async (req, res) => {
    const user = await resolveUser(req, users);
    const { from, to } = req.query;
    assertDate(from);
    assertDate(to);

    res.json({ data: await dayService.getRange(user, from, to) });
  });

  router.get('/:date', async (req, res) => {
    const user = await resolveUser(req, users);
    assertDate(req.params.date);
    res.json({ data: await dayService.getDay(user, req.params.date) });
  });

  router.post('/:date/tasks', async (req, res) => {
    const user = await resolveUser(req, users);
    const date = req.params.date;
    assertDate(date);

    const today = todayFor(user, clock);
    if (date < today) {
      throw forbidden('Прошлый день — только просмотр', 'past_day_readonly');
    }

    const body = {
      ...(req.body ?? {}),
      recurrence: { ...(req.body?.recurrence ?? {}), startDate: date },
    };

    const created = await seriesService.create(user, body, { today });
    res.status(201).json({ data: created });
  });

  return router;
}

export function createInstancesRouter({ dayService, users }: UserLookup & { dayService: DayService }) {
  const router = Router();

  router.patch('/:id', async (req, res) => {
    const user = await resolveUser(req, users);
    const body = req.body ?? {};

    if (typeof body.date === 'string') {
      res.json({ data: await dayService.moveInstance(user, req.params.id, body.date) });
      return;
    }

    if (body.status === 'skipped') {
      res.json({ data: await dayService.skip(user, req.params.id) });
      return;
    }

    if (body.status === 'open') {
      res.json({ data: await dayService.unskip(user, req.params.id) });
      return;
    }

    if (Number.isInteger(body.delta)) {
      res.json({ data: await dayService.changeProgress(user, req.params.id, body.delta) });
      return;
    }

    throw badRequest('validation_error', 'Некорректные данные', [
      { field: '_', message: 'Ожидается { date }, { delta }, { status: "skipped" } или { status: "open" }' },
    ]);
  });

  router.delete('/:id', async (req, res) => {
    const user = await resolveUser(req, users);
    await dayService.deleteInstance(user, req.params.id);
    res.status(204).end();
  });

  return router;
}

export function createWeeksRouter({ dayService, users }: UserLookup & { dayService: DayService }) {
  const router = Router();

  router.get('/:week', async (req, res) => {
    const user = await resolveUser(req, users);
    res.json({ data: await dayService.getWeek(user, req.params.week) });
  });

  return router;
}

export function createWeekInstancesRouter({ dayService, users }: UserLookup & { dayService: DayService }) {
  const router = Router();

  router.patch('/:id', async (req, res) => {
    const user = await resolveUser(req, users);
    const status = req.body?.status;
    res.json({ data: await dayService.setWeekStatus(user, req.params.id, status) });
  });

  return router;
}

export function createSeriesRouter({
  seriesService,
  users,
  clock = () => new Date(),
}: UserLookup & { seriesService: SeriesService; clock?: () => Date }) {
  const router = Router();

  router.get('/', async (req, res) => {
    const user = await resolveUser(req, users);
    res.json({ data: await seriesService.list(user) });
  });

  router.patch('/:id', async (req, res) => {
    const user = await resolveUser(req, users);
    res.json({ data: await seriesService.update(user, req.params.id, req.body ?? {}) });
  });

  router.delete('/:id', async (req, res) => {
    const user = await resolveUser(req, users);
    await seriesService.stop(user, req.params.id, { today: todayFor(user, clock), from: req.query.from });
    res.status(204).end();
  });

  return router;
}
