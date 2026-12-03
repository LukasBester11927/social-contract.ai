import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';
import { pageStrip } from './page-strip';

/** The row counts offered when a consumer does not name its own. */
export const DEFAULT_PAGE_SIZE_OPTIONS: readonly number[] = [10, 25, 50, 100];

/**
 * The footer under a {@link DataTable}: how many rows a page holds, and which
 * page is showing.
 *
 * Presentational, like the table itself. It reports what was clicked and holds
 * nothing, because the page number belongs in the URL of whatever page is
 * using it.
 *
 * Separate from the table rather than built into it, so that a table showing
 * everything it has does not carry a pager it has to switch off.
 */
@Component({
  selector: 'sc-table-pagination',
  templateUrl: './table-pagination.html',
  styleUrl: './table-pagination.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TablePagination {
  readonly page = input.required<number>();
  readonly totalPages = input.required<number>();
  readonly pageSize = input.required<number>();
  /** Empty hides the rows-per-page control entirely. */
  readonly pageSizeOptions = input<readonly number[]>(DEFAULT_PAGE_SIZE_OPTIONS);
  /** Distinguishes the controls when two tables share a page. */
  readonly label = input('Table');

  readonly pageChange = output<number>();
  readonly pageSizeChange = output<number>();

  protected readonly slots = computed(() => pageStrip(this.page(), this.totalPages()));

  protected go(page: number): void {
    if (page >= 1 && page <= this.totalPages() && page !== this.page()) {
      this.pageChange.emit(page);
    }
  }

  protected resize(value: string): void {
    const size = Number(value);
    if (Number.isInteger(size) && size > 0 && size !== this.pageSize()) {
      this.pageSizeChange.emit(size);
    }
  }
}
