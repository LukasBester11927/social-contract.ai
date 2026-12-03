import type {
  PublicationDownloadResponse,
  PublicationListResponse,
} from '@social-contracts/shared/api-types';
import { Router } from 'express';
import { UnauthenticatedError } from '../errors/http-error';
import { optionalAuth, requireAuth, requireVerified } from '../middleware/require-auth';
import {
  publicationListSchema,
  publicationSlugSchema,
} from '../publications/publications.schemas';
import {
  listPublications,
  resolvePublicationDownload,
} from '../publications/publications.service';

/** Mounted at `/publications`. */
export const publicationsRouter: Router = Router();

/**
 * The report library. `optionalAuth` because the list is public but the
 * documents are not: a signed-in caller gets `canDownload` on a free document
 * and on anything they have bought, an anonymous one gets locked cards and
 * nothing else.
 *
 * `private` caching and `Vary: Authorization` for the same reason. A shared
 * cache cannot see the token, and would happily hand one buyer's download
 * links to the next visitor.
 */
publicationsRouter.get('/', optionalAuth, async (req, res) => {
  const input = publicationListSchema.parse(req.query);
  const body: PublicationListResponse = await listPublications(input, req.auth?.userId);

  res.set('Cache-Control', 'private, max-age=60');
  res.set('Vary', 'Authorization');
  res.status(200).json(body);
});

/**
 * Ask for one document: a signed link, not the bytes.
 *
 * `requireAuth` and `requireVerified` rather than the `optionalAuth` above.
 * The list is public because it advertises the library; this is the library
 * itself, and `verifiedGuard` in the Angular app is a redirect in the
 * visitor's own browser, which stops nothing that calls the API directly.
 *
 * JSON rather than a 302, which was the first shape and does not work. The
 * access token lives in a signal and is put on the wire by an interceptor, so
 * a redirect followed by a plain `<a href>` navigation would arrive with no
 * Authorization header at all. The client fetches this, then sends the
 * browser to `url`.
 *
 * `no-store`, because the payload is a link that expires. A cached copy of it
 * is a link that has already run out.
 */
publicationsRouter.get(
  '/:slug/download',
  requireAuth,
  requireVerified,
  async (req, res) => {
    const { slug } = publicationSlugSchema.parse(req.params);

    // requireAuth guarantees req.auth, but the type stays optional for the
    // routes that use optionalAuth.
    if (!req.auth) {
      throw new UnauthenticatedError();
    }

    const body: PublicationDownloadResponse = await resolvePublicationDownload(
      slug,
      req.auth.userId,
    );

    res.set('Cache-Control', 'no-store');
    res.status(200).json(body);
  },
);
