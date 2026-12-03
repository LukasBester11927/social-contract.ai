import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { ArcField } from '@social-contracts/shared/ui';
import { SciDonut } from '../../home/sci-donut/sci-donut';
import { SHOWCASE_SLIDES } from './showcase-slides';

/**
 * The blue half of the auth screens: a product still life over a rotating
 * claim about the product.
 *
 * It advances only when someone presses an arrow. An auto-playing carousel
 * beside a form is a poor trade: the panel moves while a visitor is typing
 * their password, and WCAG 2.2.2 then wants a pause control for something
 * nobody asked to start. Four slides with arrows and dots lose nothing.
 *
 * The whole panel is `aria-hidden`. It is decoration sitting next to the form
 * that is the actual point of the page, and nothing in it is unavailable
 * elsewhere on the site; leaving it exposed puts four paragraphs of marketing
 * between a screen reader user and the email box.
 */
@Component({
  selector: 'sc-auth-showcase',
  imports: [ArcField, MatIconModule, SciDonut],
  templateUrl: './auth-showcase.html',
  styleUrl: './auth-showcase.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthShowcase {
  protected readonly slides = SHOWCASE_SLIDES;
  protected readonly index = signal(0);

  /**
   * Move by one slide, wrapping at both ends.
   *
   * @param step 1 for the next slide, -1 for the previous.
   */
  protected step(step: number): void {
    const count = this.slides.length;
    this.index.update((current) => (current + step + count) % count);
  }

  protected select(index: number): void {
    this.index.set(index);
  }
}
