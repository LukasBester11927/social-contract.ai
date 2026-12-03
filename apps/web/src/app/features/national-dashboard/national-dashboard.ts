import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ComingSoon } from '../dashboard/coming-soon/coming-soon';

/**
 * `/national-dashboard`: a landing spot for the sidebar's own "National
 * Dashboard" link, one of the three tiers ("municipal, provincial and
 * national dashboards") the product line already names elsewhere in the app.
 * Not built yet, so this is a placeholder rather than a dead link.
 *
 * A child of `DashboardLayout`, so it renders inside the same sidenav as
 * `Dashboard`, `DashboardSelect` and `PhaseTwoComingSoon` rather than a page
 * bolted on beside it.
 */
@Component({
  selector: 'sc-national-dashboard',
  imports: [ComingSoon],
  templateUrl: './national-dashboard.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NationalDashboard {}
