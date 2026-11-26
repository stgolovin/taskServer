import { HttpError } from '../lib/errors.js';

export function notFoundHandler(req, res, next) {
  next(new HttpError(404, 'not_found', `Route ${req.method} ${req.path} not found`));
}

/** Renders every error as `{ error: { code, message, details?, requestId } }`. */
export function errorHandler(logger) {
  return function handleError(err, req, res, next) {
    if (res.headersSent) return next(err);

    let status = 500;
    let code = 'internal_error';
    let message = 'Internal server error';
    let details;

    if (err instanceof HttpError) {
      ({ status, code, message, details } = err);
    } else if (err?.type === 'entity.parse.failed') {
      status = 400;
      code = 'invalid_json';
      message = 'Request body must be valid JSON';
    } else if (err?.type === 'entity.too.large') {
      status = 413;
      code = 'payload_too_large';
      message = 'Request body is too large';
    }

    const log = req.log ?? logger;
    if (status >= 500) {
      log.error('request failed', { err, code, status, path: req.originalUrl });
    } else {
      log.warn('request rejected', { code, status, details, path: req.originalUrl });
    }

    if (status === 429 && details?.retryAfterMs) {
      res.setHeader('Retry-After', Math.ceil(details.retryAfterMs / 1000));
    }

    res.status(status).json({
      error: { code, message, ...(details ? { details } : {}), requestId: req.id },
    });
  };
}
