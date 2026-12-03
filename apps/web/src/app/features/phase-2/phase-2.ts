import { ChangeDetectionStrategy, Component } from '@angular/core';
import { QuickLinks, type QuickLink } from '@social-contracts/shared/ui';

/**
 * Somewhere to send a visitor who came looking for something not built yet.
 *
 * No publications card: the publications are part of Phase 2 themselves, so
 * offering them as a way out of this page contradicted its first sentence.
 */
const NEXT_STEPS: readonly QuickLink[] = [
  {
    icon: 'pie_chart',
    title: 'Municipal Dashboards',
    body: 'Access up-to-date dashboards for any municipality in South Africa.',
    linkLabel: 'Explore',
    path: '/explore',
  },
  {
    icon: 'forum',
    title: 'Talk to Us',
    body: 'Questions about the index, a municipality or bundled access? Our team will get back to you.',
    linkLabel: 'Contact us',
    path: '/contact',
  },
];

/**
 * `/phase-2`: the placeholder that stands where the Municipal Awards page used
 * to, for the awards, the publications and the rest of the second release.
 *
 * It does not use the dashboard family's `ComingSoon` card. That one is sized
 * for a content pane inside the sidenav; out here the page is the whole width
 * of the marketing site, and the intro band is the shape every other public
 * page opens with.
 *
 * `Awards`, `AwardsService` and the three components under `features/awards`
 * are left where they are rather than deleted. Nothing routes to them today,
 * and the whole point of naming this page after the phase is that they come
 * back when it ships.
 */
@Component({
  selector: 'sc-phase-2',
  imports: [QuickLinks],
  templateUrl: './phase-2.html',
  styleUrl: './phase-2.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PhaseTwo {
  protected readonly nextSteps = NEXT_STEPS;
}
