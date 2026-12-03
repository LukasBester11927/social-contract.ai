import { z } from 'zod';
import { periodLabel } from '../validation/period-label';

export const awardsQuerySchema = z.object({
  year: periodLabel.optional(),
});

export type AwardsQueryInput = z.infer<typeof awardsQuerySchema>;
