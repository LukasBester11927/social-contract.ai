import type { Server } from 'node:http';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../db/client', () => ({ pingDatabase: vi.fn().mockResolvedValue(undefined) }));

const { createApp } = await import('../app');
const { resetEnv } = await import('../config/env');
const { closeTestServer, testServer } = await import('../test-server');

/** Started by `serverWith`, and closed after the test that asked for one. */
const servers: Server[] = [];

/**
 * Each app gets its own limiter and therefore its own counter, so a spec can
 * pick a small limit without the count leaking into the next one.
 *
 * @returns A listening server rather than the app, because supertest binds
 *   every interface when it is handed an app. See `test-server.ts`.
 */
async function serverWith(limit: string, windowMinutes = '15') {
  process.env.RATE_LIMIT_MAX = limit;
  process.env.RATE_LIMIT_WINDOW_MINUTES = windowMinutes;
  resetEnv();

  const server = await testServer(createApp());
  servers.push(server);

  return server;
}

describe('global rate limit', () => {
  afterEach(async () => {
    await Promise.all(servers.splice(0).map(closeTestServer));
    process.env.RATE_LIMIT_MAX = '100000';
    process.env.RATE_LIMIT_WINDOW_MINUTES = '15';
    resetEnv();
  });

  it('refuses once the configured number of requests is used up', async () => {
    const server = await serverWith('3');

    for (let i = 0; i < 3; i += 1) {
      expect((await request(server).get('/api/does-not-exist')).status).toBe(404);
    }

    const blocked = await request(server).get('/api/does-not-exist');

    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(blocked.body.error.requestId).toBeTruthy();
    expect(blocked.headers['retry-after']).toBe('900');
  });

  it('counts the window from the configured minutes', async () => {
    const server = await serverWith('1', '2');

    await request(server).get('/api/does-not-exist');
    const blocked = await request(server).get('/api/does-not-exist');

    expect(blocked.headers['retry-after']).toBe('120');
  });

  it('leaves the liveness probe alone, so the balancer is never refused', async () => {
    const server = await serverWith('2');

    for (let i = 0; i < 5; i += 1) {
      expect((await request(server).get('/api/health/live')).status).toBe(200);
    }
  });

  it('counts /health, which takes a database connection for its ping', async () => {
    const server = await serverWith('2');

    expect((await request(server).get('/api/health')).status).toBe(200);
    expect((await request(server).get('/api/health')).status).toBe(200);
    expect((await request(server).get('/api/health')).status).toBe(429);
  });

  it('counts a route that merely ends in /health', async () => {
    const server = await serverWith('1');

    await request(server).get('/api/does-not-exist/health');
    const blocked = await request(server).get('/api/does-not-exist/health');

    expect(blocked.status).toBe(429);
  });

  it('is off entirely when RATE_LIMIT_MAX is 0', async () => {
    const server = await serverWith('0');

    for (let i = 0; i < 10; i += 1) {
      expect((await request(server).get('/api/does-not-exist')).status).toBe(404);
    }
  });

  it('advertises the remaining budget, in the draft headers only', async () => {
    const server = await serverWith('10');

    const response = await request(server).get('/api/does-not-exist');

    expect(response.headers['ratelimit']).toBeTruthy();
    expect(response.headers['x-ratelimit-limit']).toBeUndefined();
  });
});
