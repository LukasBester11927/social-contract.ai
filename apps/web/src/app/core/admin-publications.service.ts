import { HttpClient, httpResource, type HttpResourceRef } from '@angular/common/http';
import { Injectable, inject, type Signal } from '@angular/core';
import type {
  AdminPublicationListResponse,
  AdminPublicationRecord,
} from '@social-contracts/shared/api-types';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from './api-base-url.token';
import {
  adminPublicationListUrl,
  type AdminPublicationFilter,
} from '../features/admin/publications/admin-publication-query';

/**
 * What the create and edit form collects, before it becomes a form body.
 *
 * Every value is what the editor meant, not what the wire carries: booleans
 * are booleans and an absent field is undefined. {@link toFormData} does the
 * flattening, so no component has to remember that multipart has no null.
 */
export interface PublicationFormValues {
  title?: string;
  slug?: string;
  abstract?: string;
  publicationType?: string;
  category?: string;
  publishedOn?: string;
  status?: string;
  requiresPurchase?: boolean;
  /** `reporting_period.label`, for example `2024/25`. */
  year?: string;
  /** `index_scope.slug`, when the document is about one place. */
  scope?: string;
  /** The PDF. Required when creating. */
  file?: File | null;
  cover?: File | null;
  /** Removes the existing cover. A new `cover` wins over it. */
  clearCover?: boolean;
}

/**
 * The admin side of the report library: drafts, archived rows and the
 * editing surface over both.
 *
 * Separate from `PublicationsService`, which is the public library. Keeping
 * them apart is what stops the access rule and the editing surface sharing a
 * function: this one gates nothing and serves every status, and that is only
 * safe because nothing but an admin screen calls it.
 */
@Injectable({ providedIn: 'root' })
export class AdminPublicationsService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  /**
   * An empty first page, so the table can read `items()` and `meta()` before
   * the first response lands without a null check on every line.
   */
  private static readonly empty: AdminPublicationListResponse = {
    items: [],
    meta: { page: 1, pageSize: 0, totalItems: 0, totalPages: 1 },
  };

  /**
   * One page of the management list, refetched whenever `filter` changes.
   *
   * @param filter Read inside the request computation, so callers pass the
   *   signal itself rather than its value.
   * @returns A resource whose value is an empty page until the first response.
   */
  list(
    filter: Signal<AdminPublicationFilter>,
  ): HttpResourceRef<AdminPublicationListResponse | undefined> {
    return httpResource<AdminPublicationListResponse>(
      () => adminPublicationListUrl(filter()),
      { defaultValue: AdminPublicationsService.empty },
    );
  }

  /**
   * Create a document. The PDF goes with it, in the same request.
   *
   * Not JSON plus a separate upload: that leaves a publication with nothing
   * to download whenever the second request never arrives, which is the state
   * `chk_publication_published` exists to make impossible.
   *
   * @throws HttpErrorResponse 409 when the slug is taken, 400 when `year` or
   *   `scope` names nothing. Both carry a message written for the editor.
   */
  async create(values: PublicationFormValues): Promise<AdminPublicationRecord> {
    return firstValueFrom(
      this.http.post<AdminPublicationRecord>('/admin/publications', toFormData(values)),
    );
  }

  /**
   * Change a document, and optionally replace either of its files.
   *
   * @throws HttpErrorResponse 422 when nothing was sent to change, since the
   *   endpoint refuses a PATCH that would do nothing rather than answering
   *   200 to a client with a typo in a field name.
   */
  async update(
    id: string,
    values: PublicationFormValues,
  ): Promise<AdminPublicationRecord> {
    return firstValueFrom(
      this.http.patch<AdminPublicationRecord>(
        `/admin/publications/${id}`,
        toFormData(values),
      ),
    );
  }

  /**
   * Fetch one of a publication's two files as a blob.
   *
   * The admin asset routes are staff only, so they answer 401 without the
   * bearer token, and a browser never sends one: `<img src>` and `<a href>`
   * do not go through `HttpClient`, which is where `authInterceptor` attaches
   * it. Anything on this screen that shows or saves a file therefore has to
   * fetch it here first and hand the browser an object URL.
   *
   * The public library does not have this problem, and must not be used to
   * work around it: `GET /publications/:slug/cover` is unauthenticated but
   * serves published rows only, so it 404s for exactly the drafts this screen
   * exists to show.
   *
   * @param url The asset's `url`, as the record carries it.
   * @returns The bytes. The caller owns the object URL it makes and has to
   *   revoke it, or the blob stays in memory for the life of the document.
   */
  async asset(url: string): Promise<Blob> {
    return firstValueFrom(
      this.http.get(this.withoutBase(url), { responseType: 'blob' }),
    );
  }

  /**
   * Strip the API base off an asset url before `HttpClient` sees it.
   *
   * The API builds these rooted at its own prefix, `/api/...`, so that a
   * public one drops straight into an `<img src>` with no client help.
   * `apiInterceptor` prefixes every relative url with that same base, so
   * handing one over unchanged asks for `/api/api/...` and gets a 404.
   */
  private withoutBase(url: string): string {
    return url.startsWith(this.baseUrl) ? url.slice(this.baseUrl.length) : url;
  }

  /**
   * Delete a draft uploaded by mistake.
   *
   * The one thing in this service that is not recoverable. Every route here
   * is admin only, and this one would stay that way if a content role
   * without user management ever came back.
   *
   * @throws HttpErrorResponse 409 when an entitlement or a product references
   *   the document. Deleting one somebody holds access to would cascade away
   *   the record that they hold it, so the API refuses and says to archive
   *   instead.
   */
  async delete(id: string): Promise<void> {
    await firstValueFrom(this.http.delete<void>(`/admin/publications/${id}`));
  }
}

/**
 * Flatten the form values into the `multipart/form-data` body the API reads.
 *
 * Three rules the endpoint's schema depends on, all of them easy to get wrong
 * by writing `formData.append(key, String(value))` in a loop:
 *
 * - `undefined` is left out entirely, because multipart has no null and no
 *   undefined. A key that is present with an empty value does not mean "not
 *   sent": on a PATCH it means "clear this".
 * - An empty string is therefore sent as-is, deliberately, which is how the
 *   abstract, category, date, year and scope are cleared.
 * - A boolean goes as `'true'` or `'false'`. The schema reads those strings;
 *   it cannot use `z.coerce.boolean()`, which is `Boolean(value)` and would
 *   make `'false'` true.
 */
function toFormData(values: PublicationFormValues): FormData {
  const body = new FormData();

  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null) {
      continue;
    }

    if (value instanceof File) {
      body.append(key, value, value.name);
    } else if (typeof value === 'boolean') {
      body.append(key, value ? 'true' : 'false');
    } else {
      body.append(key, value);
    }
  }

  return body;
}
