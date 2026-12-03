import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { env } from '../config/env';
import { closeTestServer, testServer } from '../test-server';

// A logout with no cookie, and a login whose body is never read, both answer
// before any query runs, so no database is needed here.
const server = await testServer(createApp());

afterAll(() => closeTestServer(server));

const webApp = env().CORS_ORIGINS[0];

function logout(origin?: string) {
  const call = request(server).post('/api/auth/logout');

  return origin === undefined ? call : call.set('Origin', origin);
}

describe('requireAllowedOrigin on the auth routes', () => {
  it('lets the web app through', async () => {
    expect((await logout(webApp)).status).toBe(204);
  });

  it('lets a client with no Origin through, as Bruno and curl send none', async () => {
    expect((await logout()).status).toBe(204);
  });

  // The second is the case SameSite=Lax cannot catch: a sibling app on the
  // same registrable domain counts as the same site and gets the cookie sent.
  it.each(['https://evil.example', 'https://another-app.aws.mnrtesting.co.za', 'null'])(
    'refuses a POST from %s',
    async (origin) => {
      const res = await logout(origin);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    },
  );

  it('leaves reads alone', async () => {
    const res = await request(server)
      .get('/api/auth/me')
      .set('Origin', 'https://evil.example');

    // Refused for having no token, not for where it came from.
    expect(res.status).toBe(401);
  });
});

describe('form posts', () => {
  it('are never read, so a cross-site form cannot sign a browser in', async () => {
    const res = await request(server)
      .post('/api/auth/login')
      .type('form')
      .send({ email: 'someone@example.com', password: 'a-sufficiently-long-password' });

    // With a urlencoded parser this reached the login itself.
    expect(res.status).toBe(422);
  });
});
