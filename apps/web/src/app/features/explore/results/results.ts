import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { TablePagination } from '@social-contracts/shared/ui';
import { apiErrorMessage } from '../../../core/api-error';
import { MunicipalitiesService } from '../../../core/municipalities.service';
import { MunicipalityCard } from '../municipality-card/municipality-card';
import type { MunicipalityFilter } from '../search-card/explore-query';
import { settledValue } from '../../../core/resource-value';

/**
 * The filtered register: a count, a grid of cards and a pager.
 *
 * This replaces the browsing rails the moment any filter is set, rather than
 * sitting under them. A visitor who has just searched for "cape" is asking a
 * question, and answering it below nine rails of everything else is not an
 * answer.
 *
 * The filter and the page are inputs, not read from the router here. The page
 * above already has both, because the search card opens on them, and two
 * components reading the same query string is two places to get it wrong.
 */
@Component({
  selector: 'sc-explore-results',
  imports: [MunicipalityCard, TablePagination],
  templateUrl: './results.html',
  styleUrl: './results.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExploreResults {
  readonly filter = input.required<MunicipalityFilter>();
  readonly page = input.required<number>();

  readonly pageChange = output<number>();

  private readonly municipalities = inject(MunicipalitiesService);

  private readonly resource = this.municipalities.list(this.filter, this.page);

  protected readonly isLoading = this.resource.isLoading;
  protected readonly items = computed(
    () => settledValue(this.resource, undefined)?.items ?? [],
  );
  protected readonly meta = computed(
    () => settledValue(this.resource, undefined)?.meta,
  );

  /**
   * "12 municipalities", or the singular.
   *
   * The total across every page rather than the length of this one, because
   * the question the count answers is how much matched, not how much is on
   * screen.
   */
  protected readonly countLabel = computed(() => {
    const total = this.meta()?.totalItems ?? 0;
    return `${total} ${total === 1 ? 'municipality' : 'municipalities'}`;
  });

  protected readonly errorMessage = computed(() => {
    const error = this.resource.error();

    return error
      ? apiErrorMessage(error, 'These results could not be loaded. Please try again.')
      : null;
  });
}
