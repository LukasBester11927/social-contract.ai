import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { PUBLICATION_CATEGORIES } from '@social-contracts/shared/api-types';

/**
 * The search box and the category list beside the results.
 *
 * The categories are the shared taxonomy rather than anything the API returns:
 * the list is fixed, so fetching it would be a round trip to learn something
 * already compiled into the bundle. The consequence is that a category with no
 * documents still shows, which is the right way round for a library that fills
 * up over time.
 *
 * Presentational. It reports what was clicked and typed and holds nothing,
 * because the filter lives in the URL and the page owns it.
 */
@Component({
  selector: 'sc-category-rail',
  imports: [MatIconModule],
  templateUrl: './category-rail.html',
  styleUrl: './category-rail.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CategoryRail {
  readonly search = input('');
  /** The active category code, or null when the library is unfiltered. */
  readonly category = input<string | null>(null);

  readonly searchChange = output<string>();
  /** Null when the visitor clicked the active category to clear it. */
  readonly categoryChange = output<string | null>();

  protected readonly categories = PUBLICATION_CATEGORIES;

  /**
   * Clicking the current category clears it.
   *
   * The design has no "All publications" entry, so without this a visitor who
   * picks a category has no way back to the full library short of editing the
   * URL. `aria-pressed` on each button is what says the control toggles.
   */
  protected select(code: string): void {
    this.categoryChange.emit(this.category() === code ? null : code);
  }

  protected onInput(value: string): void {
    this.searchChange.emit(value);
  }
}
