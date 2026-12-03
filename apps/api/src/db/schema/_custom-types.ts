import { customType } from 'drizzle-orm/pg-core';

/**
 * Postgres citext: case-insensitive text, compares equal regardless of case
 * without a functional lower() index. Used for the handful of email columns
 * that are matched rather than looked up as a primary login identifier; the
 * users table itself uses plain text + a lower() unique index instead, see
 * users.ts.
 */
export const citext = customType<{ data: string }>({
  dataType() {
    return 'citext';
  },
});
