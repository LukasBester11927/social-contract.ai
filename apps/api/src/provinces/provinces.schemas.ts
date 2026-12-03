import { z } from 'zod';
import { periodLabel } from '../validation/period-label';

/**
 * Query parameters for `GET /api/provinces/stats`.
 *
 * `year` is a `reporting_period.label` such as `2024/25`. Omitting it
 * selects the latest published period.
 */
export const provinceStatsQuerySchema = z.object({
  year: periodLabel.optional(),
});

export type ProvinceStatsQueryInput = z.infer<typeof provinceStatsQuerySchema>;
