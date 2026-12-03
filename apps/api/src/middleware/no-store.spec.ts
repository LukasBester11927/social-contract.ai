import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { closeTestServer, testServer } from '../test-server';

// None of these gets as far as a query: they are refused for want of a token,
// or need no row at all.
const server = await testServer(createApp());

afterAll(() => closeTestServer(server));

describe('noStore', () => {
  it('marks auth answers as never to be stored, refusals included', async () => {
    const logout = await request(server).post('/api/auth/logout');
    const me = await request(server).get('/api/auth/me');

    expect(logout.status).toBe(204);
    expect(logout.headers['cache-control']).toBe('no-store');
    // Set before the route runs, so the error handler's 401 carries it too.
    expect(me.status).toBe(401);
    expect(me.headers['cache-control']).toBe('no-store');
  });

  it.each(['/api/profile/me', '/api/admin/users'])(
    'marks %s as never to be stored',
    async (path) => {
      const res = await request(server).get(path);

      expect(res.headers['cache-control']).toBe('no-store');
    },
  );

  it('leaves the public routes to say for themselves', async () => {
    const res = await request(server).get('/api/config');

    expect(res.headers['cache-control']).toBe('public, max-age=300');
  });
});
