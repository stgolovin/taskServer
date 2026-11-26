/** Error carrying an HTTP status and a stable machine-readable code. */
export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code, message, details) => new HttpError(400, code, message, details);

export const unauthorized = (message = 'Missing or invalid API key') => new HttpError(401, 'unauthorized', message);

export const forbidden = (message = 'Недостаточно прав', code = 'forbidden') => new HttpError(403, code, message);

export const conflict = (message, code = 'conflict') => new HttpError(409, code, message);

export const notFound = (message = 'Task not found') => new HttpError(404, 'not_found', message);
