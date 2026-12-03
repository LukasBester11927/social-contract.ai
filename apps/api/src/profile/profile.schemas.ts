import {
  AUDIENCES,
  DATA_USES,
  DISCOVERY_SOURCES,
  INDUSTRIES,
  MAX_PAGE_SIZE,
  PRIMARY_ROLES,
} from '@social-contracts/shared/api-types';
import { z } from 'zod';
import { periodLabel } from '../validation/period-label';
import {
  municipalityListSchema,
  municipalitySortSchema,
} from '../municipalities/municipalities.schemas';

/**
 * The onboarding form, validated against the same lists the dropdowns are
 * built from.
 *
 * `z.enum` over the shared constants rather than a free string: this is the
 * only place an unknown value is stopped, because `user_profile` deliberately
 * has no check constraint. A visitor cannot reach these errors through the
 * form, which offers exactly these options, so the messages are written for
 * whoever is calling the API directly.
 */
export const userProfileSchema = z.object({
  audience: z.enum(AUDIENCES, { message: 'Choose who you are' }),
  industry: z.enum(INDUSTRIES, { message: 'Choose an industry or sector' }),
  primaryRole: z.enum(PRIMARY_ROLES, { message: 'Choose a primary role' }),
  dataUse: z.enum(DATA_USES, { message: 'Choose what you will use the data for' }),
  discoverySource: z.enum(DISCOVERY_SOURCES, {
    message: 'Choose how you found us',
  }),
});

export type UserProfileInput = z.infer<typeof userProfileSchema>;

/**
 * Query parameters for `GET /api/profile/municipalities`.
 *
 * `year` is a `reporting_period.label` such as `2024/25`, matching the stats
 * endpoint so that the switcher's badges and the dashboard behind them can be
 * asked for the same period. Omitting it selects the latest published one.
 *
 * Two callers with different needs share this route, which is why `page` and
 * `pageSize` have no defaults. The dashboard's picker asks for one ranked page
 * at a time; the sidenav's "Municipal Dashboards" group sends neither and gets
 * the register whole, because a nav rail that stops at row 25 hides four
 * fifths of the country. Absence is therefore the signal, and a default here
 * would quietly truncate the rail.
 *
 * `pageSize` is still capped at `MAX_PAGE_SIZE`. That is not what keeps the
 * register out of one response, since sending nothing already asks for it: it
 * is so a caller that has opted into paging cannot then ask for a page of
 * 100000 rows.
 *
 * `search`, `type`, `province` and `band` are the picker's filter row, and
 * are picked off `municipalityListSchema` rather than restated. The rows come
 * out of the same `filters()` either way, so a second copy here could only
 * drift into accepting a one-letter search that the public register refuses
 * with a 422, or the other way round. `codes` is left behind: it exists for
 * Recently viewed on the public site and has no caller here.
 */
export const dashboardMunicipalitiesSchema = municipalityListSchema
  .pick({ search: true, type: true, province: true, band: true })
  .extend({
    year: periodLabel.optional(),
    sort: municipalitySortSchema.default('name_asc'),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
  });

export type DashboardMunicipalitiesInput = z.infer<
  typeof dashboardMunicipalitiesSchema
>;
