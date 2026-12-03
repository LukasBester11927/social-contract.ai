import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LEGAL_LINKS } from '../nav-links';

/**
 * The private area's footer: the legal pages and a copyright line.
 *
 * The one route out of the dashboard that survives `guestGuard`, and the
 * reason it exists. Terms, privacy and cookies have to stay reachable from
 * inside a session, and with the marketing footer gone there was nowhere
 * left to reach them from.
 *
 * Deliberately not `SiteFooter`. That one is three columns of marketing
 * navigation to pages a signed-in visitor is now redirected away from, so
 * reusing it would put a dozen links in front of them that all bounce
 * straight back to the dashboard.
 */
@Component({
  selector: 'sc-dashboard-footer',
  imports: [RouterLink],
  templateUrl: './dashboard-footer.html',
  styleUrl: './dashboard-footer.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardFooter {
  protected readonly links = LEGAL_LINKS;
  protected readonly currentYear = new Date().getFullYear();
}
