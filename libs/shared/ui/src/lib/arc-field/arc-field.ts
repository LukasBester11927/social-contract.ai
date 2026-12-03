import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * The hairline arcs that sweep across the page's two blue plates.
 *
 * One component rather than a copy in each stylesheet, because the arcs are
 * the same drawing at two sizes. They are circles with a radius far larger
 * than the viewBox, centred well below it, so the plate only ever shows the
 * top of each ring: that is what makes the curve read as shallow and wide
 * instead of as three circles.
 *
 * `slice` on the aspect ratio crops rather than squashes, so the curvature
 * survives a plate that is much wider than it is tall. Colour comes from
 * `currentColor`, so a plate can tune the contrast without touching the SVG.
 */
@Component({
  selector: 'sc-arc-field',
  template: `
    <svg
      viewBox="0 0 600 400"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <g fill="none" stroke="currentColor" stroke-width="1">
        <circle cx="330" cy="900" r="620" />
        <circle cx="330" cy="900" r="705" />
        <circle cx="330" cy="900" r="790" />
      </g>
    </svg>
  `,
  styles: `
    :host {
      display: block;
      color: var(--sc-on-band-line);
      pointer-events: none;
    }

    svg {
      display: block;
      width: 100%;
      height: 100%;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ArcField {}
