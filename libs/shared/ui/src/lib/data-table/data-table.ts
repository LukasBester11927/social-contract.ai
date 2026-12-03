import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import type { DataCell, DataTableColumn, TrendDirection } from './data-table-column';

/** The chip icon for each direction. */
const TREND_ICONS: Record<TrendDirection, string> = {
  up: 'trending_up',
  down: 'trending_down',
  // The design draws an equals sign, and the icon set has no such ligature.
  // `drag_handle` is two stacked bars, which is the same mark.
  flat: 'drag_handle',
};

/**
 * The product's one table: a card with a tinted header row, hairline-separated
 * rows and a cell vocabulary the design already uses.
 *
 * Generic over the row type, so a dashboard pillar tab passes its metric
 * readings and the next table passes something else. Nothing in here knows
 * what a municipality is; the columns do, and they are the consumer's.
 *
 * Paging is deliberately not part of this. Plenty of tables show everything
 * they have, and the ones that do not compose {@link TablePagination}
 * underneath. Bundling the two would mean every table carried a pager it had
 * to switch off.
 *
 * @typeParam T The row type, inferred from `rows`.
 */
@Component({
  selector: 'sc-data-table',
  imports: [MatIconModule, RouterLink],
  templateUrl: './data-table.html',
  styleUrl: './data-table.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DataTable<T> {
  readonly columns = input.required<readonly DataTableColumn<T>[]>();
  readonly rows = input.required<readonly T[]>();
  /**
   * A stable identity per row, for `@for`'s `track`.
   *
   * Required rather than defaulting to the index: these tables are paged and
   * filtered, so tracking by index would reuse row one's DOM for a completely
   * different municipality every time the page changed.
   */
  readonly rowKey = input.required<(row: T) => string>();
  /** Names the table for screen readers, for example "Municipalities in Western Cape". */
  readonly label = input.required<string>();
  /**
   * Dims the rows and sets `aria-busy` while a new page is on its way.
   *
   * The rows stay put rather than being replaced with a spinner. Blanking the
   * table on every filter change makes the page jump by its own height, and
   * the old page is a better thing to look at for 200ms than nothing.
   */
  readonly loading = input(false);
  readonly emptyMessage = input('Nothing to show here yet.');

  protected readonly trendIcons = TREND_ICONS;

  /**
   * Narrows a cell for the template.
   *
   * Angular's template type checker cannot discriminate a union through an
   * `@switch`, so each branch calls the matching helper to get a typed value.
   * The alternative is `$any()` in six places, which switches type checking
   * off exactly where the shapes matter.
   */
  protected asText(cell: DataCell) {
    return cell as Extract<DataCell, { kind: 'text' }>;
  }

  protected asPill(cell: DataCell) {
    return cell as Extract<DataCell, { kind: 'pill' }>;
  }

  protected asTrend(cell: DataCell) {
    return cell as Extract<DataCell, { kind: 'trend' }>;
  }

  protected asLink(cell: DataCell) {
    return cell as Extract<DataCell, { kind: 'link' }>;
  }

  protected asScore(cell: DataCell) {
    return cell as Extract<DataCell, { kind: 'score' }>;
  }
}
