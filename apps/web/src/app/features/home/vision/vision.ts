import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ArcField } from '@social-contracts/shared/ui';

/**
 * The mission statement, with product previews on the blue plate in the
 * right-hand column.
 *
 * On the home page rather than Services, where it started: it says what the
 * whole site is for, not what a client can buy. `id="vision"` is the anchor
 * the footer's "Our vision" link scrolls to.
 */
@Component({
  selector: 'sc-vision',
  imports: [ArcField],
  templateUrl: './vision.html',
  styleUrl: './vision.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Vision {}
