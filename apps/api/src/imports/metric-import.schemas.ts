import { z } from 'zod';
import { periodRange } from '../validation/form-fields';

/**
 * The form fields sent alongside the file: the first and last day the
 * readings cover.
 *
 * Required rather than defaulting to the latest published period. An import
 * writes, and writing readings into whichever period happened to be newest is
 * the kind of default that is only noticed months later.
 */
export const metricImportBodySchema = periodRange;

export type MetricImportBodyInput = z.infer<typeof metricImportBodySchema>;
