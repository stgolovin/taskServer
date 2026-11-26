import { createServer } from 'node:http';
import { createApp } from '../../src/app.js';
import { createLogger } from '../../src/lib/logger.js';

/**
 * Static/SPA server for Playwright tests.
 *
 * The real app is reused, but Mongo is stubbed out and all /api calls are
 * intercepted in the browser by test/e2e/support.js. This keeps layout tests
 * hermetic and free of database setup.
 */
const logger = createLogger({ level: process.env.LOG_LEVEL ?? 'error' });
const app = createApp({
  db: { command: async () => ({ ping: 1 }) },
  logger,
  apiKey: process.env.API_KEY ?? 'e2e-key',
});

const port = Number(process.env.PORT ?? 4173);
const server = createServer(app);

server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`e2e server on http://127.0.0.1:${port}\n`);
});

function close() {
  server.close(() => process.exit(0));
}

process.on('SIGTERM', close);
process.on('SIGINT', close);
