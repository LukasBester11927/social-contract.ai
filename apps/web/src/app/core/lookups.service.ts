import { httpResource } from '@angular/common/http';
import { Injectable, computed } from '@angular/core';
import type { LookupsResponse } from '@social-contracts/shared/api-types';
import { settledValue } from './resource-value';

/**
 * Reference data for the filter rows: provinces, score bands, published
 * reporting periods, pillars and the metric catalogue.
 *
 * One `httpResource` on the root injector, so the several screens that need a
 * province list share a single request and the browser cache covers the rest
 * (the endpoint sends `Cache-Control: public, max-age=300`).
 *
 * The default value is an empty response rather than `undefined`. Callers then
 * read `provinces()` without a null check, and a filter menu that has not
 * loaded yet renders as empty instead of throwing.
 */
@Injectable({ providedIn: 'root' })
export class LookupsService {
  private static readonly empty: LookupsResponse = {
    provinces: [],
    municipalityTypes: [],
    scoreBands: [],
    reportingPeriods: [],
    pillars: [],
    metricDefinitions: [],
    indexScopes: [],
  };

  // Relative: `apiInterceptor` prefixes the API base, which is already `/api`.
  private readonly resource = httpResource<LookupsResponse>(() => '/lookups', {
    defaultValue: LookupsService.empty,
  });

  /** The response, or the empty one while the last load has failed. */
  private readonly data = computed(() =>
    settledValue(this.resource, LookupsService.empty),
  );

  readonly isLoading = this.resource.isLoading;
  readonly hasFailed = computed(() => this.resource.status() === 'error');

  readonly provinces = computed(() => this.data().provinces);
  /** Metro, local and district, with the Municipal Structures Act letter. */
  readonly municipalityTypes = computed(() => this.data().municipalityTypes);
  readonly scoreBands = computed(() => this.data().scoreBands);
  /** The weighted pillars the index is built from. Empty before the first load. */
  readonly pillars = computed(() => this.data().pillars);
  /**
   * Each pillar's one-line definition, by `pillar.code`, for the info tooltip
   * beside its name. A pillar with no description has no entry, so a caller
   * draws no tooltip rather than an empty one.
   */
  readonly pillarDefinitions = computed(
    () =>
      new Map(
        this.pillars().flatMap((pillar) =>
          pillar.description ? [[pillar.code, pillar.description] as const] : [],
        ),
      ),
  );
  /** Newest first, per the endpoint. */
  readonly reportingPeriods = computed(() => this.data().reportingPeriods);
  /** The period the filter row should preselect, or undefined before load. */
  readonly currentPeriod = computed(() =>
    this.reportingPeriods().find((period) => period.isCurrent),
  );

  /**
   * Every place a document can be filed under: the country, the provinces,
   * then the municipalities, each group by name. Empty before the first load.
   */
  readonly indexScopes = computed(() => this.data().indexScopes);
}
