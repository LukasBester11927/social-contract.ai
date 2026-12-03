import { createApp } from './app';
import { ensureBootstrapAdmin } from './auth/bootstrap-admin';
import { env } from './config/env';
import { logger } from './config/logger';
import { closeDatabase } from './db/client';
import { closeMailer } from './mail/mailer';
import { closeObjectStore } from './storage/object-store';

const config = env();
const app = createApp();

// Started before the listener, not awaited: this builds to CJS, where there
// is no top-level await, and wrapping the listen in an async function to get
// one would put `server` out of reach of `shutdown` below. Nothing in a
// request path waits on it. It writes one row, once, does nothing at all
// unless ADMIN_EMAIL is set, and never throws: see
// `ensureBootstrapAdmin`.
void ensureBootstrapAdmin();

const server = app.listen(config.API_PORT, config.API_HOST, () => {
  logger.info(
    { env: config.NODE_ENV },
    `API ready at http://${config.API_HOST}:${config.API_PORT}${config.API_PREFIX}`,
  );
});

// Longer than the load balancer's idle timeout, so the balancer is the side
// that closes an idle connection; see HTTP_KEEP_ALIVE_TIMEOUT_MS. The header
// timeout sits a second above it, so the header timer is never the one that
// ends a connection the balancer is about to reuse.
server.keepAliveTimeout = config.HTTP_KEEP_ALIVE_TIMEOUT_MS;
server.headersTimeout = config.HTTP_KEEP_ALIVE_TIMEOUT_MS + 1000;

/** Finish in-flight requests, then release the pool and the mail transport, then exit. */
async function shutdown(signal: NodeJS.Signals): Promise<void> {
  logger.info({ signal }, 'Shutting down');

  const timeout = setTimeout(() => {
    logger.error('Graceful shutdown timed out after 10s, forcing exit');
    process.exit(1);
  }, 10_000);
  timeout.unref();

  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeDatabase().catch((error) =>
    logger.error({ err: error }, 'Failed to close the database pool'),
  );

  // Nodemailer's SMTP transport and the S3 client hold handles of their own,
  // so they need releasing alongside the pool.
  closeMailer();
  closeObjectStore();

  process.exit(0);
}

process.on('SIGTERM', (signal) => void shutdown(signal));
process.on('SIGINT', (signal) => void shutdown(signal));

process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'Unhandled promise rejection');
  process.exit(1);
});
