import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { closeTestServer, testServer } from '../test-server';
import { acceptedRequestId } from './request-logger';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// The liveness route touches nothing, so no database is needed.
const server = await testServer(createApp());

afterAll(() => closeTestServer(server));

describe('acceptedRequestId', () => {
  it.each([
    '6dad248c-5067-42c2-9032-225addd326f9',
    '01J9ZX7K3Q4R5S6T7V8W9X0Y1Z',
    'trace.span:42',
  ])('keeps %s', (id) => {
    expect(acceptedRequestId(id)).toBe(id);
  });

  it('reads the first of a repeated header', () => {
    expect(acceptedRequestId(['first', 'second'])).toBe('first');
  });

  it.each([
    ['nothing', undefined],
    ['an empty value', ''],
    ['spaces', 'two words'],
    ['markup', '<script>alert(1)</script>'],
    ['quotes and commas', 'abc","level":50,"msg":"admin password changed'],
    ['an oversized value', 'a'.repeat(129)],
  ])('replaces %s', (_label, id) => {
    expect(acceptedRequestId(id)).toBeUndefined();
  });
});

describe('the x-request-id response header', () => {
  it('echoes an id from upstream that looks like one', async () => {
    const res = await request(server)
      .get('/api/health/live')
      .set('x-request-id', 'trace-1');

    expect(res.headers['x-request-id']).toBe('trace-1');
  });

  it('generates a fresh one in place of anything else', async () => {
    const res = await request(server)
      .get('/api/health/live')
      .set('x-request-id', 'x'.repeat(500));

    expect(res.headers['x-request-id']).toMatch(UUID);
  });
});
