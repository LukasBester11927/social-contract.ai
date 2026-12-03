import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import type { MetricImportResponse } from '@social-contracts/shared/api-types';

/**
 * What an upload of readings did, or refused to do.
 *
 * Presentational, and shared by the two places a verdict arrives: the upload
 * dialog, and the register screen after a create that carried a spreadsheet.
 * One component rather than two, because the interesting half is the issue
 * list and that is fiddly enough to be worth having in one place.
 *
 * An import is all or nothing, so there are exactly two outcomes to draw.
 * `applied` wrote every row; `rejected` wrote none, and the issues say which
 * rows stopped it. A warning never stops anything and is listed after the
 * errors, which is the order the API sends them in.
 *
 * Two kinds of file arrive here. A `flat` sheet is a list of readings and
 * nothing else. An `sci_workbook` also carries a score per pillar and a
 * weighted headline, and those are the numbers somebody uploading a
 * dashboard is actually looking for, so they are drawn when they are there.
 * `scores` is null for a flat file and for any rejected import, which writes
 * nothing at all.
 */
@Component({
  selector: 'sc-import-report',
  imports: [MatIconModule],
  templateUrl: './import-report.html',
  styleUrl: './import-report.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImportReport {
  readonly report = input.required<MetricImportResponse>();

  protected readonly isApplied = computed(() => this.report().status === 'applied');

  /**
   * A line naming what happened, so the panel says it once rather than
   * leaving the reader to work it out from four counts.
   */
  protected readonly headline = computed(() => {
    const report = this.report();
    const rows = `${report.rowCount} row${report.rowCount === 1 ? '' : 's'}`;

    return this.isApplied()
      ? `${report.acceptedRowCount} of ${rows} written to ${report.period.label}`
      : `Nothing was written. ${rows} read, and ${report.rejectedRowCount} could not be used.`;
  });

  /**
   * What the upload took over from, by label, or empty.
   *
   * Worth a line of its own because it is the one effect of an upload that
   * is not in the file: data for overlapping dates disappears from the
   * dashboard, and somebody who picked the wrong dates should find that out
   * here rather than from a municipality whose last year has gone blank.
   */
  protected readonly replaced = computed(() =>
    this.report().supersededPeriods.map((period) => period.label),
  );

  /** The pillar and overall scores, when the file was a workbook that applied. */
  protected readonly scores = computed(() => this.report().scores);
}
