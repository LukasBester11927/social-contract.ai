import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { closeTestServer, testServer } from '../test-server';

// Every request here fails in the body parser, before any route or query
// runs, so no database is needed.
const server = await testServer(createApp());

afterAll(() => closeTestServer(server));

function post(contentType: string, body: string) {
  return request(server)
    .post('/api/auth/login')
    .set('Content-Type', contentType)
    .send(body);
}

describe('error handler: bodies the parser could not read', () => {
  it('answers malformed JSON with a 400 rather than a 500', async () => {
    const res = await post('application/json', '{"email": ');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
    expect(res.body.error.message).toBe('The request body is not valid JSON');
    expect(res.body.error.requestId).toBeTruthy();
  });

  it('answers a body over the 1mb limit with a 413', async () => {
    const res = await post(
      'application/json',
      JSON.stringify({ email: 'x'.repeat(1024 * 1024) }),
    );

    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('answers a charset it does not read with a 415', async () => {
    const res = await post('application/json; charset=iso-8859-1', '{}');

    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });
});
