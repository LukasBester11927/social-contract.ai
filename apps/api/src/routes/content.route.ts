import type { ContentPageResponse } from '@social-contracts/shared/api-types';
import { Router } from 'express';
import { contentPageParamsSchema } from '../content/content.schemas';
import { getPage } from '../content/content.service';

/** Mounted at `/content`. */
export const contentRouter: Router = Router();

/**
 * Editorial pages, public and unauthenticated.
 *
 * Ten minutes of caching, the longest in the API. This is copy an admin edits
 * occasionally, and it is what every visitor loads first. Express sets an
 * ETag on the body, so a revalidating client gets a 304 back and not the
 * whole page again.
 */
contentRouter.get('/pages/:slug', async (req, res) => {
  const { slug } = contentPageParamsSchema.parse(req.params);
  const body: ContentPageResponse = await getPage(slug);

  res.set('Cache-Control', 'public, max-age=600');
  res.status(200).json(body);
});
