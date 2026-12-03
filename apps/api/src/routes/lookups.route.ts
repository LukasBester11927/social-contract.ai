import type { LookupsResponse } from '@social-contracts/shared/api-types';
import { Router } from 'express';
import { getLookups } from '../lookups/lookups.service';

/** Reference data. Mounted bare, so this router owns `GET /api/lookups`. */
export const lookupsRouter: Router = Router();

/**
 * Public. Nothing here is user-specific, so no `requireAuth` and no
 * `optionalAuth`: an anonymous visitor and an admin get the same bytes.
 *
 * Five minutes of caching is a deliberate compromise. This data changes when
 * an admin edits reference tables or publishes a period, which is rare, and
 * being five minutes stale on a dropdown label costs nothing. Express sets an
 * ETag on the JSON body, so a client that revalidates gets a 304 back and
 * not the whole payload again.
 */
lookupsRouter.get('/lookups', async (_req, res) => {
  const body: LookupsResponse = await getLookups();

  res.set('Cache-Control', 'public, max-age=300');
  res.status(200).json(body);
});
