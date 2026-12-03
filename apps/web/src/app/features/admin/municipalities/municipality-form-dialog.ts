import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import type {
  AdminMunicipalityCreateResponse,
  AdminMunicipalityRecord,
} from '@social-contracts/shared/api-types';
import {
  AdminMunicipalitiesService,
  type MunicipalityUpdateValues,
} from '../../../core/admin-municipalities.service';
import { apiErrorMessage } from '../../../core/api-error';
import { LookupsService } from '../../../core/lookups.service';
import { PeriodRangeFields, periodRangeGroup } from './period-range-fields';
import { SPREADSHEET_ACCEPT, spreadsheetFileProblem } from './spreadsheet-file';

/**
 * What the dialog hands back when it closes.
 *
 * `null` means cancelled. Otherwise the register changed, and `import`
 * carries the spreadsheet's verdict when one came with the creation, so the
 * screen behind can show which rows were refused.
 */
export interface MunicipalityFormResult {
  created: boolean;
  import: AdminMunicipalityCreateResponse['import'];
}

/**
 * Add a municipality to the register, or change one.
 *
 * One dialog for both, because the two forms differ in exactly three ways:
 * the demarcation code is set at creation and shown as fixed text
 * afterwards, the spreadsheet section is only offered while creating, and
 * only a create sends the fields nobody touched.
 *
 * The spreadsheet is optional, unlike a publication's PDF. A municipality is
 * a register entry first and a dashboard second, and the demarcation details
 * are usually known months before anybody has numbers for the place. When
 * one is attached it goes in the same request, for the reason the
 * publication form gives: a second request that uploads to a row just
 * created is the one that never arrives.
 *
 * The slug is not on the form. It is derived from the name, it is part of a
 * public address, and the API refuses a duplicate by naming it rather than
 * suffixing it, which is the one case an administrator would need to think
 * about it. That case is rare enough to be worth a support conversation
 * instead of a field on every create.
 */
@Component({
  selector: 'sc-municipality-form-dialog',
  imports: [MatIconModule, PeriodRangeFields, ReactiveFormsModule],
  templateUrl: './municipality-form-dialog.html',
  styleUrls: ['../admin-dialog.scss', './municipality-form-dialog.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MunicipalityFormDialog {
  private readonly formBuilder = inject(FormBuilder);
  private readonly municipalities = inject(AdminMunicipalitiesService);
  private readonly lookups = inject(LookupsService);
  private readonly dialogRef =
    inject<MatDialogRef<MunicipalityFormDialog, MunicipalityFormResult>>(MatDialogRef);

  /** The municipality being edited, or null when adding one. */
  protected readonly existing = inject<AdminMunicipalityRecord | null>(MAT_DIALOG_DATA);

  protected readonly provinces = computed(() => this.lookups.provinces());
  protected readonly types = computed(() => this.lookups.municipalityTypes());

  protected readonly isSaving = signal(false);
  protected readonly errorMessage = signal('');

  /** The spreadsheet, which lives outside the form as a file does. */
  protected readonly sheet = signal<File | null>(null);
  protected readonly fileError = signal('');

  protected readonly isEditing = computed(() => this.existing !== null);

  protected readonly sheetTypes = SPREADSHEET_ACCEPT;

  /**
   * The four numeric fields are `number | null`, not strings like the rest.
   *
   * Not a stylistic choice. Angular binds an `input[type=number]` through
   * `NumberValueAccessor`, which writes a number into the control and `null`
   * when the box is emptied, whatever the control was declared as. Holding
   * them as strings made `getRawValue()` lie: the value typed as `string`
   * arrived as a number, the first thing to call `.trim()` on it threw, and
   * because the throw happened inside the save's own try block it surfaced as
   * "That could not be saved" with no request ever sent.
   *
   * `null` rather than an empty string is also what tells a cleared field
   * from a zero, and a population of zero is a real answer.
   */
  protected readonly form = this.formBuilder.group({
    name: this.formBuilder.nonNullable.control(this.existing?.name ?? '', [
      Validators.required,
      Validators.minLength(2),
    ]),
    demarcationCode: this.formBuilder.nonNullable.control(
      this.existing?.demarcationCode ?? '',
      [Validators.required, Validators.pattern(/^[A-Za-z0-9]{2,10}$/)],
    ),
    province: this.formBuilder.nonNullable.control(
      this.existing?.province.code ?? '',
      Validators.required,
    ),
    type: this.formBuilder.nonNullable.control(
      this.existing?.type.code ?? '',
      Validators.required,
    ),
    seatTown: this.formBuilder.nonNullable.control(this.existing?.seatTown ?? ''),
    websiteUrl: this.formBuilder.nonNullable.control(this.existing?.websiteUrl ?? ''),
    latitude: this.formBuilder.control<number | null>(this.existing?.latitude ?? null),
    longitude: this.formBuilder.control<number | null>(
      this.existing?.longitude ?? null,
    ),
    population: this.formBuilder.control<number | null>(
      this.existing?.population ?? null,
    ),
    householdCount: this.formBuilder.control<number | null>(
      this.existing?.householdCount ?? null,
    ),
    summary: this.formBuilder.nonNullable.control(this.existing?.summary ?? ''),
    isPublished: this.formBuilder.nonNullable.control(
      this.existing?.isPublished ?? false,
    ),
    period: periodRangeGroup(false),
  });

  protected showsError(control: 'name' | 'demarcationCode'): boolean {
    const field = this.form.controls[control];

    return field.invalid && (field.dirty || field.touched);
  }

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

  protected clearSheet(): void {
    this.sheet.set(null);
    this.fileError.set('');
  }

  protected async save(): Promise<void> {
    if (this.isSaving()) {
      return;
    }

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const values = this.form.getRawValue();

    // The API says the same thing, but only after a 5MB upload has gone over
    // the wire. An import writes, and writing readings into whichever period
    // happened to be newest is the mistake nobody notices. The pair rule
    // already holds, so the start being there means the end is too.
    if (this.sheet() && !values.period.start) {
      const { start, end } = this.form.controls.period.controls;
      start.setErrors({ required: true });
      end.setErrors({ required: true });
      this.form.controls.period.markAllAsTouched();
      return;
    }

    this.isSaving.set(true);
    this.errorMessage.set('');

    try {
      if (this.existing) {
        const changes = this.changedValues();

        // The endpoint refuses a PATCH that would do nothing, deliberately,
        // so that a client with a typo in a field name does not go
        // unnoticed. Saying so here is friendlier than relaying that 400.
        if (Object.keys(changes).length === 0) {
          this.errorMessage.set('Nothing has changed yet.');
          this.isSaving.set(false);
          return;
        }

        await this.municipalities.update(this.existing.id, changes);
        this.dialogRef.close({ created: false, import: null });
        return;
      }

      const response = await this.municipalities.create({
        name: values.name,
        demarcationCode: values.demarcationCode,
        province: values.province,
        type: values.type,
        seatTown: values.seatTown || undefined,
        websiteUrl: values.websiteUrl || undefined,
        latitude: values.latitude ?? undefined,
        longitude: values.longitude ?? undefined,
        population: values.population ?? undefined,
        householdCount: values.householdCount ?? undefined,
        summary: values.summary || undefined,
        isPublished: values.isPublished,
        // Without a spreadsheet the dates mean nothing, so they are not sent.
        periodStart: this.sheet() ? values.period.start : undefined,
        periodEnd: this.sheet() ? values.period.end : undefined,
        data: this.sheet(),
      });

      this.dialogRef.close({ created: true, import: response.import });
    } catch (error) {
      this.errorMessage.set(
        apiErrorMessage(error, 'That could not be saved. Please try again.'),
      );
      this.isSaving.set(false);
    }
  }

  protected cancel(): void {
    this.dialogRef.close(undefined);
  }

  /**
   * Only the fields that actually moved.
   *
   * Sending the untouched ones back would not be harmless. On a PATCH an
   * empty `seatTown`, `websiteUrl`, `summary` or any of the four
   * numbers means "clear this", so posting the whole form would erase every
   * one the administrator had left blank rather than leaving it alone.
   */
  private changedValues(): MunicipalityUpdateValues {
    const values = this.form.getRawValue();
    const existing = this.existing as AdminMunicipalityRecord;
    const changes: MunicipalityUpdateValues = {};

    if (values.name !== existing.name) changes.name = values.name;
    if (values.province !== existing.province.code) changes.province = values.province;
    if (values.type !== existing.type.code) changes.type = values.type;
    if (values.seatTown !== (existing.seatTown ?? '')) {
      changes.seatTown = values.seatTown || null;
    }
    if (values.websiteUrl !== (existing.websiteUrl ?? '')) {
      changes.websiteUrl = values.websiteUrl || null;
    }
    if (values.summary !== (existing.summary ?? '')) {
      changes.summary = values.summary || null;
    }
    if (values.latitude !== existing.latitude) changes.latitude = values.latitude;
    if (values.longitude !== existing.longitude) changes.longitude = values.longitude;
    if (values.population !== existing.population) {
      changes.population = values.population;
    }
    if (values.householdCount !== existing.householdCount) {
      changes.householdCount = values.householdCount;
    }
    if (values.isPublished !== existing.isPublished) {
      changes.isPublished = values.isPublished;
    }

    return changes;
  }
}
