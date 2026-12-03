#!/bin/sh
set -e

# On AWS the connection arrives in parts rather than as DATABASE_URL: the shared
# tier's ECS module injects the host, port, name and role from its registry and
# the password from the database's own secret, and has no way to join them. So
# they are joined here, before either the migration or the server reads
# src/config/env.ts.
#
# Through Node rather than the shell because the password must be URL-encoded.
# The databases stack generates it with `+` and `=` among other things, and a
# `/`, `@` or `#` from a future rotation would split the URL in the wrong place
# and fail as an authentication error naming the wrong host.
#
# An explicit DATABASE_URL always wins, so docker compose and local runs are
# unchanged.
if [ -z "${DATABASE_URL:-}" ] && [ -n "${DATABASE_HOST:-}" ]; then
  DATABASE_URL="$(node -e '
    const e = process.env;
    const c = encodeURIComponent;
    process.stdout.write(
      `postgresql://${c(e.DATABASE_USER)}:${c(e.DATABASE_PASSWORD)}` +
        `@${e.DATABASE_HOST}:${e.DATABASE_PORT || 5432}/${c(e.DATABASE_NAME)}`,
    );
  ')"
  export DATABASE_URL
fi

# Applying migrations on boot keeps a single-instance deployment simple. When
# you scale to more than one replica, set RUN_MIGRATIONS=false and run
# `node db/migrate.js` as a separate release step instead, so replicas do not
# race each other.
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "Running database migrations..."
  # No statement timeout for the migrator. That ceiling is for request
  # traffic; a migration that builds an index or rewrites a large table may
  # take as long as it needs, and cutting it off would fail every boot and
  # leave the task restarting.
  DATABASE_STATEMENT_TIMEOUT_MS=0 node apps/api/src/db/migrate.js
fi

exec "$@"
