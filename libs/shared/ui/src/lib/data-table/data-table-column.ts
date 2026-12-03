/**
 * The vocabulary a table column speaks: what a cell can be, and how a column
 * turns one row into one.
 *
 * Columns are configuration rather than projected templates. A consumer that
 * wants a table writes a list of objects and a set of small pure
 * functions, which can be unit tested without rendering anything; the
 * alternative, a `mat-table`-style `<ng-template>` per column, puts the same
 * logic in a template where the only way to test it is to stand up a fixture.
 *
 * The price is that a cell has to be one of the kinds below. That is the
 * deliberate limit: a table whose cells can be anything is a `<table>` with
 * extra steps, and the point of this component is that every table in the
 * product looks the same.
 */

/** Which way a rise points, and whether that is good news. */
export type TrendDirection = 'up' | 'down' | 'flat';

/** Horizontal alignment of a column, header and cells together. */
export type ColumnAlign = 'start' | 'center' | 'end';

/**
 * Plain text. `tone` is the difference between a municipality's name and the
 * town it is seated in, which the design draws in the same cell shape but at
 * different weights.
 */
export interface TextCell {
  readonly kind: 'text';
  readonly text: string;
  readonly tone?: 'strong' | 'muted';
}

/** A number or short label in a grey capsule, for example a rank. */
export interface PillCell {
  readonly kind: 'pill';
  readonly text: string;
}

/**
 * A rise, a fall or no change, as a tinted chip.
 *
 * `label` is what a screen reader gets, because the chip itself is an arrow
 * and nothing else. Write it as a fact, "up 3 places", not as "trend up".
 */
export interface TrendCell {
  readonly kind: 'trend';
  readonly direction: TrendDirection;
  readonly label: string;
}

/** The trailing arrow that opens the row's own page. */
export interface LinkCell {
  readonly kind: 'link';
  /** A router path. External URLs are not supported on purpose. */
  readonly path: string;
  /** The link's accessible name, for example "Open Cape Winelands". */
  readonly label: string;
}

/**
 * A score in a capsule filled with its band's colour.
 *
 * `colour` is any CSS colour and is the consumer's to choose, because the
 * table does not know what a band is. In practice it is a `var()` from the
 * web app's `bandColour`, which keeps the theme the only place the four band
 * colours are defined.
 */
export interface ScoreCell {
  readonly kind: 'score';
  readonly text: string;
  readonly colour: string;
}

/** Nothing to show. Drawn as a dash so the row does not look truncated. */
export interface EmptyCell {
  readonly kind: 'empty';
}

export type DataCell =
  TextCell | PillCell | TrendCell | LinkCell | ScoreCell | EmptyCell;

/**
 * One column: its heading and how it reads a row.
 *
 * @typeParam T The row type. `cell` is the only thing that knows it, so a
 *   column list is as type safe as the rows it was written for.
 */
export interface DataTableColumn<T> {
  /** Unique within the table. Used for tracking and for the header's scope. */
  readonly key: string;
  readonly header: string;
  readonly cell: (row: T) => DataCell;
  readonly align?: ColumnAlign;
  /**
   * A CSS width, treated as a preference rather than a rule: the table lays
   * out automatically, so a column still grows for content that does not fit.
   */
  readonly width?: string;
  /**
   * Keeps the heading for screen readers but not for eyes. For the arrow
   * column, whose header is blank in every design that has one.
   */
  readonly headerHidden?: boolean;
}

/** Text, or a dash when there is nothing to show. */
export function textCell(
  text: string | null | undefined,
  tone?: TextCell['tone'],
): DataCell {
  return text ? { kind: 'text', text, tone } : { kind: 'empty' };
}

/** A capsule, or a dash when there is nothing to show. */
export function pillCell(text: string | null | undefined): DataCell {
  return text ? { kind: 'pill', text } : { kind: 'empty' };
}

/**
 * A trend chip from a signed change.
 *
 * Exactly zero counts as no change. A change of null, which is what an API
 * sends when there is no earlier period to compare against, is a dash: a new
 * municipality has not held steady, it has no history at all.
 *
 * @param label How to say the direction. Called only when there is one.
 */
export function trendCell(
  change: number | null | undefined,
  label: (direction: TrendDirection) => string,
): DataCell {
  if (change === null || change === undefined) {
    return { kind: 'empty' };
  }

  const direction: TrendDirection = change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
  return { kind: 'trend', direction, label: label(direction) };
}
