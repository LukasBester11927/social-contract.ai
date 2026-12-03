import { Router } from 'express';
import { noStore } from '../middleware/no-store';
import { adminRouter } from './admin.route';
import { authRouter } from './auth.route';
import { awardsRouter } from './awards.route';
import { configRouter } from './config.route';
import { contactRouter } from './contact.route';
import { contentRouter } from './content.route';
import { healthRouter } from './health.route';
import { lookupsRouter } from './lookups.route';
import { municipalitiesRouter } from './municipalities.route';
import { profileRouter } from './profile.route';
import { provincesRouter } from './provinces.route';
import { publicationsRouter } from './publications.route';
import { sitemapRouter } from './sitemap.route';

/**
 * Every route lives under `API_PREFIX`. Add feature routers here as they land:
 *   router.use('/municipalities', requireAuth, municipalitiesRouter);
 */
export function createApiRouter(): Router {
  const router = Router();
  router.use(['/auth', '/profile', '/admin'], noStore);
  router.use(healthRouter);
  router.use(lookupsRouter);
  router.use(configRouter);
  router.use(sitemapRouter);
  router.use('/municipalities', municipalitiesRouter);
  router.use('/provinces', provincesRouter);
  router.use('/contact-enquiries', contactRouter);
  router.use('/content', contentRouter);
  router.use('/publications', publicationsRouter);
  router.use('/awards', awardsRouter);
  router.use('/admin', adminRouter);
  router.use('/auth', authRouter);
  router.use('/profile', profileRouter);
  return router;
}
