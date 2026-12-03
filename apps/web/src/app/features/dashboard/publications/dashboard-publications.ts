import { DatePipe } from '@angular/common';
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
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router } from '@angular/router';
import {
  PUBLICATION_CATEGORIES,
  type PublicationCard,
} from '@social-contracts/shared/api-types';
import { apiErrorMessage } from '../../../core/api-error';
import { PublicationsService } from '../../../core/publications.service';
import { Pager } from '../../publications/pager/pager';
import {
  DASHBOARD_PUBLICATIONS_PAGE_SIZE,
  publicationFilterFrom,
  publicationQueryParams,
  type PublicationFilter,
} from '../../publications/publication-query';
import { settledValue } from '../../../core/resource-value';

/** How long the page waits after a keystroke before it navigates. */
const SEARCH_DEBOUNCE_MS = 300;

/**
 * The report library as a signed-in reader sees it, beside the dashboard
 * sidebar.
 *
 * The same endpoint as the public `/publications` page, deliberately: one
 * rule decides who may open a document and it lives in `listPublications`, so
 * a second list route for signed-in readers would be a second place for that
 * rule to drift. What differs here is only the surroundings. A reader who has
 * reached the dashboard has an account and a confirmed address, which is the
 * floor for downloading anything, so the cards lead with the file rather than
 * with an invitation to sign in.
 *
 * The filter lives in the URL rather than in a field on this class, as it
 * does on the public page: a search worth running is a search worth being
 * able to go back to, and every control here navigates instead of assigning.
 *
 * `requiresPurchase` documents still show, locked. Nothing grants
 * entitlements yet, so today that lock never opens for anybody; hiding those
 * rows would mean the library quietly shrinks the moment an editor marks a
 * report paid.
 */
@Component({
  selector: 'sc-dashboard-publications',
  imports: [DatePipe, MatIconModule, MatTooltipModule, Pager],
  templateUrl: './dashboard-publications.html',
  styleUrls: ['../dashboard-screen.scss', './dashboard-publications.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardPublications {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly publications = inject(PublicationsService);

  protected readonly categories = PUBLICATION_CATEGORIES;

  private readonly params = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  protected readonly filter = computed(() => publicationFilterFrom(this.params()));

  private readonly resource = this.publications.list(
    this.filter,
    DASHBOARD_PUBLICATIONS_PAGE_SIZE,
  );

  protected readonly isLoading = this.resource.isLoading;
  protected readonly items = computed(
    () => settledValue(this.resource, undefined)?.items ?? [],
  );
  protected readonly meta = computed(
    () => settledValue(this.resource, undefined)?.meta,
  );

  /** Whichever document is being fetched, so only its own button waits. */
  protected readonly downloadingSlug = signal<string | null>(null);

  /** A failed download. The list's own failures are `errorMessage`. */
  protected readonly actionError = signal('');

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
   * A filter that matches nothing still reports one page, and a lone disabled
   * "1" under an empty grid is noise.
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

  protected selectCategory(value: string): void {
    this.navigate({ category: value || null, page: 1 });
  }

  protected goToPage(page: number): void {
    this.navigate({ page });
  }

  /**
   * Fetch a signed link for one report and send the browser to it.
   *
   * `canDownload` on the card is what draws this button, but it is only what
   * the list advertised: the API decides again at the door, so a 403 here is
   * a real answer rather than an impossible one, and it is shown as it
   * arrives because the message names the reason.
   *
   * The navigation has to happen in the same task the response resolves in,
   * not behind another await, or Safari treats it as a pop-up and blocks it.
   */
  protected async download(item: PublicationCard): Promise<void> {
    if (this.downloadingSlug() !== null) {
      return;
    }

    this.downloadingSlug.set(item.slug);
    this.actionError.set('');

    try {
      const { url } = await this.publications.download(item.slug);

      // `location.href`, not a new window: the object is served with
      // `Content-Disposition: attachment`, so the browser saves it and leaves
      // this page where it is.
      globalThis.location.href = url;
    } catch (error) {
      this.actionError.set(
        apiErrorMessage(error, `${item.title} could not be downloaded.`),
      );
    } finally {
      this.downloadingSlug.set(null);
    }
  }

  private navigate(change: Partial<PublicationFilter>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: publicationQueryParams({ ...this.filter(), ...change }),
    });
  }
}
