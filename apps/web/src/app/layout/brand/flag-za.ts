import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * The South African flag as a round badge, for the country selector.
 *
 * Drawn rather than loaded: the emoji flag does not render on Windows Chrome,
 * and a raster asset at 20px would need three densities. The viewBox crops the
 * fly third away so the badge is square without distorting the 3:2 flag, which
 * keeps the black triangle and the Y, the two parts that make it readable at
 * this size.
 */
@Component({
  selector: 'sc-flag-za',
  template: `
    <svg viewBox="1 0 20 20" aria-hidden="true" focusable="false">
      <path fill="#de3831" d="M0 0h30v10H0z" />
      <path fill="#002395" d="M0 10h30v10H0z" />
      <path fill="#ffffff" d="M0 0 16 7h14v6H16L0 20z" />
      <path fill="#007a4d" d="M0 2.6 18 8.5h12v3H18L0 17.4z" />
      <path fill="#ffb612" d="M0 4.3 14 10 0 15.7z" />
      <path fill="#000000" d="M0 5.8 11.2 10 0 14.2z" />
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      width: 1.25rem;
      height: 1.25rem;
      flex: none;
    }

    svg {
      width: 100%;
      height: 100%;
      border-radius: 50%;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FlagZa {}
