import { fileURLToPath } from 'node:url';
import path from 'node:path';
import express from 'express';
import type { Db } from 'mongodb';
import { ping } from './db.ts';
import type { Logger } from './lib/logger.ts';
import type { AppConfig } from './types.ts';
import type { AuthService } from './auth/service.ts';
import type { SessionService } from './auth/sessions.ts';
import type { createUsersRepo } from './repos/users.ts';
import type { DayService } from './services/days.ts';
import type { SeriesService } from './services/series.ts';
import type { PushService } from './services/push.ts';
import type { StatsService } from './stats.ts';
import { requestLogger } from './middleware/requestContext.ts';
import { errorHandler, notFoundHandler } from './middleware/errors.ts';
import { createPrincipalResolver } from './middleware/principal.ts';
import { createSessionAuth } from './middleware/session.ts';
import { createAdminRouter } from './routes/admin.ts';
import { createMeRouter } from './routes/me.ts';
import { createAuthRouter } from './routes/auth.ts';
import {
  createDaysRouter,
  createInstancesRouter,
  createSeriesRouter,
  createWeekInstancesRouter,
  createWeeksRouter,
} from './routes/days.ts';
import { createPushRouter } from './routes/push.ts';

const publicDir = fileURLToPath(new URL('../public', import.meta.url));

export interface AppDependencies {
  db: Db;
  logger: Logger;
  apiKey: string;
  auth?: AuthService | null;
  users?: ReturnType<typeof createUsersRepo> | null;
  sessionService?: SessionService | null;
  stats?: StatsService | null;
  dayService?: DayService | null;
  seriesService?: SeriesService | null;
  push?: PushService | null;
  clock?: () => Date;
  config?: Partial<AppConfig>;
}

/**
 * Builds the Express app from injected dependencies so it can be tested
 * without starting a listener or reading global config.
 */
export function createApp({
  db,
  logger,
  apiKey,
  auth = null,
  users = null,
  sessionService = null,
  stats = null,
  dayService = null,
  seriesService = null,
  push = null,
  clock = () => new Date(),
  config = {},
}: AppDependencies) {
  const app = express();

  app.disable('x-powered-by');
  app.use(requestLogger(logger));
  app.use(express.json({ limit: '64kb' }));

  // Unauthenticated liveness/readiness probe for Docker + load balancers.
  app.get('/health', async (req, res) => {
    try {
      await ping(db);
      res.json({ status: 'ok', db: 'up' });
    } catch (err) {
      req.log.warn('health check failed', { err });
      res.status(503).json({ status: 'degraded', db: 'down' });
    }
  });

  // Static SPA shell. The HTML is never cached so a deploy is picked up at once.
  app.use(
    express.static(publicDir, {
      index: 'index.html',
      etag: true,
      setHeaders(res, filePath) {
        if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-store');
        // The service worker must revalidate so a new version is picked up.
        else if (filePath.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );

  let sessionAuth = null;
  if (auth && users && sessionService) {
    sessionAuth = createSessionAuth({ sessionService, users });
    app.use('/api/auth', createAuthRouter({ auth, sessionService, config, middleware: sessionAuth }));
  }

  if (sessionAuth && stats) {
    app.use('/api/me', sessionAuth.requireUser, createMeRouter({ stats }));
  }

  if (sessionAuth && push) {
    app.use('/api/push', createPushRouter({ push, middleware: sessionAuth }));
  }

  if (dayService && seriesService && users) {
    const resolvePrincipal = createPrincipalResolver({ apiKey, sessionService, users });
    app.use('/api/days', resolvePrincipal, createDaysRouter({ dayService, seriesService, users, clock }));
    app.use('/api/instances', resolvePrincipal, createInstancesRouter({ dayService, users }));
    app.use('/api/weeks', resolvePrincipal, createWeeksRouter({ dayService, users }));
    app.use('/api/week-instances', resolvePrincipal, createWeekInstancesRouter({ dayService, users }));
    app.use('/api/series', resolvePrincipal, createSeriesRouter({ seriesService, users, clock }));
  }

  if (stats && users && sessionService && auth) {
    app.use(
      '/api/admin',
      createPrincipalResolver({ apiKey, sessionService, users }),
      createAdminRouter({ users, auth, sessionService, stats, dayService }),
    );
  }

  // Client-side routes: any GET that is not an API call or a missing asset
  // gets the shell, so deep links survive a refresh without a route list.
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    if (req.path === '/health' || req.path === '/api' || req.path.startsWith('/api/')) return next();
    if (path.extname(req.path)) return next();
    res.sendFile(path.join(publicDir, 'index.html'), {
      headers: { 'Cache-Control': 'no-store' },
    });
  });

  app.use(notFoundHandler);
  app.use(errorHandler(logger));

  return app;
}
