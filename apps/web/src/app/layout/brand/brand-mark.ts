import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/**
 * The logo, linking home.
 *
 * The artwork is the brand's own file from the repo's `assets/` folder, served
 * under `/brand` by the web build, rather than a mark redrawn in a template.
 * The footer puts the same logo on navy, where the dark wordmark disappears,
 * so `inverse` swaps in the white-wordmark copy of the same file.
 */
@Component({
  selector: 'sc-brand-mark',
  imports: [RouterLink],
  template: `
    <a class="brand" [class.brand--inverse]="tone() === 'inverse'" routerLink="/">
      <img class="brand__logo" [src]="src()" alt="social-contract.ai" />
    </a>
  `,
  styles: `
    .brand {
      display: inline-flex;
      align-items: center;
      text-decoration: none;

      &:focus-visible {
        outline: 2px solid var(--sc-blue-600);
        outline-offset: 4px;
        border-radius: 0.25rem;
      }
    }

    .brand--inverse:focus-visible {
      outline-color: var(--sc-footer-ink);
    }

    // The file's viewBox is 920 by 170, so the width follows from the height.
    .brand__logo {
      display: block;
      height: 2.25rem;
      width: auto;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BrandMark {
  /** `inverse` is the navy footer, where the wordmark has to go white. */
  readonly tone = input<'ink' | 'inverse'>('ink');

  protected readonly src = computed(() =>
    this.tone() === 'inverse'
      ? 'brand/social-contract-ai-logo-clean-white.svg'
      : 'brand/social-contract-ai-logo-clean-dark-blue.svg',
  );
}
