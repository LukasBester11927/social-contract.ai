/**
 * One row in the sidenav's "Provincial Dashboards" or "Municipal Dashboards"
 * group.
 *
 * `path` is null for a row with nowhere to go yet: every province is one,
 * because the summary in this list is all there is, and a click would
 * land on a page that does not exist. `DashboardSidebar` renders those as a
 * disabled-looking button with a "coming soon" tooltip instead of a link.
 */
export interface SidebarNavChild {
  readonly label: string;
  readonly score: number | null;
  readonly path: string | null;
  readonly active?: boolean;
}
