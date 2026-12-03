import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ComingSoon } from '../dashboard/coming-soon/coming-soon';

/**
 * `/provincial-dashboard`: a landing spot for the sidebar's own "Provincial
 * Dashboards" group, one entry per province, all pointing here for now.
 * There is no per-province dashboard page yet, only the summary the
 * sidebar's own list already shows, so this is a placeholder rather than a
 * dead link.
 *
 * A child of `DashboardLayout`, so it renders inside the same sidenav as
 * `Dashboard`, `DashboardSelect`, `PhaseTwoComingSoon` and
 * `NationalDashboard` rather than a page bolted on beside it.
 */
@Component({
  selector: 'sc-provincial-dashboard',
  imports: [ComingSoon],
  templateUrl: './provincial-dashboard.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProvincialDashboard {}
