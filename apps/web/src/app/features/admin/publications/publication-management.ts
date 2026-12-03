import { NgTemplateOutlet, DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router } from '@angular/router';
import {
  PUBLICATION_CATEGORIES,
  PUBLICATION_STATUS_NAMES,
  PUBLICATION_STATUSES,
  PUBLICATION_TYPES,
  type AdminPublicationRecord,
  type PublicationStatus,
} from '@social-contracts/shared/api-types';
import { firstValueFrom } from 'rxjs';
import { AdminPublicationsService } from '../../../core/admin-publications.service';
import { apiErrorMessage } from '../../../core/api-error';
import { saveBlob } from '../../../core/download-file';
import { Pager } from '../../publications/pager/pager';
import { ConfirmService } from '../confirm-dialog/confirm.service';
import { AssetImage } from './asset-image';
import {
  adminPublicationFilterFrom,
  adminPublicationQueryParams,
} from './admin-publication-query';
import { PublicationFormDialog } from './publication-form-dialog';
import { settledValue } from '../../../core/resource-value';

/** How long the page waits after a keystroke before it navigates. */
const SEARCH_DEBOUNCE_MS = 300;

/**
 * The document library as its editors see it: drafts, live rows and archived
 * ones, with the editing surface over all three.
 *
 * Deliberately not the public library. `GET /publications` serves published
 * rows to anonymous visitors and withholds the file on a restricted document;
 * this reads `GET /admin/publications`, which gates nothing and shows every
 * status. Keeping the two apart is what stops the access rule and the editing
 * surface sharing a function.
 *
 * Ordered newest created first, not by publication date the way the public
 * library is: a draft has no publication date, and drafts are what this
 * screen is opened for.
 *
 * There are two ways to remove a document and they are not interchangeable.
 * Archiving withdraws something that was ever live and keeps the row, because
 * `entitlement` and `product` reference it and somebody may hold access to it.
 * Delete is for a draft uploaded by mistake, is admin only, and the API
 * refuses it with a 409 the moment anybody does.
 */
@Component({
  selector: 'sc-publication-management',
  imports: [
    NgTemplateOutlet,
    AssetImage,
    DatePipe,
    MatIconModule,
    MatTooltipModule,
    Pager,
  ],
  templateUrl: './publication-management.html',
  styleUrls: ['../../dashboard/dashboard-screen.scss', './publication-management.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicationManagement {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly publications = inject(AdminPublicationsService);
  private readonly dialog = inject(MatDialog);
  private readonly confirmation = inject(ConfirmService);

  protected readonly statuses = PUBLICATION_STATUSES;
  protected readonly statusNames = PUBLICATION_STATUS_NAMES;
  protected readonly types = PUBLICATION_TYPES;
  protected readonly categories = PUBLICATION_CATEGORIES;

  private readonly params = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  protected readonly filter = computed(() => adminPublicationFilterFrom(this.params()));

  private readonly resource = this.publications.list(this.filter);

  protected readonly isLoading = this.resource.isLoading;
  protected readonly items = computed(
    () => settledValue(this.resource, undefined)?.items ?? [],
  );
  protected readonly meta = computed(
    () => settledValue(this.resource, undefined)?.meta,
  );

  /** Whichever row is mid-request, so only its own buttons show the wait. */
  protected readonly pendingId = signal<string | null>(null);

  /** A failed archive or delete. The list's own failures are `errorMessage`. */
  protected readonly actionError = signal('');

  /** Whichever document is being fetched for download, so its button waits. */
  protected readonly downloadingId = signal<string | null>(null);

  /**
   * What is in the search box, which runs ahead of what is in the URL.
   *
   * A `linkedSignal` rather than a plain one so that arriving on
   * `?search=audit`, or going back to it, fills the box: it re-reads its
   * source whenever the route changes but still takes local writes between
   * times.
   */
  protected readonly searchDraft = linkedSignal(() => this.filter().search);

  protected readonly errorMessage = computed(() => {
    const error = this.resource.error();

    return error
      ? apiErrorMessage(error, 'The library could not be loaded. Please try again.')
      : null;
  });

  /**
   * Whether the pager is worth drawing.
   *
   * A filter that matches nothing still reports one page, and a pager showing
   * a lone disabled "1" under an empty table is noise.
   */
  protected readonly showsPager = computed(() => (this.meta()?.totalPages ?? 1) > 1);

  constructor() {
    // Navigating on every keystroke would put a history entry behind each
    // letter and fire a request for each one too. The timer is cleared on the
    // next keystroke, so only the pause at the end of typing navigates.
    effect((onCleanup) => {
      const draft = this.searchDraft();

      if (draft === this.filter().search) {
        return;
      }

      const timer = setTimeout(
        () => this.navigate({ search: draft, page: 1 }),
        SEARCH_DEBOUNCE_MS,
      );

      onCleanup(() => clearTimeout(timer));
    });
  }

  protected selectStatus(value: string): void {
    this.navigate({ status: (value || null) as PublicationStatus | null, page: 1 });
  }

  protected selectType(value: string): void {
    this.navigate({ type: value || null, page: 1 });
  }

  protected selectCategory(value: string): void {
    this.navigate({ category: value || null, page: 1 });
  }

  protected goToPage(page: number): void {
    this.navigate({ page });
  }

  /**
   * Save a document's PDF to disk.
   *
   * A fetch rather than a plain link, because the admin asset route is staff
   * only and a bearer token never rides on an `<a href>`. {@link saveBlob}
   * does the rest.
   *
   * The stored filename, unlike the reader's library, which has only the slug
   * to go on: an editor checking an upload wants back the name they sent.
   */
  protected async download(publication: AdminPublicationRecord): Promise<void> {
    const asset = publication.file;

    if (!asset || this.downloadingId() !== null) {
      return;
    }

    this.downloadingId.set(publication.id);
    this.actionError.set('');

    try {
      saveBlob(await this.publications.asset(asset.url), asset.filename);
    } catch (error) {
      this.actionError.set(
        apiErrorMessage(error, `${publication.title} could not be downloaded.`),
      );
    } finally {
      this.downloadingId.set(null);
    }
  }

  protected async create(): Promise<void> {
    const ref = this.dialog.open<
      PublicationFormDialog,
      AdminPublicationRecord | null,
      boolean
    >(PublicationFormDialog, {
      ...DIALOG_OPTIONS,
      data: null,
      ariaLabelledBy: 'publication-form-heading',
    });

    if (await firstValueFrom(ref.afterClosed())) {
      this.resource.reload();
    }
  }

  protected async edit(publication: AdminPublicationRecord): Promise<void> {
    const ref = this.dialog.open<
      PublicationFormDialog,
      AdminPublicationRecord | null,
      boolean
    >(PublicationFormDialog, {
      ...DIALOG_OPTIONS,
      data: publication,
      ariaLabelledBy: 'publication-form-heading',
    });

    if (await firstValueFrom(ref.afterClosed())) {
      this.resource.reload();
    }
  }

  /**
   * Take a draft or an archived document live.
   *
   * Its own control because the row is where somebody looks for it. Archiving
   * restores to `draft` rather than straight back to `published`, so without
   * this the only way back to live was the Status field inside the edit form,
   * which is not where anybody thinks to look for a Publish button.
   *
   * A document with no date goes to the form rather than being published with
   * a date invented for it: a live row has to carry one, and which day it is
   * is the editor's call.
   */
  protected async publish(publication: AdminPublicationRecord): Promise<void> {
    if (this.pendingId() !== null) {
      return;
    }

    if (!publication.publishedOn) {
      await this.edit(publication);
      return;
    }

    const confirmed = await this.confirmation.ask({
      title: 'Publish this document?',
      facts: publicationFacts(publication),
      body: 'It appears in the library straight away, dated as shown. It can be archived again later.',
      confirmLabel: 'Publish',
    });

    if (!confirmed) {
      return;
    }

    this.pendingId.set(publication.id);
    this.actionError.set('');

    try {
      await this.publications.update(publication.id, { status: 'published' });
      this.resource.reload();
    } catch (error) {
      this.actionError.set(
        apiErrorMessage(error, `${publication.title} could not be published.`),
      );
    } finally {
      this.pendingId.set(null);
    }
  }

  /**
   * Withdraw a live document, or put an archived one back into draft.
   *
   * Archiving rather than deleting is the answer for anything that was ever
   * published: the row stays, so a grant of access that references it still
   * describes something.
   *
   * Restoring goes to `draft` and not to `published`, because republishing is
   * a decision worth making on the form, where the publication date is
   * visible. `chk_publication_published` refuses a live row without one.
   */
  protected async toggleArchived(publication: AdminPublicationRecord): Promise<void> {
    if (this.pendingId() !== null) {
      return;
    }

    const status = publication.status === 'archived' ? 'draft' : 'archived';
    const confirmed = await this.confirmation.ask(
      status === 'archived'
        ? {
            title: 'Archive this document?',
            facts: publicationFacts(publication),
            body: 'It is taken out of the library at once. The document and its download history are kept, and it can be restored to a draft at any time.',
            confirmLabel: 'Archive',
            tone: 'danger',
          }
        : {
            title: 'Restore this document?',
            facts: publicationFacts(publication),
            body: 'It goes back to being a draft. Nobody sees it until it is published again.',
            confirmLabel: 'Restore to draft',
          },
    );

    if (!confirmed) {
      return;
    }

    this.pendingId.set(publication.id);
    this.actionError.set('');

    try {
      await this.publications.update(publication.id, { status });
      this.resource.reload();
    } catch (error) {
      this.actionError.set(
        apiErrorMessage(
          error,
          `${publication.title} could not be ${status === 'archived' ? 'archived' : 'restored'}. Please try again.`,
        ),
      );
    } finally {
      this.pendingId.set(null);
    }
  }

  /**
   * Delete a document outright, after asking.
   *
   * The API is the real guard: a 409 comes back the moment an entitlement or
   * a product references the row, because `entitlement.publication_id`
   * cascades and deleting one somebody holds access to would silently delete
   * the record that they hold it. That message names archiving as the way
   * out, so it is shown as it arrives rather than replaced.
   */
  protected async remove(publication: AdminPublicationRecord): Promise<void> {
    if (this.pendingId() !== null) {
      return;
    }

    const confirmed = await this.confirmation.ask({
      title: 'Delete this publication?',
      facts: [
        ...publicationFacts(publication),
        { label: 'Downloads', value: publication.downloadCount },
      ],
      body: 'This permanently removes the document, its file and its download history. It cannot be undone, and is meant for a draft uploaded by mistake.',
      note: 'To take down a document that has been live, archive it instead. Archiving hides it from the library but keeps the document and its history, and you can restore it at any time. Deleting is only possible while nobody has been given access to the document.',
      confirmLabel: 'Delete permanently',
      tone: 'danger',
    });

    if (!confirmed) {
      return;
    }

    this.pendingId.set(publication.id);
    this.actionError.set('');

    try {
      await this.publications.delete(publication.id);
      this.resource.reload();
    } catch (error) {
      this.actionError.set(
        apiErrorMessage(error, `${publication.title} could not be deleted.`),
      );
    } finally {
      this.pendingId.set(null);
    }
  }

  private navigate(
    changes: Partial<{
      search: string;
      status: PublicationStatus | null;
      type: string | null;
      category: string | null;
      page: number;
    }>,
  ): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: adminPublicationQueryParams({ ...this.filter(), ...changes }),
    });
  }
}

/** Which document a row action is about, for the confirmation to name it. */
function publicationFacts(publication: AdminPublicationRecord) {
  return [
    { label: 'Title', value: publication.title },
    { label: 'Status', value: PUBLICATION_STATUS_NAMES[publication.status] },
  ];
}

/**
 * Every dialog on this screen opens the same way.
 *
 * `sc-dialog` is what gives the Material panel its padding and surface:
 * `.mat-mdc-dialog-surface` sits in an overlay at the end of the body, which
 * no component stylesheet can reach.
 */
const DIALOG_OPTIONS = {
  panelClass: 'sc-dialog',
  width: 'min(40rem, calc(100vw - 2rem))',
  maxHeight: 'calc(100vh - 2rem)',
  autoFocus: 'first-tabbable',
  restoreFocus: true,
} as const;
