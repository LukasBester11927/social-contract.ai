import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

/**
 * One feature of the platform: what it is on one side, a preview of it on the
 * other.
 *
 * The preview is projected, so a row showing live data and a row showing a
 * locked sample share the copy layout and nothing else. `reverse` swaps the
 * sides from 60rem up, which is what turns a stack of rows into the zig-zag a
 * showroom reads as; below that the copy always comes first, because a
 * preview with no heading above it is a chart about nothing.
 */
@Component({
  selector: 'sc-feature-row',
  imports: [MatIconModule],
  template: `
    <div class="row__copy">
      <p class="sc-eyebrow">{{ eyebrow() }}</p>
      <h2 class="sc-title row__heading" [id]="headingId()">{{ heading() }}</h2>
      <p class="sc-lead">{{ body() }}</p>

      @if (points().length > 0) {
        <ul class="row__points">
          @for (point of points(); track point) {
            <li>
              <mat-icon aria-hidden="true">check_circle</mat-icon>
              <span>{{ point }}</span>
            </li>
          }
        </ul>
      }

      <ng-content select="[rowActions]" />
    </div>

    <div class="row__preview">
      <ng-content />
    </div>
  `,
  styles: `
    :host {
      display: grid;
      gap: clamp(2rem, 5vw, 4rem);
      align-items: center;
    }

    @media (min-width: 60rem) {
      :host {
        grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
      }

      :host(.row--reverse) {
        grid-template-columns: minmax(0, 6fr) minmax(0, 5fr);

        .row__copy {
          order: 2;
        }
      }
    }

    .row__heading {
      margin-bottom: 1rem;
    }

    .row__points {
      display: grid;
      gap: 0.75rem;
      margin: 1.75rem 0 0;
      padding: 0;
      list-style: none;
      color: var(--sc-body);
      font: var(--mat-sys-body-large);

      li {
        display: flex;
        gap: 0.75rem;
      }

      .mat-icon {
        flex: none;
        width: 1.375rem;
        height: 1.375rem;
        font-size: 1.375rem;
        color: var(--sc-blue-600);
      }
    }

    .row__preview {
      min-width: 0;
    }
  `,
  host: {
    '[class.row--reverse]': 'reverse()',
    role: 'region',
    '[attr.aria-labelledby]': 'headingId()',
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FeatureRow {
  readonly eyebrow = input.required<string>();
  readonly heading = input.required<string>();
  /** Names the region for a screen reader. Must be unique on the page. */
  readonly headingId = input.required<string>();
  readonly body = input.required<string>();
  readonly points = input<readonly string[]>([]);
  /** Preview on the left and copy on the right, on a wide screen. */
  readonly reverse = input(false);
}
