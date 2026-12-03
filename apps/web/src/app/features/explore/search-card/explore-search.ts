import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { Router } from '@angular/router';
import { LookupsService } from '../../../core/lookups.service';
import { PillarGuideService } from '../../../core/pillar-guide.service';
import {
  EMPTY_FILTER,
  exploreQueryParams,
  type ExploreSort,
  type MunicipalityFilter,
  type MunicipalityTypeFilter,
} from './explore-query';

/** `EXPLORE_SORTS`, with visitor-facing labels. No score orders, by design. */
const SORT_OPTIONS: readonly { value: ExploreSort; label: string }[] = [
  { value: 'name_asc', label: 'Name, A to Z' },
  { value: 'name_desc', label: 'Name, Z to A' },
];

/**
 * Municipal Structures Act categories. Hard-coded rather than read from
 * `/api/lookups`: they are the three values the `type` parameter accepts, they
 * have not changed since 1998, and the segmented control would collapse to a
 * lone "All" button if the lookups request were slow or failed.
 */
const TYPE_SEGMENTS: readonly { value: MunicipalityTypeFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'local', label: 'Local' },
  { value: 'metro', label: 'Metro' },
];

/**
 * The search card: a name search, the type segments, a province menu and a
 * sort menu. There is no score filter: Explore lists municipalities, it does
 * not sort them into a league table.
 *
 * It heads both the home page and Explore, which is why it is neither's. On
 * the home page it starts empty and sends the visitor to Explore; on Explore
 * it opens on whatever the URL already says and re-navigates in place.
 *
 * Nothing is fetched here and nothing is held across a navigation. Submitting
 * writes the filters into the URL, so a search is shareable and the back
 * button returns to the previous one.
 */
@Component({
  selector: 'sc-explore-search',
  imports: [MatIconModule, MatMenuModule],
  templateUrl: './explore-search.html',
  styleUrl: './explore-search.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExploreSearch {
  private readonly router = inject(Router);
  private readonly pillarGuide = inject(PillarGuideService);
  protected readonly lookups = inject(LookupsService);

  /**
   * What the card should open on, for the page that reads the same filter out
   * of the URL.
   *
   * Every control below is a `linkedSignal` off this, so the card is editable
   * but is reset by a navigation it did not make: the back button, a "View
   * all" link on a province rail, or a filter cleared from the results header
   * all put the card back in step with the list beside it.
   */
  readonly initial = input<MunicipalityFilter>(EMPTY_FILTER);

  protected readonly typeSegments = TYPE_SEGMENTS;
  protected readonly sortOptions = SORT_OPTIONS;

  protected readonly search = linkedSignal(() => this.initial().search);
  protected readonly type = linkedSignal(() => this.initial().type);
  protected readonly province = linkedSignal(() => this.initial().province);
  protected readonly sort = linkedSignal(() => this.initial().sort);

  protected readonly provinceLabel = computed(() => {
    const chosen = this.province();
    if (!chosen) return 'Province';
    return (
      this.lookups.provinces().find((p) => p.abbreviation === chosen)?.name ??
      'Province'
    );
  });

  protected readonly sortLabel = computed(() => {
    const chosen = this.sort();
    if (!chosen) return 'Sort';
    return SORT_OPTIONS.find((option) => option.value === chosen)?.label ?? 'Sort';
  });

  /**
   * Opens the pillar guide, which lists what each pillar measures.
   *
   * Not the four-step SCI walkthrough the footer opens: that one names the
   * pillars only behind info tips, and a visitor who asked to understand the
   * metrics wants the definitions in front of them.
   */
  protected openPillarGuide(): void {
    void this.pillarGuide.open();
  }

  protected onSearchInput(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }

  /**
   * `preventDefault` because this is a real `<form>`, which buys Enter-to-search
   * and the mobile keyboard's search key, but must not post anywhere.
   *
   * Always page one. The filters that were just submitted describe a different
   * list from the one being paged through, and page 9 of the old one is
   * somewhere unrelated or past the end of the new.
   */
  protected onSubmit(event: Event): void {
    event.preventDefault();
    void this.router.navigate(['/explore'], {
      queryParams: exploreQueryParams({
        search: this.search(),
        type: this.type(),
        province: this.province(),
        sort: this.sort(),
      }),
    });
  }
}
