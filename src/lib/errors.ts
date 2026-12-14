/** Error carrying an HTTP status and a stable machine-readable code. */
export class HttpError extends Error {
  status: number;
  code: string;
  /** Validation details for the client; shape depends on the error. */
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code: string, message: string, details?: unknown): HttpError =>
  new HttpError(400, code, message, details);

export const unauthorized = (message = 'Missing or invalid API key'): HttpError =>
  new HttpError(401, 'unauthorized', message);

export const forbidden = (message = 'Недостаточно прав', code = 'forbidden'): HttpError =>
  new HttpError(403, code, message);

export const conflict = (message: string, code = 'conflict'): HttpError => new HttpError(409, code, message);

export const notFound = (message = 'Task not found'): HttpError => new HttpError(404, 'not_found', message);
