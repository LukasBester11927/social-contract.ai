import { join } from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { logger } from '../config/logger';
import { closeDatabase, db } from './client';

/**
 * Applies every pending migration in `./migrations`.
 *
 * Run locally with `npm run db:migrate`. In the Docker image the entrypoint
 * runs the compiled `apps/api/src/db/migrate.js`. esbuild keeps the
 * workspace-relative source layout, and project.json copies the migrations
 * alongside it, so `__dirname/migrations` resolves in both cases.
 */
async function main(): Promise<void> {
  logger.info('Applying database migrations...');
  await migrate(db, { migrationsFolder: join(__dirname, 'migrations') });
  logger.info('Migrations up to date');
}

main()
  .then(() => closeDatabase())
  .then(() => process.exit(0))
  .catch(async (error) => {
    logger.error({ err: error }, 'Migration failed');
    await closeDatabase().catch(() => undefined);
    process.exit(1);
  });
