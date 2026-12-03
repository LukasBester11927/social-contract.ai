import { httpResource } from '@angular/common/http';
import { Injectable, computed } from '@angular/core';
import type { AwardsResponse } from '@social-contracts/shared/api-types';
import { settledValue } from './resource-value';

/**
 * `GET /api/awards`, the winners for the latest published period.
 *
 * One resource on the root injector, as `LookupsService` is. The awards page
 * is the only screen that reads it today, but the response is small, it is
 * cached publicly for five minutes, and a visitor who walks away and comes
 * back should not pay for it twice.
 *
 * No period parameter yet. The endpoint accepts `year`, and the design has no
 * control for choosing one: the page shows the current awards. Add an input
 * here on the day it grows a year picker.
 */
@Injectable({ providedIn: 'root' })
export class AwardsService {
  private static readonly empty: AwardsResponse = { period: null, categories: [] };

  private readonly resource = httpResource<AwardsResponse>(() => '/awards', {
    defaultValue: AwardsService.empty,
  });

  private readonly data = computed(() =>
    settledValue(this.resource, AwardsService.empty),
  );

  readonly isLoading = this.resource.isLoading;
  readonly hasFailed = computed(() => this.resource.status() === 'error');

  /** The period the winners belong to, or null before the first import. */
  readonly period = computed(() => this.data().period);

  /**
   * Every category, in the order an analyst put them in.
   *
   * Categories with no winners are included, because the endpoint returns them
   * that way on purpose: the page keeps its shape before the first import
   * rather than looking as though the site has fewer awards than it does.
   */
  readonly categories = computed(() => this.data().categories);
}
