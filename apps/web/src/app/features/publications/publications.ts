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
import { ActivatedRoute, Router } from '@angular/router';
import { apiErrorMessage } from '../../core/api-error';
import { PublicationsService } from '../../core/publications.service';
import { CategoryRail } from './category-rail/category-rail';
import { Pager } from './pager/pager';
import { PublicationCardComponent } from './publication-card/publication-card';
import {
  publicationFilterFrom,
  publicationQueryParams,
  type PublicationFilter,
} from './publication-query';
import { settledValue } from '../../core/resource-value';

/** How long the page waits after a keystroke before it navigates. */
const SEARCH_DEBOUNCE_MS = 300;

/**
 * The report library: search, categories, results, pager.
 *
 * The filter lives in the URL, not in a field on this class. A library is
 * something people link each other to, and the back button should walk back
 * through the categories somebody clicked rather than leaving the page
 * entirely. Every control here navigates, and the route is the only source of
 * truth; the resource refetches because its request computation reads it.
 */
@Component({
  selector: 'sc-publications',
  imports: [CategoryRail, Pager, PublicationCardComponent],
  templateUrl: './publications.html',
  styleUrl: './publications.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Publications {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly publications = inject(PublicationsService);

  private readonly params = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  protected readonly filter = computed(() => publicationFilterFrom(this.params()));

  private readonly resource = this.publications.list(this.filter);

  protected readonly isLoading = this.resource.isLoading;
  protected readonly items = computed(
    () => settledValue(this.resource, undefined)?.items ?? [],
  );
  protected readonly meta = computed(
    () => settledValue(this.resource, undefined)?.meta,
  );

  /**
   * What is in the search box, which runs ahead of what is in the URL.
   *
   * A `linkedSignal` rather than a plain one so that arriving on
   * `?search=audit`, or going back to it, fills the box: it re-reads its source
   * whenever the route changes but still takes local writes between times.
   */
  protected readonly searchDraft = linkedSignal(() => this.filter().search);

  /** The slug whose link is being fetched, or null when nothing is. */
  protected readonly downloading = signal<string | null>(null);

  /** Why the last download attempt failed. Cleared when another is started. */
  protected readonly downloadError = signal<string | null>(null);

  protected readonly errorMessage = computed(() => {
    const error = this.resource.error();

    return error
      ? apiErrorMessage(error, 'The library could not be loaded. Please try again.')
      : null;
  });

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
        () => this.apply({ search: draft, page: 1 }),
        SEARCH_DEBOUNCE_MS,
      );
      onCleanup(() => clearTimeout(timer));
    });
  }

  /**
   * Fetch a signed link for one document and send the browser to it.
   *
   * The navigation has to happen in the same task the response resolves in,
   * not behind another await, or Safari treats it as a pop-up and blocks it.
   *
   * A failure lands above the list rather than replacing it. The most likely
   * reason by far is an expired session, in which case everything else on the
   * page is still worth looking at.
   */
  protected async onDownload(slug: string): Promise<void> {
    this.downloading.set(slug);
    this.downloadError.set(null);

    try {
      const { url } = await this.publications.download(slug);

      // `location.href`, not a new window: the object is served with
      // `Content-Disposition: attachment`, so the browser saves it and leaves
      // this page where it is.
      globalThis.location.href = url;
    } catch (error) {
      this.downloadError.set(
        apiErrorMessage(error, 'That document could not be fetched. Please try again.'),
      );
    } finally {
      this.downloading.set(null);
    }
  }

  protected onCategory(category: string | null): void {
    this.apply({ category, page: 1 });
  }

  protected onPage(page: number): void {
    this.apply({ page });
  }

  /**
   * Writes a change to the filter into the address bar.
   *
   * `replaceUrl` while typing would be kinder to the history stack, but the
   * debounce already collapses a word into one entry, and a search worth
   * running is a search worth being able to go back to.
   */
  private apply(change: Partial<PublicationFilter>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: publicationQueryParams({ ...this.filter(), ...change }),
    });
  }
}
