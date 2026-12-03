import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import type {
  AdminMunicipalityRecord,
  MetricImportResponse,
} from '@social-contracts/shared/api-types';
import { AdminMunicipalitiesService } from '../../../core/admin-municipalities.service';
import { apiErrorMessage } from '../../../core/api-error';
import { LookupsService } from '../../../core/lookups.service';
import { ImportReport } from './import-report';
import { PeriodRangeFields, periodRangeGroup } from './period-range-fields';
import { SPREADSHEET_ACCEPT, spreadsheetFileProblem } from './spreadsheet-file';

/**
 * Upload readings for a municipality already in the register, for the dates
 * they cover.
 *
 * The dialog does not close when the upload finishes. An import is all or
 * nothing and reports row by row why it refused, and that report is the
 * whole reason to open this: closing on a rejection would leave somebody
 * with a spreadsheet and no idea which row stopped it. It closes when they
 * have read it, and tells the screen behind whether anything was written.
 *
 * Re-uploading is how a reading is corrected. Anything already on file for
 * dates that overlap the upload's is replaced: kept on record by the API, but
 * no longer shown, and the report says which periods that was. A metric left
 * out of the second file is no longer claimed.
 */
@Component({
  selector: 'sc-import-data-dialog',
  imports: [ImportReport, MatIconModule, PeriodRangeFields, ReactiveFormsModule],
  templateUrl: './import-data-dialog.html',
  styleUrls: ['../admin-dialog.scss', './municipality-form-dialog.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImportDataDialog {
  private readonly municipalities = inject(AdminMunicipalitiesService);
  private readonly lookups = inject(LookupsService);
  private readonly dialogRef =
    inject<MatDialogRef<ImportDataDialog, boolean>>(MatDialogRef);

  protected readonly municipality = inject<AdminMunicipalityRecord>(MAT_DIALOG_DATA);

  protected readonly isUploading = signal(false);
  protected readonly errorMessage = signal('');
  protected readonly sheet = signal<File | null>(null);
  protected readonly fileError = signal('');

  /** The verdict, once there is one. Null until the first upload answers. */
  protected readonly report = signal<MetricImportResponse | null>(null);

  /** Whether anything was actually written, which the list behind needs. */
  private wrote = false;

  protected readonly sheetTypes = SPREADSHEET_ACCEPT;

  /** Starts on the current period's dates, which is what most uploads cover. */
  protected readonly period = periodRangeGroup(true, {
    start: this.lookups.currentPeriod()?.periodStart ?? '',
    end: this.lookups.currentPeriod()?.periodEnd ?? '',
  });

  protected pickSheet(event: Event): void {
    const input = event.target as HTMLInputElement;
    const chosen = input.files?.[0] ?? null;
    const problem = chosen && spreadsheetFileProblem(chosen);
    this.fileError.set(problem ?? '');

    if (problem) {
      this.sheet.set(null);
      // Otherwise picking the same file again, once it is fixed, fires no
      // change event and the dialog never hears about it.
      input.value = '';
      return;
    }

    this.sheet.set(chosen);
  }

  protected async upload(): Promise<void> {
    if (this.isUploading()) {
      return;
    }

    const file = this.sheet();

    if (!file) {
      this.fileError.set('Choose the spreadsheet to upload.');
      return;
    }

    if (this.period.invalid) {
      this.period.markAllAsTouched();
      return;
    }

    this.isUploading.set(true);
    this.errorMessage.set('');
    this.report.set(null);

    try {
      const report = await this.municipalities.importMetrics(
        this.municipality.demarcationCode,
        this.period.getRawValue(),
        file,
      );

      this.report.set(report);
      // Either outcome is a 200, so "did this change anything" is the
      // status, not the absence of an error.
      this.wrote ||= report.status === 'applied';
    } catch (error) {
      this.errorMessage.set(
        apiErrorMessage(error, 'That spreadsheet could not be uploaded.'),
      );
    } finally {
      this.isUploading.set(false);
    }
  }

  protected close(): void {
    this.dialogRef.close(this.wrote);
  }
}
