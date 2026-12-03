import type { ProvinceStatsResponse } from '@social-contracts/shared/api-types';
import { Router } from 'express';
import { provinceStatsQuerySchema } from '../provinces/provinces.schemas';
import { getProvinceStats } from '../provinces/provinces.service';

/** Mounted at `/provinces`, so this router owns `GET /api/provinces/*`. */
export const provincesRouter: Router = Router();

/**
 * Public, and the most cacheable endpoint in the API after `lookups`. Nine
 * rows that only change when a reporting period is published, and identical
 * for every caller.
 */
provincesRouter.get('/stats', async (req, res) => {
  const { year } = provinceStatsQuerySchema.parse(req.query);
  const body: ProvinceStatsResponse = await getProvinceStats(year);

  res.set('Cache-Control', 'public, max-age=300');
  res.status(200).json(body);
});
