import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';

/**
 * A small info icon that explains the thing beside it in a tooltip.
 *
 * A button rather than a tooltip on the label itself, for two reasons. A
 * plain span cannot take keyboard focus, so a tooltip on one is mouse only.
 * And a touch screen has no hover: Material shows a tooltip there only on a
 * long press nobody knows to try, so a tap on the button opens it too, and
 * tapping anywhere else blurs the button and closes it.
 *
 * The icon takes the colour of the text around it, so one component serves a
 * light card and a dark dialog alike.
 */
@Component({
  selector: 'sc-info-tip',
  imports: [MatIconModule, MatTooltip],
  template: `
    <button
      type="button"
      class="info-tip"
      [matTooltip]="text()"
      #tip="matTooltip"
      (click)="tip.show()"
      [attr.aria-label]="'About ' + subject()"
    >
      <mat-icon aria-hidden="true">info_outline</mat-icon>
    </button>
  `,
  styleUrl: './info-tip.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InfoTip {
  /** What the tooltip says. */
  readonly text = input.required<string>();
  /** The name of what is being explained, for the button's accessible name. */
  readonly subject = input.required<string>();
}
