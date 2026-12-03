import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * A thin filled track with its reading written beside it.
 *
 * Extracted because the award card, the municipality card and the province
 * card all drew the same six lines of markup and the same four rules. Its own
 * component rather than a global class, so the clamping and the empty state
 * are decided once as well: a score above the maximum still fills the track
 * rather than overflowing it, and a null reading draws an empty track instead
 * of a full one.
 *
 * Deliberately ignorant of the SCI. It takes a number, a maximum and the text
 * to write, so the library does not have to know what is being measured.
 */
@Component({
  selector: 'sc-score-meter',
  template: `
    <span class="meter__track" aria-hidden="true">
      <span
        class="meter__fill"
        [style.width]="width()"
        [style.background]="colour()"
      ></span>
    </span>
    <span class="meter__value">{{ label() }}</span>
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }

    .meter__track {
      flex: 1;
      height: 0.375rem;
      border-radius: var(--sc-radius-pill);
      background: var(--sc-surface-muted);
    }

    .meter__fill {
      display: block;
      height: 100%;
      border-radius: var(--sc-radius-pill);
    }

    .meter__value {
      flex: none;
      color: var(--sc-body);
      font: var(--mat-sys-label-large);
      font-weight: 500;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScoreMeter {
  /** Null draws an empty track, for a subject that has not been measured. */
  readonly value = input.required<number | null>();
  /** The reading that fills the track completely. */
  readonly max = input(10);
  /** A CSS colour, usually a `var()` the caller resolved from a band. */
  readonly colour = input('var(--sc-blue-600)');
  /**
   * What is written beside the track, for example "SCI 68".
   *
   * The caller's words rather than a formatted `value`: the same reading is
   * written out of ten on an award card and out of a hundred in a list, and
   * the component has no business choosing between them.
   */
  readonly label = input.required<string>();

  protected readonly width = computed(() => {
    const value = this.value();
    if (value === null) return '0%';

    // Clamped both ways. A negative reading would render as a fill sticking
    // out of the left edge of the track, and the browser draws that outside
    // the rounded corners rather than clipping it.
    return `${Math.min(100, Math.max(0, (value / this.max()) * 100))}%`;
  });
}
