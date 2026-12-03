import { z } from 'zod';

/**
 * A `year` parameter: a reporting period's label, `2024-07-01 to 2025-06-30`.
 *
 * One schema for every route that takes one, sized to the 40 characters of
 * `reporting_period.label`. Seven routes each used to cap it at 20, which was
 * the length of the old `2024/25` names; once labels became the two dates,
 * every period was 24 characters and every one of those routes refused it
 * as "Too big", the dashboard's period selector first among them.
 */
export const periodLabel = z.string().trim().min(1).max(40);
