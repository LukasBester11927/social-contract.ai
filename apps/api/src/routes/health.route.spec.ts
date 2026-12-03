import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const pingDatabase = vi.hoisted(() => vi.fn());
vi.mock('../db/client', () => ({ pingDatabase }));

// Imported after the mock so the route picks up the stubbed client.
const { createApp } = await import('../app');
const { closeTestServer, testServer } = await import('../test-server');
const app = createApp();
const server = await testServer(app);

afterAll(() => closeTestServer(server));

describe('GET /api/health', () => {
  beforeEach(() => {
    pingDatabase.mockReset();
  });

  it('reports ok when the database answers', async () => {
    pingDatabase.mockResolvedValue(undefined);

    const response = await request(server).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(response.body.checks.database.status).toBe('ok');
    expect(response.headers['x-request-id']).toBeTruthy();
  });

  it('reports 503 when the database is unreachable', async () => {
    pingDatabase.mockRejectedValue(new Error('connection refused'));

    const response = await request(server).get('/api/health');

    expect(response.status).toBe(503);
    expect(response.body.status).toBe('degraded');
    expect(response.body.checks.database.status).toBe('degraded');
  });

  it('withholds the driver message from an anonymous caller', async () => {
    pingDatabase.mockRejectedValue(
      new Error('getaddrinfo ENOTFOUND db.internal: password authentication failed'),
    );

    const response = await request(server).get('/api/health');

    expect(response.status).toBe(503);
    expect(JSON.stringify(response.body)).not.toContain('db.internal');
    expect(response.body.checks.database.message).toBe('Database unreachable');
  });
});

describe('GET /api/health/live', () => {
  beforeEach(() => {
    pingDatabase.mockReset();
  });

  it('answers 200 without asking the database, even when it is down', async () => {
    pingDatabase.mockRejectedValue(new Error('connection refused'));

    const response = await request(server).get('/api/health/live');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(pingDatabase).not.toHaveBeenCalled();
  });
});

describe('unknown routes', () => {
  it('returns the shared error shape', async () => {
    const response = await request(server).get('/api/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(response.body.error.requestId).toBeTruthy();
  });
});
