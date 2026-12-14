import type { RequestHandler } from 'express';
import { randomUUID } from 'node:crypto';
import type { Logger } from '../lib/logger.ts';

/**
 * Attaches a request id + child logger to each request and emits one
 * structured line per completed response.
 */
export function requestLogger(logger: Logger): RequestHandler {
  return function requestContext(req, res, next) {
    const requestId = req.get('x-request-id') || randomUUID();
    req.id = requestId;
    req.log = logger.child({ requestId });
    res.setHeader('x-request-id', requestId);

    const startedAt = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      req.log.info('request completed', {
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
      });
    });

    next();
  };
}
