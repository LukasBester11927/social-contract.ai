import { Type } from '@angular/core';
import type { PillarScore } from '@social-contracts/shared/api-types';

export interface DashboardTab {
  /** Relative to `/dashboard/:code`; the empty path is the overview. */
  readonly path: string;
  readonly label: string;
  /**
   * The `pillar.code` a pillar tab shows, handed to `DashboardPillar` through
   * route `data`. Absent on the overview.
   */
  readonly pillarCode?: string;
  readonly loadComponent: () => Promise<Type<unknown>>;
}

const loadPillar = () =>
  import('./pillar/dashboard-pillar').then((m) => m.DashboardPillar);

/**
 * The municipality dashboard's tabs, in the order the tab bar draws them.
 *
 * `app.routes.ts` builds the children of `:code` from this list and
 * `Dashboard` builds its tab bar from it, so a tab cannot appear in the bar
 * without a route behind it, or the other way round. The loaders stay dynamic
 * imports, so listing a tab here costs a signed-out visitor nothing.
 *
 * The labels are the tab bar's and not always the pillar's own name: the
 * `procurement_scm` pillar is "Procurement & Supply Chain Management" in the
 * register and "Procurement & SCM" here, which is what fits in a tab.
 */
export const DASHBOARD_TABS: readonly DashboardTab[] = [
  {
    path: '',
    label: 'Dashboard',
    loadComponent: () =>
      import('./overview/dashboard-overview').then((m) => m.DashboardOverview),
  },
  {
    path: 'audit-outcomes',
    label: 'Audit Outcomes',
    pillarCode: 'audit_outcomes',
    loadComponent: loadPillar,
  },
  {
    path: 'procurement-scm',
    label: 'Procurement & SCM',
    pillarCode: 'procurement_scm',
    loadComponent: loadPillar,
  },
  {
    path: 'financial-management',
    label: 'Financial Management',
    pillarCode: 'financial_management',
    loadComponent: loadPillar,
  },
  {
    path: 'administrative-capacity',
    label: 'Administrative Capacity',
    pillarCode: 'administrative_capacity',
    loadComponent: loadPillar,
  },
  {
    path: 'transparency-accountability',
    label: 'Transparency & Accountability',
    pillarCode: 'transparency_accountability',
    loadComponent: loadPillar,
  },
  {
    path: 'service-delivery',
    label: 'Service Delivery',
    pillarCode: 'service_delivery',
    loadComponent: loadPillar,
  },
  {
    path: 'economic-competitiveness',
    label: 'Economic Competitiveness',
    pillarCode: 'economic_competitiveness',
    loadComponent: loadPillar,
  },
  {
    path: 'livability-equity',
    label: 'Livability & Equity',
    pillarCode: 'spatial_equity',
    loadComponent: loadPillar,
  },
  // Takes nothing from `:code`: the author picks the municipality their
  // feedback is about, which need not be the one they are looking at.
  {
    path: 'feedback',
    label: 'Citizen feedback',
    loadComponent: () =>
      import('./feedback-tab/feedback-tab').then((m) => m.DashboardFeedbackTab),
  },
];

/**
 * The pillars as the tab bar shows them: in its order and under its labels.
 *
 * The register's names are not always the tab bar's: `procurement_scm` is
 * "Procurement & Supply Chain Management" there and "Procurement & SCM" here.
 * Nor is the response's order, which is whatever the import set. Listing the
 * overview's pillars that way gives a column of names that does not match the
 * row of tabs above it, so a reader cannot find the tab a bar is about.
 *
 * @returns Pillars with no tab of their own after the rest, in the order they
 *   came and under their own name, so a ninth pillar added before its tab is
 *   still shown.
 */
export function inTabOrder(
  pillars: readonly PillarScore[],
): { entry: PillarScore; label: string }[] {
  const tabbed = DASHBOARD_TABS.flatMap((tab) => {
    const entry = pillars.find((p) => p.pillar.code === tab.pillarCode);
    return entry ? [{ entry, label: tab.label }] : [];
  });
  const untabbed = pillars
    .filter((p) => !DASHBOARD_TABS.some((tab) => tab.pillarCode === p.pillar.code))
    .map((entry) => ({ entry, label: entry.pillar.name }));
  return [...tabbed, ...untabbed];
}
