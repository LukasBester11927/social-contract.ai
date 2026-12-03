/** Postgres unique_violation. */
const UNIQUE_VIOLATION = '23505';

/**
 * Report whether an error is a Postgres unique-constraint violation.
 *
 * Drizzle wraps driver errors in `DrizzleQueryError`, so the pg error object
 * carrying `code` sits on `.cause` rather than on the error itself. Walk the
 * chain instead of reaching for one fixed depth, so this keeps working whether
 * the statement ran inside a transaction or not.
 *
 * @param error Whatever the query threw. Safe to pass anything.
 * @param constraint When given, only a violation of this named constraint
 *   counts, so callers can tell one unique index from another.
 * @returns True when a 23505 is found anywhere in the cause chain.
 */
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  let current: unknown = error;

  for (let depth = 0; depth < 5 && current; depth += 1) {
    const candidate = current as {
      code?: string;
      constraint?: string;
      cause?: unknown;
    };

    if (candidate.code === UNIQUE_VIOLATION) {
      return constraint === undefined || candidate.constraint === constraint;
    }

    current = candidate.cause;
  }

  return false;
}
