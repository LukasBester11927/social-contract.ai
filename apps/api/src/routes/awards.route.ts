import type { AwardsResponse } from '@social-contracts/shared/api-types';
import { Router } from 'express';
import { awardsQuerySchema } from '../awards/awards.schemas';
import { getAwards } from '../awards/awards.service';

/** Mounted at `/awards`. */
export const awardsRouter: Router = Router();

/**
 * Public. Awards change only when a period is published, so this is cached as
 * long as the province stats it sits beside.
 */
awardsRouter.get('/', async (req, res) => {
  const { year } = awardsQuerySchema.parse(req.query);
  const body: AwardsResponse = await getAwards(year);

  res.set('Cache-Control', 'public, max-age=300');
  res.status(200).json(body);
});
