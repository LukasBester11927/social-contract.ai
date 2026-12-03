import type { Server } from 'node:http';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../db/client', () => ({ pingDatabase: vi.fn().mockResolvedValue(undefined) }));

const { createApp } = await import('../app');
const { resetEnv } = await import('../config/env');
const { closeTestServer, testServer } = await import('../test-server');

const servers: Server[] = [];

/** A server built with ROBOTS_NOINDEX set to `value`, or left unset. */
async function serverWith(value: string | undefined) {
  if (value === undefined) {
    delete process.env.ROBOTS_NOINDEX;
  } else {
    process.env.ROBOTS_NOINDEX = value;
  }
  resetEnv();

  const server = await testServer(createApp());
  servers.push(server);

  return server;
}

describe('X-Robots-Tag', () => {
  afterEach(async () => {
    await Promise.all(servers.splice(0).map(closeTestServer));
    delete process.env.ROBOTS_NOINDEX;
    resetEnv();
  });

  it('is absent by default, so production stays indexable', async () => {
    const server = await serverWith(undefined);

    const response = await request(server).get('/api/health/live');

    expect(response.headers['x-robots-tag']).toBeUndefined();
  });

  it('asks for noindex, nofollow on every response when switched on', async () => {
    const server = await serverWith('true');

    const ok = await request(server).get('/api/health/live');
    const missing = await request(server).get('/api/does-not-exist');

    expect(ok.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(missing.status).toBe(404);
    expect(missing.headers['x-robots-tag']).toBe('noindex, nofollow');
  });
});
