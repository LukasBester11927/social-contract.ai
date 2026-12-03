import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { closeDatabase, db, pingDatabase, pool } from './client';

/**
 * Asks a real Postgres what each pooled connection was given. Skipped, like
 * the other database suites, when none is reachable.
 */
let reachable = false;
try {
  await pingDatabase();
  reachable = true;
} catch {
  reachable = false;
}

describe.skipIf(!reachable)('database pool', () => {
  afterAll(async () => {
    await closeDatabase();
  });

  // Startup parameters rather than a `SET` after connecting, so the ceiling is
  // on every connection the pool opens, not only the one that ran the SET.
  it('puts both server-side timeouts on every connection', async () => {
    const [statement, idle] = await Promise.all([
      db.execute(sql`show statement_timeout`),
      db.execute(sql`show idle_in_transaction_session_timeout`),
    ]);

    expect(statement.rows[0]).toEqual({ statement_timeout: '30s' });
    expect(idle.rows[0]).toEqual({ idle_in_transaction_session_timeout: '1min' });
  });

  it('gives up waiting for a connection rather than queueing forever', () => {
    expect(pool.options.connectionTimeoutMillis).toBe(5000);
  });
});
