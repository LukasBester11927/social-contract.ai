import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const getLookups = vi.hoisted(() => vi.fn());
vi.mock('../lookups/lookups.service', () => ({ getLookups }));
vi.mock('../db/client', () => ({ pingDatabase: vi.fn() }));

// Imported after the mocks so the route picks up the stubbed service.
const { createApp } = await import('../app');
const { closeTestServer, testServer } = await import('../test-server');
const app = createApp();
const server = await testServer(app);

afterAll(() => closeTestServer(server));

const empty = {
  provinces: [],
  municipalityTypes: [],
  scoreBands: [],
  reportingPeriods: [],
  pillars: [],
  metricDefinitions: [],
};

describe('GET /api/lookups', () => {
  beforeEach(() => {
    getLookups.mockReset();
  });

  it('returns every list without authentication', async () => {
    getLookups.mockResolvedValue({
      ...empty,
      provinces: [
        {
          id: 'e6b1',
          code: 'ZA-EC',
          abbreviation: 'EC',
          name: 'Eastern Cape',
          slug: 'eastern-cape',
        },
      ],
      scoreBands: [
        {
          id: 'b1',
          code: 'strong',
          name: 'Strong',
          description: null,
          minScore: 7.5,
          maxScore: 10,
          colourToken: 'green',
        },
      ],
    });

    const response = await request(server).get('/api/lookups');

    expect(response.status).toBe(200);
    expect(response.body.provinces).toHaveLength(1);
    expect(Object.keys(response.body)).toEqual(Object.keys(empty));
  });

  it('sends score band bounds as numbers, not numeric strings', async () => {
    getLookups.mockResolvedValue({
      ...empty,
      scoreBands: [
        {
          id: 'b1',
          code: 'strong',
          name: 'Strong',
          description: null,
          minScore: 7.5,
          maxScore: 10,
          colourToken: 'green',
        },
      ],
    });

    const response = await request(server).get('/api/lookups');

    expect(typeof response.body.scoreBands[0].minScore).toBe('number');
  });

  it('is cacheable', async () => {
    getLookups.mockResolvedValue(empty);

    const response = await request(server).get('/api/lookups');

    expect(response.headers['cache-control']).toBe('public, max-age=300');
  });

  it('hands database failures to the error middleware', async () => {
    getLookups.mockRejectedValue(new Error('connection refused'));

    const response = await request(server).get('/api/lookups');

    expect(response.status).toBe(500);
    expect(response.body.error.requestId).toBeTruthy();
  });
});
