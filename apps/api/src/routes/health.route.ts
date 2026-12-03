import type { HealthResponse } from '@social-contracts/shared/api-types';
import { Router } from 'express';
import { pingDatabase } from '../db/client';

export const healthRouter: Router = Router();

const version = process.env.APP_VERSION ?? '0.0.0';

/**
 * Liveness + readiness in one. Returns 503 when a dependency is down so an
 * orchestrator can pull the container out of rotation.
 */
healthRouter.get('/health', async (req, res) => {
  const startedAt = performance.now();
  let database: HealthResponse['checks']['database'];

  try {
    await pingDatabase();
    database = { status: 'ok', latencyMs: Math.round(performance.now() - startedAt) };
  } catch (error) {
    // The driver's own message goes to the log, never to the caller. This
    // endpoint is anonymous, and a failed connection says things like
    // `getaddrinfo ENOTFOUND db.internal` or names the role whose password
    // was refused. Same rule the error handler applies to a 500.
    req.log?.error({ err: error }, 'Health check could not reach the database');

    database = {
      status: 'degraded',
      latencyMs: Math.round(performance.now() - startedAt),
      message: 'Database unreachable',
    };
  }

  const body: HealthResponse = {
    status: database.status === 'ok' ? 'ok' : 'degraded',
    version,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    checks: { database },
  };

  res.status(body.status === 'ok' ? 200 : 503).json(body);
});

/**
 * Liveness only: answers 200 whenever the process can serve a request at all,
 * and touches nothing else.
 *
 * This is what the AWS load balancer and the ECS container check poll, not
 * `/health` above. Both act on a failure by pulling the task, and there is only
 * one, so wiring them to the database check would turn a database blip into an
 * outage, and a database that is merely slow to come up after the sandbox's
 * overnight stop into a task ECS keeps killing. `/health` stays the one to read
 * when you want to know whether the dependencies are there.
 */
healthRouter.get('/health/live', (_req, res) => {
  res.json({ status: 'ok', version });
});
