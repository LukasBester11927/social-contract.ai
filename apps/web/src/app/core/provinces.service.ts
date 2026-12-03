import { httpResource } from '@angular/common/http';
import { Injectable, computed } from '@angular/core';
import type { ProvinceStatsResponse } from '@social-contracts/shared/api-types';
import { settledValue } from './resource-value';

/**
 * `GET /api/provinces/stats`: the nine provinces with their score and
 * municipality counts.
 *
 * A single root resource, like `LookupsService`. Nine rows that only change
 * when a reporting period is published, served with five minutes of caching,
 * and wanted by Explore's Provincial Reports rail and the awards page alike.
 *
 * The default value is an empty response rather than `undefined`, so a rail
 * that has not loaded yet renders as nothing instead of throwing.
 */
@Injectable({ providedIn: 'root' })
export class ProvincesService {
  private static readonly empty: ProvinceStatsResponse = {
    period: null,
    provinces: [],
  };

  private readonly resource = httpResource<ProvinceStatsResponse>(
    () => '/provinces/stats',
    { defaultValue: ProvincesService.empty },
  );

  private readonly data = computed(() =>
    settledValue(this.resource, ProvincesService.empty),
  );

  readonly isLoading = this.resource.isLoading;
  readonly hasFailed = computed(() => this.resource.status() === 'error');

  /**
   * In the client's `display_order`, as the endpoint sends them. Empty before
   * the first load.
   */
  readonly provinces = computed(() => this.data().provinces);
  /** The period the scores came from, or null before the first load. */
  readonly period = computed(() => this.data().period);
}
