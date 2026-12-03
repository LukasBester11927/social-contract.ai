import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Geometry of the ring, in user units of the 200 by 200 viewBox. */
const CENTRE = 100;
const RADIUS = 76;
/** The shade ramp in the stylesheet has this many steps. */
const SHADES = 10;

/**
 * A point on the ring, `turn` of the way clockwise from three o'clock, as the
 * `x y` pair an SVG path command wants.
 */
function pointAt(turn: number): string {
  const angle = turn * 2 * Math.PI;
  const x = CENTRE + RADIUS * Math.cos(angle);
  const y = CENTRE + RADIUS * Math.sin(angle);

  return `${x.toFixed(3)} ${y.toFixed(3)}`;
}

/**
 * A ring split into equal segments, one per metric, with the headline score in
 * the middle.
 *
 * Each segment is its own arc. The obvious alternative, a full circle per
 * segment carrying a dash pattern that leaves only its own slice showing,
 * drifts: a browser measures a `<circle>` along the four Bezier curves it
 * approximates it with, and Chrome makes that 476.75 units where `2 * pi * 76`
 * is 477.52. Ten dashes cut to the arithmetic circumference are then longer
 * than the path they lie on, and because the path is closed the tenth wraps
 * past twelve o'clock and paints a sliver over the first segment. A
 * `pathLength` attribute would also settle it; arcs need nothing to be
 * believed, and the sums are no worse.
 *
 * The shade of each segment comes from a class rather than a bound colour, so
 * the ramp can be redefined for dark mode in CSS instead of recomputed in
 * TypeScript.
 *
 * The segments are equal by design: this is a diagram of what the index is
 * made of, not a chart of any one municipality's scores.
 */
@Component({
  selector: 'sc-sci-donut',
  templateUrl: './sci-donut.html',
  styleUrl: './sci-donut.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SciDonut {
  /** The score as shown to visitors, out of 100. */
  readonly score = input.required<number>();
  readonly caption = input('SCI Score');
  readonly segmentCount = input(SHADES);

  protected readonly centre = CENTRE;

  protected readonly segments = computed(() => {
    const count = Math.max(1, this.segmentCount());

    return Array.from({ length: count }, (_, index) => ({
      // Past ten segments the ramp repeats rather than running out.
      shade: index % SHADES,
      // Two half arcs rather than one whole one. A single `A` command covering
      // the full turn would end where it started and draw nothing, which is
      // exactly what a one-segment ring asks for, and halving keeps every
      // sweep under half a turn so the large-arc flag is always 0.
      path:
        `M ${pointAt(index / count)}` +
        ` A ${RADIUS} ${RADIUS} 0 0 1 ${pointAt((index + 0.5) / count)}` +
        ` A ${RADIUS} ${RADIUS} 0 0 1 ${pointAt((index + 1) / count)}`,
    }));
  });
}
