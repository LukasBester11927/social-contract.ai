import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const listSitemapEntries = vi.hoisted(() => vi.fn());
vi.mock('../sitemap/sitemap.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../sitemap/sitemap.service')>()),
  listSitemapEntries,
}));
vi.mock('../db/client', () => ({ pingDatabase: vi.fn() }));

// Imported after the mocks so the route picks up the stubbed query.
const { createApp } = await import('../app');
const { env } = await import('../config/env');
const { renderSitemap } = await import('../sitemap/sitemap.service');
const { closeTestServer, testServer } = await import('../test-server');
const server = await testServer(createApp());

afterAll(() => closeTestServer(server));

describe('GET /api/sitemap.xml', () => {
  beforeEach(() => {
    listSitemapEntries.mockReset();
  });

  it('lists every entry against the web app origin, not the API host', async () => {
    listSitemapEntries.mockResolvedValue([
      { path: '/', lastModified: null },
      { path: '/explore/buffalo-city', lastModified: new Date('2026-03-04T10:00:00Z') },
    ]);

    const response = await request(server).get('/api/sitemap.xml');
    const origin = env().WEB_APP_URL.replace(/\/+$/, '');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/^application\/xml/);
    expect(response.text).toContain(`<url><loc>${origin}/</loc></url>`);
    expect(response.text).toContain(
      `<url><loc>${origin}/explore/buffalo-city</loc><lastmod>2026-03-04</lastmod></url>`,
    );
  });
});

describe('renderSitemap', () => {
  it('escapes what would break the XML and drops a trailing slash on the origin', () => {
    const xml = renderSitemap('https://example.org/', [
      { path: '/explore/a&b', lastModified: null },
    ]);

    expect(xml).toContain('<loc>https://example.org/explore/a&amp;b</loc>');
  });

  it('is a well-formed urlset with nothing in it', () => {
    expect(renderSitemap('https://example.org', [])).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        '</urlset>\n',
    );
  });
});
