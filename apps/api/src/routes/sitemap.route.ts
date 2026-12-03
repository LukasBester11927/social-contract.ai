import { Router } from 'express';
import { env } from '../config/env';
import { listSitemapEntries, renderSitemap } from '../sitemap/sitemap.service';

/** Mounted bare, so this router owns `GET /api/sitemap.xml`. */
export const sitemapRouter: Router = Router();

/**
 * Public, and the same for everybody. An hour of caching, since crawlers
 * fetch it rarely and a municipality published a little late in it costs
 * nothing.
 */
sitemapRouter.get('/sitemap.xml', async (_req, res) => {
  const xml = renderSitemap(env().WEB_APP_URL, await listSitemapEntries());

  res.set('Cache-Control', 'public, max-age=3600');
  res.type('application/xml').status(200).send(xml);
});
