import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@social-contracts/shared/api-types';
import { z } from 'zod';
import { periodLabel } from '../validation/period-label';

/**
 * Query strings arrive as strings, always. Everything numeric is coerced, and
 * every list parameter is a comma separated string rather than repeated keys,
 * because that is what the Figma URLs use and it keeps links short.
 */
const csv = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.string()).min(1, 'Provide at least one value'));

/**
 * The orders a caller may ask a list of municipalities for.
 *
 * Its own export because two endpoints take it: the public register here, and
 * the dashboard's own list in `profile.schemas.ts`. `ordering()` in
 * `municipalities.service.ts` switches on exactly these values, so a sixth
 * option added to one schema and not the other is a 422 on one route and a
 * silent fall through to `name_asc` on the other.
 */
export const municipalitySortSchema = z.enum([
  'name_asc',
  'name_desc',
  'score_desc',
  'score_asc',
  'rank',
]);

/**
 * Query parameters for `GET /api/municipalities`.
 *
 * Every field is optional to the caller. `sort`, `page` and `pageSize`
 * carry defaults, so the parsed result always has them and the service never
 * needs a fallback.
 */
export const municipalityListSchema = z.object({
  // Two characters minimum. A single letter matches most of the register and
  // makes the trigram index useless, so it is not worth serving.
  search: z.string().trim().min(2).max(100).optional(),
  type: csv.optional(),
  province: csv.optional(),
  band: csv.optional(),
  year: periodLabel.optional(),
  sort: municipalitySortSchema.default('name_asc'),
  codes: csv.optional(),
  page: z.coerce.number().int().min(1).default(1),
  // Capped so a crafted URL cannot ask for the whole register in one response.
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
});

/**
 * `code` is a demarcation code such as CPT or EC108. Constrained rather than
 * left as a free string so a junk path segment is a 422 from the schema
 * instead of a wasted query.
 */
export const municipalityCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(10)
    .regex(/^[A-Za-z0-9]+$/, 'Not a valid demarcation code')
    .transform((value) => value.toUpperCase()),
});

/**
 * `slug` is a municipality's public profile path, such as `city-of-cape-town`.
 *
 * Held to the shape `slugify` writes, so a path segment that could never be a
 * slug is a 422 rather than a query for it.
 */
export const municipalitySlugSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1)
    .max(150)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Not a valid municipality slug'),
});

/**
 * Query parameters shared by the two per-municipality read endpoints.
 *
 * `year` is a `reporting_period.label`, `2024-07-01 to 2025-06-30`. Omitting
 * it selects the newest period the municipality has data in.
 */
export const statsQuerySchema = z.object({
  year: periodLabel.optional(),
});

/** A calendar month, `2026-09`. */
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');

/**
 * Query parameters for `GET /api/municipalities/:code/stats`.
 *
 * `from` and `to` are the dashboard's window, both months inclusive: the
 * page reports on the newest period that falls inside them and the chart
 * draws the ones that do, see `withinWindow`. They come as a pair, `to` not
 * before `from`. `year` still names one period exactly and wins over a
 * window, for the callers that predate it.
 *
 * The chart used to take `trend=monthly&trendYear=2025`; whether it is months
 * or years now follows from the data, see `loadTrend`. An old client still
 * sending them is not refused: Zod strips the keys it does not name.
 */
export const municipalityStatsQuerySchema = statsQuerySchema
  .extend({ from: month.optional(), to: month.optional() })
  .superRefine((value, ctx) => {
    if (Boolean(value.from) !== Boolean(value.to)) {
      ctx.addIssue({
        code: 'custom',
        path: [value.from ? 'to' : 'from'],
        message: 'Give both months, or neither',
      });
    } else if (value.from && value.to && value.to < value.from) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'The last month cannot be before the first',
      });
    }
  });

export type MunicipalityCodeInput = z.infer<typeof municipalityCodeSchema>;
export type StatsQueryInput = z.infer<typeof statsQuerySchema>;
export type MunicipalityStatsQueryInput = z.infer<typeof municipalityStatsQuerySchema>;

export type MunicipalityListInput = z.infer<typeof municipalityListSchema>;

/**
 * `metricKey` is a `metric_definition.code`, for example
 * `water_service_reliability`. Codes are lower snake case in the catalogue,
 * so the value is lower-cased here for the same reason `code` is upper-cased:
 * the URL should not be case sensitive.
 */
export const metricParamsSchema = municipalityCodeSchema.extend({
  metricKey: z
    .string()
    .trim()
    .min(2)
    // 160, matching `metric_definition.code`. An SCI workbook metric is keyed
    // by its pillar and its heading, and those run long: a shorter cap here
    // would 400 on a key the catalogue holds perfectly well.
    .max(160)
    .regex(/^[A-Za-z0-9_.-]+$/, 'Not a valid metric key')
    .transform((value) => value.toLowerCase()),
});

export type MetricParamsInput = z.infer<typeof metricParamsSchema>;

/**
 * Query parameters for the map.
 *
 * No paging. A map missing 200 of its 257 pins is not a map, so this endpoint
 * always returns the full set for whatever filters it is given.
 */
export const geoQuerySchema = z.object({
  year: periodLabel.optional(),
  province: csv.optional(),
  type: csv.optional(),
});

export type GeoQueryInput = z.infer<typeof geoQuerySchema>;
