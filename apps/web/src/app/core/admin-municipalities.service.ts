import { HttpClient, httpResource, type HttpResourceRef } from '@angular/common/http';
import { Injectable, inject, type Signal } from '@angular/core';
import type {
  AdminMunicipalityCreateResponse,
  AdminMunicipalityListResponse,
  AdminMunicipalityRecord,
  MetricImportResponse,
} from '@social-contracts/shared/api-types';
import { firstValueFrom } from 'rxjs';
import {
  adminMunicipalityListUrl,
  type AdminMunicipalityFilter,
} from '../features/admin/municipalities/admin-municipality-query';

/**
 * What the create form collects, before it becomes a form body.
 *
 * Every value is what the administrator meant, not what the wire carries:
 * numbers are numbers and an absent field is undefined. {@link toFormData}
 * does the flattening, so no component has to remember that multipart has no
 * null.
 */
export interface MunicipalityCreateValues {
  name: string;
  demarcationCode: string;
  /** `province.code` or its two-letter abbreviation. */
  province: string;
  /** `municipality_type.code`. */
  type: string;
  slug?: string;
  district?: string;
  seatTown?: string;
  websiteUrl?: string;
  mapUrl?: string;
  latitude?: number;
  longitude?: number;
  population?: number;
  householdCount?: number;
  summary?: string;
  isPublished?: boolean;
  /** First day `data` covers, `YYYY-MM-DD`. Required when `data` is attached. */
  periodStart?: string;
  /** Last day `data` covers, inclusive. Required when `data` is attached. */
  periodEnd?: string;
  /** The spreadsheet of readings, when there is one ready. */
  data?: File | null;
}

/**
 * What the edit form sends.
 *
 * JSON rather than a form body, so null means "clear this" and undefined
 * means "leave alone". Neither the demarcation code nor the slug is here:
 * both are public identifiers and the API does not accept them on a PATCH.
 */
export interface MunicipalityUpdateValues {
  name?: string;
  province?: string;
  type?: string;
  district?: string | null;
  seatTown?: string | null;
  websiteUrl?: string | null;
  mapUrl?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  population?: number | null;
  householdCount?: number | null;
  summary?: string | null;
  isPublished?: boolean;
}

/**
 * The register as its administrators work it: the drafts as well as the live
 * rows, and the surface for adding to it.
 *
 * Separate from `MunicipalitiesService`, which is the public register and
 * the dashboards' own list. Keeping them apart is what stops the visibility
 * rule and the editing surface sharing a function: this one shows every row
 * and is only safe because nothing but an admin screen calls it.
 */
@Injectable({ providedIn: 'root' })
export class AdminMunicipalitiesService {
  private readonly http = inject(HttpClient);

  /**
   * An empty first page, so the table can read `items()` and `meta()` before
   * the first response lands without a null check on every line.
   */
  private static readonly empty: AdminMunicipalityListResponse = {
    items: [],
    meta: { page: 1, pageSize: 0, totalItems: 0, totalPages: 1 },
  };

  /**
   * One page of the register, refetched whenever `filter` changes.
   *
   * @param filter Read inside the request computation, so callers pass the
   *   signal itself rather than its value.
   * @returns A resource whose value is an empty page until the first response.
   */
  list(
    filter: Signal<AdminMunicipalityFilter>,
  ): HttpResourceRef<AdminMunicipalityListResponse | undefined> {
    return httpResource<AdminMunicipalityListResponse>(
      () => adminMunicipalityListUrl(filter()),
      { defaultValue: AdminMunicipalitiesService.empty },
    );
  }

  /**
   * Add a municipality, with its first year of readings when they are ready.
   *
   * Multipart because the spreadsheet comes with it. The answer carries the
   * import verdict beside the stored row, and a rejected file still leaves
   * the municipality behind: the form somebody filled in is worth keeping,
   * and a corrected sheet is uploaded again through {@link importMetrics}.
   *
   * @throws HttpErrorResponse 409 when the demarcation code or the slug is
   *   taken, 400 when the province, type or district names nothing, 422 when
   *   the dates are missing one half or run backwards.
   */
  async create(
    values: MunicipalityCreateValues,
  ): Promise<AdminMunicipalityCreateResponse> {
    return firstValueFrom(
      this.http.post<AdminMunicipalityCreateResponse>(
        '/admin/municipalities',
        toFormData(values),
      ),
    );
  }

  /**
   * Change a municipality's details, or take it on and off the register.
   *
   * @throws HttpErrorResponse 400 when nothing was sent to change, since the
   *   endpoint refuses a PATCH that would do nothing rather than answering
   *   200 to a client with a typo in a field name.
   */
  async update(
    id: string,
    values: MunicipalityUpdateValues,
  ): Promise<AdminMunicipalityRecord> {
    return firstValueFrom(
      this.http.patch<AdminMunicipalityRecord>(`/admin/municipalities/${id}`, values),
    );
  }

  /**
   * Upload a spreadsheet of readings for a municipality that already exists.
   *
   * The same endpoint the create route applies its optional file through, so
   * a first upload and a correction are one code path and one verdict shape.
   *
   * @param code The demarcation code, which is what this endpoint is keyed
   *   on rather than the id the others use.
   * @param period The first and last day the file covers, as the date inputs
   *   give them (`YYYY-MM-DD`).
   * @returns The verdict, `rejected` included. A refused file is a 200 here:
   *   the request did what was asked and which rows failed is the payload.
   *   `supersededPeriods` names what an applied upload replaced.
   */
  async importMetrics(
    code: string,
    period: { start: string; end: string },
    file: File,
  ): Promise<MetricImportResponse> {
    const body = new FormData();
    body.append('periodStart', period.start);
    body.append('periodEnd', period.end);
    body.append('file', file, file.name);

    return firstValueFrom(
      this.http.post<MetricImportResponse>(
        `/admin/municipalities/${code}/metrics/import`,
        body,
      ),
    );
  }

  /**
   * Remove a municipality that should never have been created.
   *
   * @throws HttpErrorResponse 409 when anything references it. The message
   *   names what and says to unpublish instead, so it is shown as it arrives
   *   rather than replaced.
   */
  async delete(id: string): Promise<void> {
    await firstValueFrom(this.http.delete<void>(`/admin/municipalities/${id}`));
  }
}

/**
 * Flatten the create values into the `multipart/form-data` body the API
 * reads.
 *
 * Only what is actually set goes in. A key present with an empty value does
 * not mean "not sent" to the schema, so appending every field in a loop
 * would send `latitude=` and `population=` for a form where neither was
 * filled in, and both are cleared rather than left alone. Booleans go as
 * `'true'` or `'false'`, which the schema reads as themselves;
 * `z.coerce.boolean()` could not, being `Boolean(value)`.
 */
function toFormData(values: MunicipalityCreateValues): FormData {
  const body = new FormData();

  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === '') {
      continue;
    }

    if (value instanceof File) {
      body.append(key, value, value.name);
    } else if (typeof value === 'boolean') {
      body.append(key, value ? 'true' : 'false');
    } else {
      body.append(key, String(value));
    }
  }

  return body;
}
