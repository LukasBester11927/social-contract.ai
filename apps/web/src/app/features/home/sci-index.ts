/**
 * Static content for the "Understand the Social Contract Index" section.
 *
 * The metric names are the ten the design names, and they are here rather than
 * fetched because `docs/api-endpoint-plan.md` concluded the explainer is fixed
 * marketing copy, not data: "Understand our metrics is not a page but a
 * four-step explainer modal with fixed copy. Static front-end content covers
 * it."
 *
 * Worth knowing before editing: these ten are not the pillars the scoring
 * model actually uses. `apps/api/src/db/seed/data/workbooks.ts` carries eight
 * weighted pillars (Financial Management, Audit Outcomes, Procurement and SCM,
 * Service Delivery and Infrastructure, Administrative Capacity, Transparency
 * and Accountability, Economic Competitiveness, Spatial Equity), and the plan
 * records that the prototype's "ten equally weighted metrics out of 100" claim
 * is wrong on both counts. The copy below therefore avoids saying "equally";
 * the list of names still follows the design, and is the thing to change if
 * the section should mirror the real pillars instead.
 */

export interface SciMetric {
  readonly label: string;
  /** Material Icons ligature. */
  readonly icon: string;
}
