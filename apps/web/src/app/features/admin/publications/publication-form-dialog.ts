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
import {
  PUBLICATION_CATEGORIES,
  PUBLICATION_STATUS_NAMES,
  PUBLICATION_STATUSES,
  PUBLICATION_TYPES,
  type AdminPublicationRecord,
} from '@social-contracts/shared/api-types';
import {
  AdminPublicationsService,
  type PublicationFormValues,
} from '../../../core/admin-publications.service';
import { apiErrorMessage } from '../../../core/api-error';
import { LookupsService } from '../../../core/lookups.service';

/** What the API's upload middleware accepts, so the picker agrees with it. */
const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = ['.png', '.jpg', '.jpeg', '.webp'];

/**
 * Create a document, or change one.
 *
 * One dialog for both, because the two forms differ in exactly two ways: the
 * PDF is required when creating and optional when editing, and the cover
 * gains a "remove" control once there is one to remove. Two components would
 * mean maintaining one set of fields twice.
 *
 * Everything goes in a single `multipart/form-data` request. Not JSON plus a
 * separate upload: that leaves a publication with nothing to download
 * whenever the second request never arrives, which is the state
 * `chk_publication_published` exists to make impossible.
 *
 * Only what the editor actually touched is sent. On a PATCH an empty string
 * does not mean "unchanged", it means "clear this", so sending the whole form
 * back would wipe every field the editor left alone.
 *
 * `requiresPurchase` is deliberately not on the form. Access here follows from
 * holding an account rather than from buying a document, so there is nothing
 * for an editor to decide. The column still exists and the API still accepts
 * it, and leaving it out of every request is what keeps whatever is already
 * stored on a row untouched.
 *
 * Nor is the slug. The API derives it from the title and appends a random
 * suffix, so it is unique without anybody thinking about it, and it is fixed
 * once created: a link already handed out has to keep working when a title is
 * corrected.
 */
@Component({
  selector: 'sc-publication-form-dialog',
  imports: [MatIconModule, ReactiveFormsModule],
  templateUrl: './publication-form-dialog.html',
  styleUrls: ['../admin-dialog.scss', './publication-form-dialog.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicationFormDialog {
  private readonly formBuilder = inject(FormBuilder);
  private readonly publications = inject(AdminPublicationsService);
  private readonly lookups = inject(LookupsService);
  private readonly dialogRef = inject(MatDialogRef<PublicationFormDialog, boolean>);

  /** The document being edited, or null when creating one. */
  protected readonly existing = inject<AdminPublicationRecord | null>(MAT_DIALOG_DATA);

  protected readonly statuses = PUBLICATION_STATUSES;
  protected readonly statusNames = PUBLICATION_STATUS_NAMES;
  protected readonly types = PUBLICATION_TYPES;
  protected readonly categories = PUBLICATION_CATEGORIES;

  /**
   * Period labels for the `year` field's suggestions.
   *
   * A datalist rather than a select, because `GET /lookups` returns published
   * periods only while the API deliberately accepts an unpublished one: a
   * report is often written about a period before that period's scores go
   * live. A select built from this list would forbid exactly the case the
   * endpoint went out of its way to allow.
   */
  protected readonly periodLabels = computed(() =>
    this.lookups.reportingPeriods().map((period) => period.label),
  );

  /**
   * The places a document can be filed under, by name.
   *
   * A real list rather than the slug an editor used to have to know. The value
   * stays the slug, because that is what the API resolves, but nobody has to
   * type "nelson-mandela-bay" to mean Nelson Mandela Bay.
   */
  protected readonly scopes = computed(() => this.lookups.indexScopes());

  protected readonly isSaving = signal(false);
  protected readonly errorMessage = signal('');

  /** The chosen PDF and cover, which live outside the form as files do. */
  protected readonly file = signal<File | null>(null);
  protected readonly cover = signal<File | null>(null);
  protected readonly clearCover = signal(false);

  /** A file the browser rejected before it ever reached the API. */
  protected readonly fileError = signal('');

  protected readonly isEditing = computed(() => this.existing !== null);

  /** The cover that would survive saving: a new one, the old one, or none. */
  protected readonly coverName = computed(() => {
    const chosen = this.cover();
    if (chosen) return chosen.name;
    if (this.clearCover()) return null;
    return this.existing?.cover?.filename ?? null;
  });

  protected readonly form = this.formBuilder.nonNullable.group({
    title: [this.existing?.title ?? '', [Validators.required, Validators.minLength(3)]],
    abstract: [this.existing?.abstract ?? ''],
    publicationType: [this.existing?.publicationType ?? 'report'],
    category: [this.existing?.category?.code ?? ''],
    status: [this.existing?.status ?? 'draft'],
    publishedOn: [this.existing?.publishedOn ?? ''],
    year: [this.existing?.period?.label ?? ''],
    scope: [this.existing?.scope?.slug ?? ''],
  });

  protected showsError(control: 'title'): boolean {
    const field = this.form.controls[control];
    return field.invalid && (field.dirty || field.touched);
  }

  protected pickFile(event: Event): void {
    const chosen = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.fileError.set('');

    if (chosen && chosen.size > MAX_DOCUMENT_BYTES) {
      this.fileError.set('That PDF is over the 25MB limit.');
      this.file.set(null);
      return;
    }

    this.file.set(chosen);
  }

  protected pickCover(event: Event): void {
    const chosen = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.fileError.set('');

    if (chosen && chosen.size > MAX_IMAGE_BYTES) {
      this.fileError.set('That image is over the 5MB limit.');
      this.cover.set(null);
      return;
    }

    this.cover.set(chosen);

    // A new image wins over a removal, which is what the API does with a
    // request carrying both.
    if (chosen) {
      this.clearCover.set(false);
    }
  }

  protected removeCover(): void {
    this.cover.set(null);
    this.clearCover.set(true);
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

    if (!this.isEditing() && !this.file()) {
      this.fileError.set('Choose the PDF to publish.');
      return;
    }

    // `chk_publication_published` will not have a live row without a date, so
    // catching it here means a message against the field rather than a 422
    // after a 25MB upload has already gone over the wire.
    if (values.status === 'published' && !values.publishedOn) {
      this.form.controls.publishedOn.setErrors({ required: true });
      this.form.controls.publishedOn.markAsTouched();
      return;
    }

    // The endpoint refuses a PATCH that would do nothing, deliberately, so
    // that a client with a typo in a field name does not go unnoticed. Saying
    // so here is friendlier than relaying that 422.
    if (this.existing && Object.keys(this.changedValues()).length === 0) {
      this.errorMessage.set('Nothing has changed yet.');
      return;
    }

    this.isSaving.set(true);
    this.errorMessage.set('');

    try {
      if (this.existing) {
        await this.publications.update(this.existing.id, this.changedValues());
      } else {
        await this.publications.create(this.changedValues());
      }

      this.dialogRef.close(true);
    } catch (error) {
      this.errorMessage.set(
        apiErrorMessage(error, 'That could not be saved. Please try again.'),
      );
      this.isSaving.set(false);
    }
  }

  protected cancel(): void {
    this.dialogRef.close(false);
  }

  /**
   * Only the fields that actually moved, plus any new files.
   *
   * Sending the untouched ones back would not be harmless. On a PATCH an
   * empty `abstract`, `category`, `publishedOn`, `year` or `scope` means
   * "clear this", so posting the whole form would erase every one of those
   * the editor had left blank rather than leaving them as they were.
   */
  private changedValues(): PublicationFormValues {
    const values = this.form.getRawValue();
    const existing = this.existing;
    const changes: PublicationFormValues = {};

    // Creating sends the whole form: there is nothing to leave alone, and
    // both files go with it. `clearCover` has no meaning here, there being no
    // cover yet to remove.
    if (!existing) {
      return { ...values, file: this.file(), cover: this.cover() };
    }

    if (values.title !== existing.title) changes.title = values.title;
    if (values.abstract !== (existing.abstract ?? ''))
      changes.abstract = values.abstract;
    if (values.publicationType !== existing.publicationType) {
      changes.publicationType = values.publicationType;
    }
    if (values.category !== (existing.category?.code ?? '')) {
      changes.category = values.category;
    }
    if (values.status !== existing.status) changes.status = values.status;
    if (values.publishedOn !== (existing.publishedOn ?? '')) {
      changes.publishedOn = values.publishedOn;
    }
    if (values.year !== (existing.period?.label ?? '')) changes.year = values.year;
    if (values.scope !== (existing.scope?.slug ?? '')) changes.scope = values.scope;

    const file = this.file();
    const cover = this.cover();
    if (file) changes.file = file;
    if (cover) changes.cover = cover;
    else if (this.clearCover()) changes.clearCover = true;

    return changes;
  }

  protected readonly imageTypes = IMAGE_TYPES.join(',');
}
