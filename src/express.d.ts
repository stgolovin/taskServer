/**
 * Request properties attached by our own middleware (request id, child
 * logger, resolved principal and session user). Merged into Express' Request
 * so route handlers do not need casts.
 */
import type { Logger } from './lib/logger.ts';
import type { Principal, SessionContext, UserDoc } from './types.ts';

declare global {
  namespace Express {
    interface Request {
      id: string;
      log: Logger;
      user?: UserDoc & { _id: import('mongodb').ObjectId };
      session?: SessionContext['session'];
      sessionToken?: string;
      principal?: Principal;
    }
  }
}

export {};
