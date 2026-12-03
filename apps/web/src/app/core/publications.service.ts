import { HttpClient, httpResource, type HttpResourceRef } from '@angular/common/http';
import { Injectable, inject, type Signal } from '@angular/core';
import type {
  PublicationDownloadResponse,
  PublicationListResponse,
} from '@social-contracts/shared/api-types';
import { firstValueFrom } from 'rxjs';
import {
  publicationListUrl,
  PUBLICATIONS_PAGE_SIZE,
  type PublicationFilter,
} from '../features/publications/publication-query';
import { AuthService } from './auth.service';

/** `GET /api/publications`, the report library. */
@Injectable({ providedIn: 'root' })
export class PublicationsService {
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);

  /**
   * An empty first page, so a template can read `items()` and `meta()` before
   * the first response lands without a null check on every line.
   */
  private static readonly empty: PublicationListResponse = {
    items: [],
    meta: { page: 1, pageSize: PUBLICATIONS_PAGE_SIZE, totalItems: 0, totalPages: 1 },
  };

  /**
   * One page of the library, refetched whenever `filter` changes.
   *
   * Unlike `LookupsService` this is not a single shared resource: the query is
   * page state, so the resource belongs to whoever is showing it.
   *
   * The endpoint sends `Cache-Control: private` and varies on `Authorization`,
   * because a signed-in caller gets download links for what they have bought.
   * Nothing here may cache across visitors.
   *
   * @param filter Read inside the request computation, so callers pass the
   *   signal itself rather than its value.
   * @param pageSize How many cards this screen draws. Defaults to the public
   *   page's five; the dashboard library asks for its own grid's worth.
   * @returns A resource whose value is an empty page until the first response.
   */
  list(
    filter: Signal<PublicationFilter>,
    pageSize: number = PUBLICATIONS_PAGE_SIZE,
  ): HttpResourceRef<PublicationListResponse | undefined> {
    return httpResource<PublicationListResponse>(
      () => {
        // Read for the dependency, not for the URL, which does not change.
        //
        // Downloading needs an account, so every card comes back locked
        // without a bearer token. `AuthService` does not restore the session
        // until something asks, and the site header starts that without
        // waiting, so on a cold load of this page the first request usually
        // goes out before the token exists. Reading the token here means the
        // page fetches again the moment it arrives, and a signed-in visitor
        // stops seeing their own library behind a login button.
        //
        // An anonymous visitor never pays for this: their token stays null, so
        // the computation does not re-run and there is no second request.
        this.auth.token();

        return publicationListUrl(filter(), pageSize);
      },
      { defaultValue: PublicationsService.empty },
    );
  }

  /**
   * Ask for a link to one document.
   *
   * A request rather than a link on the card, because the access token lives
   * in a signal and is attached by `authInterceptor`: a plain `<a href>` would
   * navigate with no Authorization header and be refused. The caller sends the
   * browser to the `url` that comes back, which is signed for this account and
   * expires in minutes.
   *
   * @throws HttpErrorResponse 403 when the document is paywalled and this
   *   account has not bought it, 404 when no published document has that slug.
   */
  download(slug: string): Promise<PublicationDownloadResponse> {
    return firstValueFrom(
      this.http.get<PublicationDownloadResponse>(`/publications/${slug}/download`),
    );
  }
}
