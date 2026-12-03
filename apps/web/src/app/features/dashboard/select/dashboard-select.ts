import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router } from '@angular/router';
import { TablePagination } from '@social-contracts/shared/ui';
import { apiErrorMessage } from '../../../core/api-error';
import { LookupsService } from '../../../core/lookups.service';
import { MunicipalitiesService } from '../../../core/municipalities.service';
import { MunicipalityCard } from '../../explore/municipality-card/municipality-card';
import {
  EMPTY_DASHBOARD_SELECT_FILTER,
  dashboardSelectFilterFrom,
  dashboardSelectQueryParams,
  isDashboardSelectFiltered,
  type DashboardSelectFilter,
} from './dashboard-select-query';
import { settledValue } from '../../../core/resource-value';

/** How long the page waits after a keystroke before it navigates. */
const SEARCH_DEBOUNCE_MS = 300;

/**
 * `/dashboard`: the municipalities the caller may open, as cards, each linking
 * to that municipality's own `/dashboard/:code`. Every one in the register,
 * since access stopped being granted per account.
 *
 * Shown however many there are, one included, so arriving at an overview is
 * always a choice somebody made rather than the picker appearing only once
 * there is more than one option to weigh.
 *
 * Alphabetical, and twelve to a page. For a while it was ranked, strongest
 * first, on the theory that the grid answers which municipalities are worth
 * opening. The site no longer ranks municipalities against each other, and a
 * picker that opens on a podium says the opposite, so it is back in name
 * order: the order somebody looking for a particular municipality expects.
 * Paging alone does not get them there at 257, which is what the filter row
 * above the grid is for: a name or code search and the type and province
 * filters Explore has, all applied by the API rather than to the page already
 * on screen. There is no score filter, for the reason there is no ranking.
 *
 * It holds its own resource rather than sharing `CurrentMunicipalityService`'s
 * with the sidebar's "Municipal Dashboards" group. Both are alphabetical, but
 * the rail is navigation and wants every municipality at once, while the grid
 * pages and filters. Doing either to the shared response would have done it
 * to the rail too, leaving a nav list that showed rows 13 to 24 with no
 * control to say so. The cost is a second request for one screen, and the two
 * cannot drift on anything that matters because both are the same cards off
 * the same endpoint.
 *
 * The page and the filters live in the URL rather than in signals here, so a
 * reload, a bookmark and the back button all land where the visitor was.
 */
@Component({
  selector: 'sc-dashboard-select',
  imports: [MatIconModule, MunicipalityCard, TablePagination],
  templateUrl: './dashboard-select.html',
  styleUrls: ['../dashboard-screen.scss', './dashboard-select.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardSelect {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly municipalities = inject(MunicipalitiesService);
  protected readonly lookups = inject(LookupsService);

  private readonly params = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  protected readonly filter = computed(() => dashboardSelectFilterFrom(this.params()));
  protected readonly isFiltered = computed(() =>
    isDashboardSelectFiltered(this.filter()),
  );

  private readonly resource = this.municipalities.minePage(this.filter);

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
   * A `linkedSignal` so that arriving on `?search=cape`, going back to it, or
   * clearing the filters fills or empties the box, while it still takes the
   * visitor's keystrokes in between.
   */
  protected readonly searchDraft = linkedSignal(() => this.filter().search);

  /**
   * Nothing came back and nothing was asked to be left out: the register
   * itself is empty.
   *
   * `totalItems` rather than the length of this page, or page 9 of a register
   * that has since shrunk would tell the visitor nothing has been published
   * yet. Distinct from still loading: a page waiting on the network is not the
   * same state as a register with nothing in it.
   */
  protected readonly hasNone = computed(
    () =>
      !this.isLoading() && !this.isFiltered() && (this.meta()?.totalItems ?? 0) === 0,
  );

  /**
   * Nothing came back because of what the visitor chose. Told apart from
   * {@link hasNone} because the remedy is theirs: telling somebody who has
   * just searched for a typo that nothing has been published is false.
   */
  protected readonly hasNoMatch = computed(
    () =>
      !this.isLoading() && this.isFiltered() && (this.meta()?.totalItems ?? 0) === 0,
  );

  /** "12 municipalities", or the singular. Across every page, not this one. */
  protected readonly countLabel = computed(() => {
    const total = this.meta()?.totalItems ?? 0;
    return `${total} ${total === 1 ? 'municipality' : 'municipalities'}`;
  });

  protected readonly errorMessage = computed(() => {
    const error = this.resource.error();

    return error
      ? apiErrorMessage(
          error,
          'These dashboards could not be loaded. Please try again.',
        )
      : null;
  });

  constructor() {
    // Navigating on every keystroke would put a history entry behind each
    // letter and fire a request for each one too. The timer is cleared on the
    // next keystroke, so only the pause at the end of typing navigates.
    //
    // Compared trimmed, because the URL is: typing a trailing space would
    // otherwise navigate to the URL already showing.
    effect((onCleanup) => {
      const draft = this.searchDraft();

      if (draft.trim() === this.filter().search.trim()) {
        return;
      }

      const timer = setTimeout(
        () => this.navigate({ search: draft, page: 1 }),
        SEARCH_DEBOUNCE_MS,
      );

      onCleanup(() => clearTimeout(timer));
    });
  }

  protected dashboardPath(code: string): string {
    return `/dashboard/${code}`;
  }

  /**
   * Every filter change goes back to page one. Page 9 of the old list is
   * somewhere unrelated in the new one, or past its end.
   */
  protected selectType(value: string): void {
    this.navigate({ type: value || null, page: 1 });
  }

  protected selectProvince(value: string): void {
    this.navigate({ province: value || null, page: 1 });
  }

  /**
   * The box is emptied by hand as well. Text still waiting on the debounce has
   * not reached the URL, so the `linkedSignal` would see no change to reset
   * on and the timer would put the search straight back.
   */
  protected clearFilters(): void {
    this.searchDraft.set('');
    this.navigate(EMPTY_DASHBOARD_SELECT_FILTER);
  }

  protected onPage(page: number): void {
    this.navigate({ page });
  }

  /**
   * Writes the URL and lets the resource follow it, never the other way round.
   *
   * Merged over the URL's filter rather than the search box, so picking a
   * province mid-word does not quietly submit half a search: the debounce
   * still owns that.
   */
  private navigate(change: Partial<DashboardSelectFilter>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: dashboardSelectQueryParams({ ...this.filter(), ...change }),
    });
  }
}
