import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { Pool } from 'pg';
import { env } from '../config/env';
import { logger } from '../config/logger';
import * as schema from './schema';

const config = env();

export const pool = new Pool({
  connectionString: config.DATABASE_URL,
  max: config.DATABASE_POOL_MAX,
  // Covers both waiting for a free connection and opening a new one, so a
  // saturated pool fails a request in seconds instead of queueing it forever.
  connectionTimeoutMillis: config.DATABASE_CONNECTION_TIMEOUT_MS,
  // Sent as startup parameters, so they hold for every statement on every
  // connection, transactions included. pg leaves a 0 unsent, and the
  // server's own setting then applies.
  statement_timeout: config.DATABASE_STATEMENT_TIMEOUT_MS,
  idle_in_transaction_session_timeout: config.DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS,
  // Verification is on unless it is explicitly switched off. Encrypting to a
  // server nobody checked the identity of stops a passive listener and does
  // nothing about an active one, which is the attack that matters for a
  // connection carrying every row in the database.
  ssl: config.DATABASE_SSL
    ? { rejectUnauthorized: config.DATABASE_SSL_REJECT_UNAUTHORIZED }
    : undefined,
});

pool.on('error', (error) => {
  // An idle client blew up. Postgres already dropped it; log so it is visible.
  logger.error({ err: error }, 'Unexpected error on idle Postgres client');
});

export const db = drizzle(pool, { schema, logger: false });

export type Database = typeof db;

/**
 * The handle a `db.transaction` callback receives. Drizzle exports no name for
 * it, and the callback's own parameter is the only place the type exists, so
 * it is spelled once here rather than in every service that passes one on.
 */
export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Cheap liveness probe used by `GET /health`. */
export async function pingDatabase(): Promise<void> {
  await db.execute(sql`select 1`);
}

export async function closeDatabase(): Promise<void> {
  await pool.end();
}
