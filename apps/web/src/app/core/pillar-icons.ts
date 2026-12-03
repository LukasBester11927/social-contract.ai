/**
 * A Material Icons ligature per pillar, by `pillar.code`.
 *
 * Kept in the web app because `pillar.icon_key` is empty in the data, and in
 * one place because both the SCI walkthrough and the pillar guide draw the
 * same glyph beside the same pillar.
 */
const PILLAR_ICONS: Readonly<Record<string, string>> = {
  financial_management: 'payments',
  audit_outcomes: 'search',
  procurement_scm: 'shopping_cart',
  service_delivery: 'water_drop',
  administrative_capacity: 'account_balance',
  transparency_accountability: 'visibility',
  economic_competitiveness: 'trending_up',
  spatial_equity: 'home',
};

/**
 * The icon for a pillar.
 *
 * @returns `insights` for a code with no entry, so a pillar added to the
 *   register later still gets a glyph rather than an empty box.
 */
export function pillarIcon(code: string): string {
  return PILLAR_ICONS[code] ?? 'insights';
}
