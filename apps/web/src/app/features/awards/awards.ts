import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { QuickLinks, type QuickLink } from '@social-contracts/shared/ui';
import { AwardsService } from '../../core/awards.service';
import { AwardCard } from './award-card/award-card';
import { FeaturedAward } from './featured-award/featured-award';

/** Where the page sends a visitor once they have read the awards. */
const NEXT_STEPS: readonly QuickLink[] = [
  {
    icon: 'pie_chart',
    title: 'Municipal Dashboards',
    body: 'Access up-to-date dashboards for any municipality in South Africa.',
    linkLabel: 'Explore',
    path: '/explore',
  },
  {
    icon: 'forum',
    title: 'Talk to Us',
    body: 'Questions about the index, a municipality or bundled access? Our team will get back to you.',
    linkLabel: 'Contact us',
    path: '/contact',
  },
];

/**
 * The Municipal Awards page: the provincial awards, then the overall one.
 *
 * There is no national ranking under them any more. The page recognises the
 * municipalities an analyst chose to celebrate; it does not number the rest.
 *
 * Which category fills which band is decided by `scope_basis` rather than by a
 * hardcoded `award_category.code`. An analyst can rename an award or add a
 * second provincial one without a deploy, and the page still knows that a
 * provincially scoped award is a grid of winners and a nationally scoped one
 * is the plate.
 */
@Component({
  selector: 'sc-awards',
  imports: [AwardCard, FeaturedAward, QuickLinks],
  templateUrl: './awards.html',
  styleUrl: './awards.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Awards {
  private readonly awards = inject(AwardsService);

  protected readonly nextSteps = NEXT_STEPS;
  protected readonly hasFailed = this.awards.hasFailed;
  protected readonly isLoading = this.awards.isLoading;

  /** The calendar year the awards are for, for example `2025`. */
  protected readonly periodLabel = computed(() => this.awards.period()?.label ?? '');

  /** Every provincially scoped award, in the order an analyst set. */
  protected readonly provincial = computed(() =>
    this.awards.categories().filter((category) => category.scopeBasis === 'provincial'),
  );

  /**
   * Whether there is an awards band to draw at all.
   *
   * A category with no winners still counts: that one says "not announced
   * yet", which is worth showing. What this rules out is the state before the
   * first import, when there are no categories either.
   */
  protected readonly hasWinners = computed(
    () => this.provincial().length > 0 || this.overall() !== null,
  );

  /**
   * The single overall winner.
   *
   * First placement of the first nationally scoped category. There is only one
   * such award in the design, and taking the first winner rather than all of
   * them is what keeps a second-place row from appearing on the plate.
   */
  protected readonly overall = computed(
    () =>
      this.awards
        .categories()
        .find((category) => category.scopeBasis === 'national')
        ?.winners.find((winner) => winner.placement === 1) ?? null,
  );
}
