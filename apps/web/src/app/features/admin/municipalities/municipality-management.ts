import { NgTemplateOutlet } from '@angular/common';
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
import type {
  AdminMunicipalityRecord,
  MetricImportResponse,
} from '@social-contracts/shared/api-types';
import { firstValueFrom } from 'rxjs';
import { AdminMunicipalitiesService } from '../../../core/admin-municipalities.service';
import { CurrentMunicipalityService } from '../../../core/current-municipality.service';
import { apiErrorMessage } from '../../../core/api-error';
import { LookupsService } from '../../../core/lookups.service';
import { Pager } from '../../publications/pager/pager';
import { ConfirmService } from '../confirm-dialog/confirm.service';
import {
  adminMunicipalityFilterFrom,
  adminMunicipalityQueryParams,
  type AdminMunicipalityFilter,
} from './admin-municipality-query';
import { ImportDataDialog } from './import-data-dialog';
import { ImportReport } from './import-report';
import {
  MunicipalityFormDialog,
  type MunicipalityFormResult,
} from './municipality-form-dialog';
import { settledValue } from '../../../core/resource-value';

/** How long the page waits after a keystroke before it navigates. */
const SEARCH_DEBOUNCE_MS = 300;

/**
 * The register as its administrators work it: the live municipalities and
 * the drafts, with the surface for adding to it and for filling each one's
 * readings in.
 *
 * Deliberately not the public register. `GET /municipalities` serves
 * published rows to anonymous visitors; this reads
 * `GET /admin/municipalities`, which shows every row whatever its state.
 * Keeping the two apart is what stops the visibility rule and the editing
 * surface sharing a function.
 *
 * Alphabetical, not newest first the way the user directory and the
 * publication library are. Those are opened with a question about something
 * that has just appeared; this is opened with a municipality in mind.
 *
 * There are two ways to take a municipality off the site and they are not
 * interchangeable. Unpublishing withdraws it from the public register and
 * every dashboard while the readings, scores and audit trail stay where they
 * are. Delete is for an entry that should never have existed, and the API
 * refuses it with a 409 the moment anything at all references the row.
 */
@Component({
  selector: 'sc-municipality-management',
  imports: [NgTemplateOutlet, ImportReport, MatIconModule, MatTooltipModule, Pager],
  templateUrl: './municipality-management.html',
  styleUrls: [
    '../../dashboard/dashboard-screen.scss',
    './municipality-management.scss',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MunicipalityManagement {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly municipalities = inject(AdminMunicipalitiesService);
  private readonly current = inject(CurrentMunicipalityService);
  private readonly confirmation = inject(ConfirmService);
  private readonly lookups = inject(LookupsService);
  private readonly dialog = inject(MatDialog);

  protected readonly provinces = computed(() => this.lookups.provinces());
  protected readonly types = computed(() => this.lookups.municipalityTypes());

  private readonly params = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  protected readonly filter = computed(() =>
    adminMunicipalityFilterFrom(this.params()),
  );

  private readonly resource = this.municipalities.list(this.filter);

  protected readonly isLoading = this.resource.isLoading;
  protected readonly items = computed(
    () => settledValue(this.resource, undefined)?.items ?? [],
  );
  protected readonly meta = computed(
    () => settledValue(this.resource, undefined)?.meta,
  );

  /** Whichever row is mid-request, so only its own buttons show the wait. */
  protected readonly pendingId = signal<string | null>(null);

  /** A failed publish or delete. The list's own failures are `errorMessage`. */
  protected readonly actionError = signal('');

  /**
   * The verdict from a spreadsheet that came with a new municipality.
   *
   * It is shown on the page rather than in the dialog because the dialog has
   * closed by then: the municipality was created, which is what the form was
   * for, and the readings are a separate answer that deserves room. Cleared
   * by the next action, or by hand.
   */
  protected readonly importReport = signal<MetricImportResponse | null>(null);

  /**
   * What is in the search box, which runs ahead of what is in the URL.
   *
   * A `linkedSignal` rather than a plain one so that arriving on
   * `?search=kouga`, or going back to it, fills the box: it re-reads its
   * source whenever the route changes but still takes local writes between
   * times.
   */
  protected readonly searchDraft = linkedSignal(() => this.filter().search);

  protected readonly errorMessage = computed(() => {
    const error = this.resource.error();

    return error
      ? apiErrorMessage(error, 'The register could not be loaded. Please try again.')
      : null;
  });

  /**
   * Whether the pager is worth drawing.
   *
   * A filter that matches nothing still reports one page, and a pager
   * showing a lone disabled "1" under an empty table is noise.
   */
  protected readonly showsPager = computed(() => (this.meta()?.totalPages ?? 1) > 1);

  constructor() {
    // Navigating on every keystroke would put a history entry behind each
    // letter and fire a request for each one too. The timer is cleared on
    // the next keystroke, so only the pause at the end of typing navigates.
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

  protected selectProvince(value: string): void {
    this.navigate({ province: value || null, page: 1 });
  }

  protected selectType(value: string): void {
    this.navigate({ type: value || null, page: 1 });
  }

  protected selectStatus(value: string): void {
    this.navigate({
      status: (value || null) as AdminMunicipalityFilter['status'],
      page: 1,
    });
  }

  protected goToPage(page: number): void {
    this.navigate({ page });
  }

  protected dismissReport(): void {
    this.importReport.set(null);
  }

  protected async create(): Promise<void> {
    const ref = this.dialog.open<
      MunicipalityFormDialog,
      AdminMunicipalityRecord | null,
      MunicipalityFormResult
    >(MunicipalityFormDialog, {
      ...DIALOG_OPTIONS,
      data: null,
      ariaLabelledBy: 'municipality-form-heading',
    });

    const result = await firstValueFrom(ref.afterClosed());

    if (!result) {
      return;
    }

    this.importReport.set(result.import);
    this.written();
  }

  protected async edit(item: AdminMunicipalityRecord): Promise<void> {
    const ref = this.dialog.open<
      MunicipalityFormDialog,
      AdminMunicipalityRecord | null,
      MunicipalityFormResult
    >(MunicipalityFormDialog, {
      ...DIALOG_OPTIONS,
      data: item,
      ariaLabelledBy: 'municipality-form-heading',
    });

    if (await firstValueFrom(ref.afterClosed())) {
      this.written();
    }
  }

  /**
   * Upload a year of readings for a municipality already in the register.
   *
   * The dialog keeps the verdict on screen and closes when it is read, so
   * the list only reloads when something was actually written.
   */
  protected async importData(item: AdminMunicipalityRecord): Promise<void> {
    const ref = this.dialog.open<ImportDataDialog, AdminMunicipalityRecord, boolean>(
      ImportDataDialog,
      { ...DIALOG_OPTIONS, data: item, ariaLabelledBy: 'import-data-heading' },
    );

    if (await firstValueFrom(ref.afterClosed())) {
      this.written();
    }
  }

  /**
   * Put a municipality on the public register, or take it off, after asking.
   *
   * The counterpart to deleting, and the right answer for almost every case
   * of "remove this": the row, its readings and its scores all stay, and the
   * municipality simply stops appearing anywhere a visitor can reach. That
   * includes every dashboard assigned it, which is why it asks.
   */
  protected async togglePublished(item: AdminMunicipalityRecord): Promise<void> {
    if (this.pendingId() !== null) {
      return;
    }

    const isPublished = !item.isPublished;
    const confirmed = await this.confirmation.ask(
      isPublished
        ? {
            title: 'Publish this municipality?',
            facts: municipalityFacts(item),
            body: 'It appears on the public register and on the dashboards of every account assigned it, with whatever readings and scores it already has.',
            confirmLabel: 'Publish',
          }
        : {
            title: 'Unpublish this municipality?',
            facts: municipalityFacts(item),
            body: 'It disappears from the public register and from every dashboard at once. Its readings, scores and history are kept, and it can be published again at any time.',
            confirmLabel: 'Unpublish',
            tone: 'danger',
          },
    );

    if (!confirmed) {
      return;
    }

    this.pendingId.set(item.id);
    this.actionError.set('');

    try {
      await this.municipalities.update(item.id, { isPublished });
      this.written();
    } catch (error) {
      this.actionError.set(
        apiErrorMessage(
          error,
          `${item.name} could not be ${isPublished ? 'published' : 'unpublished'}. Please try again.`,
        ),
      );
    } finally {
      this.pendingId.set(null);
    }
  }

  /**
   * Delete a municipality outright, after asking.
   *
   * The API is the real guard: a 409 comes back the moment anything
   * references the row, because every reference either cascades through
   * `index_scope` or nulls, and a delete would otherwise take a year of
   * readings with it and say nothing. That message names what is in the way
   * and says to unpublish instead, so it is shown as it arrives rather than
   * replaced.
   */
  protected async remove(item: AdminMunicipalityRecord): Promise<void> {
    if (this.pendingId() !== null) {
      return;
    }

    const confirmed = await this.confirmation.ask({
      title: 'Delete this municipality?',
      facts: [
        ...municipalityFacts(item),
        { label: 'Readings', value: item.metricValueCount },
      ],
      body: 'This removes the register entry and the index scope every reading and score would hang off. It cannot be undone, and is meant for a code typed wrong or a duplicate.',
      note: 'To take a municipality off the public site, unpublish it instead. It stays here, keeps its readings, scores and history, and can be published again at any time. Deleting is only possible while nothing at all has been recorded against it.',
      confirmLabel: 'Delete permanently',
      tone: 'danger',
    });

    if (!confirmed) {
      return;
    }

    this.pendingId.set(item.id);
    this.actionError.set('');

    try {
      await this.municipalities.delete(item.id);
      this.written();
    } catch (error) {
      this.actionError.set(
        apiErrorMessage(error, `${item.name} could not be deleted.`),
      );
    } finally {
      this.pendingId.set(null);
    }
  }

  /**
   * Reload the table and the dashboard's own copy of the register.
   *
   * The table alone is not enough: the sidenav and the open overview hold
   * root resources of their own, and they would keep showing the register as
   * it was before this screen changed it.
   */
  private written(): void {
    this.resource.reload();
    this.current.refresh();
  }

  private navigate(changes: Partial<AdminMunicipalityFilter>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: adminMunicipalityQueryParams({ ...this.filter(), ...changes }),
    });
  }
}

/** Which municipality a row action is about, for the confirmation to name it. */
function municipalityFacts(item: AdminMunicipalityRecord) {
  return [
    { label: 'Name', value: item.name },
    { label: 'Code', value: item.demarcationCode },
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
  width: 'min(44rem, calc(100vw - 2rem))',
  maxHeight: 'calc(100vh - 2rem)',
  autoFocus: 'first-tabbable',
  restoreFocus: true,
} as const;
