import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const getMunicipalityStats = vi.hoisted(() => vi.fn());
const findPublishedCodeBySlug = vi.hoisted(() => vi.fn());
vi.mock('../municipalities/municipalities.service', () => ({
  findPublishedCodeBySlug,
  getMunicipalityStats,
  listMunicipalities: vi.fn(),
  listMunicipalityOptions: vi.fn(),
}));
vi.mock('../db/client', () => ({ pingDatabase: vi.fn() }));

// Imported after the mocks so the route picks up the stubbed service.
const { createApp } = await import('../app');
const { closeTestServer, testServer } = await import('../test-server');
const app = createApp();
const server = await testServer(app);

afterAll(() => closeTestServer(server));

describe('GET /api/municipalities/:code/stats', () => {
  beforeEach(() => {
    getMunicipalityStats.mockReset();
    getMunicipalityStats.mockResolvedValue({ access: 'preview' });
  });

  it('passes the period through, and nothing about the chart', async () => {
    // The chart decides months or years from the data now, so the old
    // `trend` parameters are dropped rather than refused.
    const response = await request(server).get(
      '/api/municipalities/wc015/stats?year=2024-07-01 to 2025-06-30&trend=monthly&trendYear=2025',
    );

    expect(response.status).toBe(200);
    expect(getMunicipalityStats).toHaveBeenCalledWith(
      'WC015',
      // A whole label, 24 characters, which a 20-character cap used to refuse.
      { year: '2024-07-01 to 2025-06-30' },
      'preview',
    );
  });

  it('refuses a window that ends before it starts', async () => {
    const response = await request(server).get(
      '/api/municipalities/WC015/stats?from=2026-09&to=2026-08',
    );

    expect(response.status).toBe(422);
    expect(response.body.error.details.to).toBeDefined();
    expect(getMunicipalityStats).not.toHaveBeenCalled();
  });

  it('refuses half a window', async () => {
    const response = await request(server).get(
      '/api/municipalities/WC015/stats?from=2026-09',
    );

    expect(response.status).toBe(422);
    expect(getMunicipalityStats).not.toHaveBeenCalled();
  });
});

describe('GET /api/municipalities/by-slug/:slug/stats', () => {
  beforeEach(() => {
    getMunicipalityStats.mockReset();
    findPublishedCodeBySlug.mockReset();
    getMunicipalityStats.mockResolvedValue({ access: 'preview' });
    findPublishedCodeBySlug.mockResolvedValue('WC015');
  });

  it('serves the preview for the code behind the slug', async () => {
    const response = await request(server).get(
      '/api/municipalities/by-slug/swartland/stats',
    );

    expect(response.status).toBe(200);
    expect(findPublishedCodeBySlug).toHaveBeenCalledWith('swartland');
    expect(getMunicipalityStats).toHaveBeenCalledWith('WC015', {}, 'preview');
  });

  it('serves the preview even to a caller sending a token', async () => {
    // The route never reads a session, so a bearer header cannot widen it.
    const response = await request(server)
      .get('/api/municipalities/by-slug/swartland/stats')
      .set('Authorization', 'Bearer anything');

    expect(response.status).toBe(200);
    expect(getMunicipalityStats).toHaveBeenCalledWith('WC015', {}, 'preview');
  });

  it('refuses something that could never be a slug', async () => {
    const response = await request(server).get(
      '/api/municipalities/by-slug/Not_A_Slug/stats',
    );

    expect(response.status).toBe(422);
    expect(findPublishedCodeBySlug).not.toHaveBeenCalled();
  });
});
