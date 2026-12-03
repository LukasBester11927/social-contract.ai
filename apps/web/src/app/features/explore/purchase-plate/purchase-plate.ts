import { ChangeDetectionStrategy, Component } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { ArcField } from '@social-contracts/shared/ui';
import { accessCta } from '../../../core/access-cta';

/**
 * The offer that closes Explore's browsing rails: the whole country's data,
 * rather than one municipality at a time.
 *
 * The heading names no period. A period label is its two dates now, and
 * "Access 2024-07-01 to 2025-06-30 National Data" reads as a typo rather than
 * an offer.
 */
@Component({
  selector: 'sc-purchase-plate',
  imports: [ArcField, MatIconModule, RouterLink],
  templateUrl: './purchase-plate.html',
  styleUrl: './purchase-plate.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PurchasePlate {
  /** Where the plate's button goes: the portal, or the form that opens it. */
  protected readonly access = accessCta('Open in the portal', 'Log in to access');
}
