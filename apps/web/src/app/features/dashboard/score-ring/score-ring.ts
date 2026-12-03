import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

const RADIUS = 26;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * The small donut gauge beside a municipality's name: a track, an arc
 * proportional to the score out of 100, and the number written in the
 * middle.
 *
 * Stroke-based rather than a conic-gradient, so the arc can start at the top
 * (12 o'clock) rather than at 3 o'clock, which is where `stroke-dasharray`
 * starts and a `-90deg` rotation on the `<svg>` corrects for.
 */
@Component({
  selector: 'sc-score-ring',
  template: `
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <circle class="ring__track" cx="32" cy="32" [attr.r]="radius" />
      <circle
        class="ring__fill"
        cx="32"
        cy="32"
        [attr.r]="radius"
        [style.stroke]="colour()"
        [style.stroke-dasharray]="dashArray()"
      />
    </svg>
    <span class="ring__text">
      <span class="ring__label">{{ label() }}</span>
      <span class="ring__value">{{ score() ?? 'N/A' }}</span>
    </span>
  `,
  styles: `
    :host {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: var(--sc-ring-size, 4.5rem);
      height: var(--sc-ring-size, 4.5rem);
      flex: none;
    }

    svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      transform: rotate(-90deg);
    }

    .ring__track {
      fill: none;
      stroke: var(--sc-line);
      stroke-width: 5;
    }

    .ring__fill {
      fill: none;
      stroke-width: 5;
      stroke-linecap: round;
      transition: stroke-dasharray 200ms ease;
    }

    .ring__text {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.125rem;
    }

    .ring__value {
      font: var(--mat-sys-title-medium);
      font-size: calc(var(--sc-ring-size, 4.5rem) * 0.3);
      font-weight: 700;
      color: var(--sc-ink);
      line-height: 1;
    }

    .ring__label {
      font: var(--mat-sys-label-small);
      font-size: calc(var(--sc-ring-size, 4.5rem) * 0.125);
      color: var(--sc-subtle);
      line-height: 1;
    }

    // The label and value default to ink colours meant for a plain surface.
    // On an accent-coloured banner (e.g. a dialog's illustration) those read
    // as near-invisible, so this swaps them and the track for the same
    // translucent-white convention .year-pill--on-band already uses.
    :host(.ring--on-dark) {
      .ring__track {
        stroke: rgb(255 255 255 / 25%);
      }

      .ring__value {
        color: var(--sc-on-accent);
      }

      .ring__label {
        color: rgb(255 255 255 / 75%);
      }
    }
  `,
  host: {
    '[style.--sc-ring-size]': 'sizeRem()',
    '[class.ring--on-dark]': 'onDark()',
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScoreRing {
  /** Out of 100, already display-scaled. Null draws an empty track, for a municipality with nothing published yet. */
  readonly score = input.required<number | null>();
  readonly colour = input('var(--sc-blue-600)');
  /** Replaces "SCI Score" for a ring reused outside the overview header, e.g. a single pillar's gauge. */
  readonly label = input('SCI Score');
  /** The ring's diameter in rem. Defaults to the overview header's own size. */
  readonly size = input(4.5);
  /** True when the ring sits on a dark, accent-coloured background rather than a plain surface. */
  readonly onDark = input(false);

  protected readonly radius = RADIUS;
  protected readonly sizeRem = computed(() => `${this.size()}rem`);

  protected readonly dashArray = computed(() => {
    const score = this.score();
    const filled =
      score === null ? 0 : (Math.min(100, Math.max(0, score)) / 100) * CIRCUMFERENCE;
    return `${filled} ${CIRCUMFERENCE}`;
  });
}
