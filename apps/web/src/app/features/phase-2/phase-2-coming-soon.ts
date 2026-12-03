import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ComingSoon } from '../dashboard/coming-soon/coming-soon';

/**
 * `/phase-2` for a signed-in account, inside the dashboard shell.
 *
 * The public `PhaseTwo` page cannot serve them: `guestGuard` turns a finished
 * account away from the marketing site, so a link to `/phase-2` from inside
 * the portal would bounce straight back to the dashboard. The private shell
 * claims the path first and renders this instead, beside the same sidenav as
 * `Dashboard` and `DashboardSelect`.
 *
 * It took over from the Foundry placeholder, which stood here for a product
 * line that has since been folded into Phase 2.
 */
@Component({
  selector: 'sc-phase-2-coming-soon',
  imports: [ComingSoon],
  templateUrl: './phase-2-coming-soon.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PhaseTwoComingSoon {}
