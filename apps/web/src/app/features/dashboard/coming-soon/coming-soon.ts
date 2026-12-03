import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

/**
 * A placeholder for a dashboard-family route whose product is not built yet:
 * an icon, a title and one line of body copy, centred in the content pane.
 *
 * Pulled out once `PhaseTwoComingSoon` (then the Foundry placeholder) and
 * `NationalDashboard` needed the identical markup and styling for the same
 * reason, so a third "coming soon" page is a new set of inputs, not a new
 * stylesheet.
 */
@Component({
  selector: 'sc-coming-soon',
  imports: [MatIconModule],
  templateUrl: './coming-soon.html',
  styleUrl: './coming-soon.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ComingSoon {
  readonly icon = input.required<string>();
  readonly title = input.required<string>();
  readonly body = input.required<string>();
}
