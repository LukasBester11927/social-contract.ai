import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';

/**
 * A titled row of cards that scrolls sideways, with an optional "View all".
 *
 * Explore draws eleven of these: recently viewed, the provinces, and one per
 * province. They differ only in their heading and what they are filled with,
 * so the cards are projected and this owns nothing but the scroller.
 *
 * The track is focusable and carries a `group` role. Its scrollbar is hidden
 * to match the design, and a scroll region with no visible bar and no way to
 * reach it from the keyboard is unusable without a mouse.
 */
@Component({
  selector: 'sc-card-rail',
  imports: [MatIconModule, RouterLink],
  templateUrl: './card-rail.html',
  styleUrl: './card-rail.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CardRail {
  readonly heading = input.required<string>();
  /**
   * Ties the heading to the scroll region, so a screen reader announces which
   * rail it has landed in. Must be unique on the page.
   */
  readonly headingId = input.required<string>();

  /** Null for a rail that shows everything it has, such as recently viewed. */
  readonly viewAllPath = input<string | null>(null);
  readonly viewAllQuery = input<Record<string, string>>({});
}
