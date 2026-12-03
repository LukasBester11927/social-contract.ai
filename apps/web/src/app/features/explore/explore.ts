import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BrandText } from '../../layout/brand/brand-text';
import { MunicipalitiesService } from '../../core/municipalities.service';
import { RecentlyViewedStore } from '../../core/recently-viewed';
import { CardRail } from './card-rail/card-rail';
import { MunicipalityCard } from './municipality-card/municipality-card';
import { PurchasePlate } from './purchase-plate/purchase-plate';
import { ExploreResults } from './results/results';
import { ExploreSearch } from './search-card/explore-search';
import {
  exploreFilterFrom,
  explorePageFrom,
  exploreQueryParams,
  isExploreFiltered,
} from './search-card/explore-query';
import { BandSpread } from './showroom/band-spread/band-spread';
import { FeatureRow } from './showroom/feature-row/feature-row';
import { PortalPreviews } from './showroom/portal-previews/portal-previews';
import { ProvinceContext } from './showroom/province-context/province-context';
import { RegisterGlance } from './showroom/register-glance/register-glance';
import { ScorecardPreview } from './showroom/scorecard-preview/scorecard-preview';
import { settledValue } from '../../core/resource-value';

const SCORECARD_POINTS = [
  'Score, band and movement for the latest period',
  'Population and households for scale',
  'Pillar-by-pillar scores in the portal',
];

const PROVINCE_POINTS = [
  'Assessed provincial score beside the municipal average',
  'How much of each province has been scored',
  'Open any province to see its municipalities',
];

/** The sentence under the heading. */
const LEAD =
  'The methodology behind social-contract.ai is founded on the conviction that stronger institutions create greater economic opportunities, which in turn lead to better lives for citizens.';

/** The page heading, phrase by phrase. The template draws the arrows between. */
const HEADLINE = ['Stronger Institutions', 'Economic Opportunity', 'Better Lives'];

/** What the platform is, told in three steps under the search card. */
const ABOUT = [
  {
    icon: 'account_balance',
    title: 'Municipal Intelligence',
    body: "Our first application focuses on South Africa's 257 municipalities, where quality of governance directly impacts economic competitiveness and quality of life.",
  },
  {
    icon: 'smart_toy',
    title: 'AI Agents',
    body: "Over the past 3+ years, we've developed specialised governance AI agents trained on 10,000s of pages of legislation, regulations, by-laws, financial statements, annual reports, integrated development plans, spatial development frameworks and other public-sector data covering South Africa's 257 municipalities.",
  },
  {
    icon: 'pie_chart',
    title: 'Municipal Dashboards',
    body: 'Our specialised AI ingestion, analysis and review agents transform vast volumes of public-sector data into standardised municipal intelligence dashboards, enabling government executives, businesses, investors and citizens to identify economic opportunities, assess governance performance, anticipate risks and make better-informed decisions.',
  },
] as const;

const BAND_POINTS = [
  'Four bands, each with a published score range',
  'Counts update with every upload',
  'A distribution, not a ranking',
];

/**
 * Explore: the way into the register, in two states.
 *
 * With no filter set it is a showroom: a strip of headline figures, then one
 * row per feature of the platform, each beside a preview of it. The previews
 * that can be live are live, drawn from the same public endpoints as the rest
 * of the site; the ones behind sign-in are sketches and say so. Set any filter
 * and the showroom gives way to a results grid, because a visitor who has
 * just searched is asking a question and a tour is not an answer to it.
 *
 * It used to be ten rails of cards, one per province and one of provinces.
 * The province previews link into the same filtered lists those rails'
 * "View all" did. The band preview no longer links anywhere, because Explore
 * no longer filters by score.
 *
 * The filter lives in the URL and nowhere else. The search card opens on it,
 * the results read it, and every control navigates rather than assigning to a
 * field, so a filtered list is a thing to send someone and the back button
 * walks back through the filters that were picked rather than leaving the page.
 */
@Component({
  selector: 'sc-explore',
  imports: [
    BandSpread,
    BrandText,
    CardRail,
    ExploreResults,
    ExploreSearch,
    FeatureRow,
    MatIconModule,
    MunicipalityCard,
    PortalPreviews,
    ProvinceContext,
    PurchasePlate,
    RegisterGlance,
    RouterLink,
    ScorecardPreview,
  ],
  templateUrl: './explore.html',
  styleUrl: './explore.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Explore {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly municipalities = inject(MunicipalitiesService);
  private readonly recentlyViewed = inject(RecentlyViewedStore);

  private readonly params = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  protected readonly filter = computed(() => exploreFilterFrom(this.params()));
  protected readonly page = computed(() => explorePageFrom(this.params()));
  protected readonly isFiltered = computed(() => isExploreFiltered(this.filter()));

  protected readonly scorecardPoints = SCORECARD_POINTS;
  protected readonly provincePoints = PROVINCE_POINTS;
  protected readonly bandPoints = BAND_POINTS;
  protected readonly headline = HEADLINE;
  protected readonly lead = LEAD;
  protected readonly about = ABOUT;

  private readonly recentResource = this.municipalities.byCodes(
    this.recentlyViewed.codes,
  );

  /**
   * Recently viewed, newest first.
   *
   * Re-ordered here because the endpoint answers `codes=` in its own sort
   * order, which has nothing to do with the order they were looked at in.
   * Codes with no row are dropped rather than left as gaps: a municipality can
   * leave the register between one visit and the next.
   */
  protected readonly recent = computed(() => {
    const items = settledValue(this.recentResource, undefined)?.items ?? [];

    return this.recentlyViewed
      .codes()
      .map((code) => items.find((item) => item.code === code))
      .filter((item) => item !== undefined);
  });

  /**
   * Paging keeps every filter and changes only the page, so the pager cannot
   * quietly widen or narrow the list it is paging through.
   */
  protected onPage(page: number): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: exploreQueryParams(this.filter(), page),
    });
  }
}
