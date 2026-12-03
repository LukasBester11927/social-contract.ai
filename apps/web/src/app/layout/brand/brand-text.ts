import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

const BRAND_NAME = /(social-contract\.ai)/i;

/**
 * Copy with every mention of the product's name highlighted.
 *
 * For text that arrives as a string, such as the FAQ answers and the service
 * cards. A template that holds its own copy wraps the name in
 * `.sc-brand-name` directly. Splitting here rather than binding `innerHTML`
 * keeps the copy as text, so nothing in it is ever parsed as markup.
 */
@Component({
  selector: 'sc-brand-text',
  template: `
    @for (part of parts(); track $index) {
      @if (part.brand) {
        <span class="sc-brand-name">{{ part.text }}</span>
      } @else {
        {{ part.text }}
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BrandText {
  readonly text = input.required<string>();

  // A capturing split puts the matches at the odd indexes.
  protected readonly parts = computed(() =>
    this.text()
      .split(BRAND_NAME)
      .map((text, index) => ({ text, brand: index % 2 === 1 }))
      .filter((part) => part.text !== ''),
  );
}
