import type {
  PublicationCard,
  PublicationDownloadResponse,
  PublicationListResponse,
} from '@social-contracts/shared/api-types';
import { publicationCategoryName } from '@social-contracts/shared/api-types';
import type { SQL } from 'drizzle-orm';
import { and, count, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { env } from '../config/env';
import { db } from '../db/client';
import {
  entitlement,
  indexScope,
  mediaAsset,
  publication,
  reportingPeriod,
} from '../db/schema';
import { ForbiddenError, NotFoundError } from '../errors/http-error';
import { assetUrl } from '../media/media.service';
import type { PublicationListInput } from './publications.schemas';

/**
 * Which paywalled documents this caller may download.
 *
 * One query for the whole page, not one per row. An anonymous caller skips
 * it altogether, which on a public library page is most of the traffic.
 *
 * @param userId The signed-in user, or undefined when anonymous.
 * @returns The publication ids they hold a live entitlement to. Empty for an
 *   anonymous caller.
 */
async function entitledPublicationIds(
  userId: string | undefined,
): Promise<Set<string>> {
  if (!userId) {
    return new Set();
  }

  const rows = await db
    .select({ publicationId: entitlement.publicationId })
    .from(entitlement)
    .where(
      and(
        eq(entitlement.userId, userId),
        isNull(entitlement.revokedAt),
        // An expiry in the past is as good as revoked. Comparing in SQL means
        // the database's clock decides, not whatever the API server thinks the
        // time is.
        or(isNull(entitlement.expiresAt), sql`${entitlement.expiresAt} > now()`) as SQL,
      ),
    );

  return new Set(
    rows.map((row) => row.publicationId).filter((id): id is string => id !== null),
  );
}

/**
 * A category code as the card wants it, name resolved.
 *
 * @param code The stored `publication.category`, null on an unfiled document.
 * @returns Null both when nothing is filed and when the code is one the shared
 *   taxonomy no longer lists, so a stale row degrades to an unbadged card
 *   rather than to a badge reading `audit_outcomes`.
 */
function categoryOf(code: string | null): PublicationCard['category'] {
  const name = publicationCategoryName(code);

  return code !== null && name !== null ? { code, name } : null;
}

/**
 * The report library, newest first.
 *
 * Only published documents. A draft is a document nobody has agreed to
 * release yet, and the status column is the only thing standing between an
 * unfinished report and the internet.
 *
 * @param input Validated filters and paging.
 * @param userId The signed-in caller. Undefined locks every file on the page,
 *   free ones included: downloading needs an account.
 * @returns One page of cards. `canDownload` is false on anything this caller
 *   cannot have, which for an anonymous caller is all of them. `coverUrl` is
 *   never gated: cover art is how a locked document is advertised.
 */
export async function listPublications(
  input: PublicationListInput,
  userId: string | undefined,
): Promise<PublicationListResponse> {
  const clauses: SQL[] = [eq(publication.status, 'published')];

  if (input.search) {
    const term = `%${input.search}%`;
    clauses.push(
      or(ilike(publication.title, term), ilike(publication.abstract, term)) as SQL,
    );
  }

  if (input.type) {
    clauses.push(inArray(publication.publicationType, input.type));
  }

  if (input.category) {
    clauses.push(eq(publication.category, input.category));
  }

  if (input.scope) {
    clauses.push(eq(indexScope.slug, input.scope));
  }

  const where = and(...clauses) as SQL;
  const offset = (input.page - 1) * input.pageSize;

  const [rows, [totals], entitled] = await Promise.all([
    db
      .select({
        slug: publication.slug,
        title: publication.title,
        abstract: publication.abstract,
        publicationType: publication.publicationType,
        category: publication.category,
        publishedOn: publication.publishedOn,
        requiresPurchase: publication.requiresPurchase,
        downloadCount: publication.downloadCount,
        publicationId: publication.id,
        coverAssetId: publication.coverAssetId,
        scopeSlug: indexScope.slug,
        scopeName: indexScope.displayName,
        periodLabel: reportingPeriod.label,
      })
      .from(publication)
      .leftJoin(indexScope, eq(indexScope.id, publication.indexScopeId))
      .leftJoin(reportingPeriod, eq(reportingPeriod.id, publication.reportingPeriodId))
      .where(where)
      .orderBy(desc(publication.publishedOn), desc(publication.createdAt))
      .limit(input.pageSize)
      .offset(offset),
    db
      .select({ total: count() })
      .from(publication)
      .leftJoin(indexScope, eq(indexScope.id, publication.indexScopeId))
      .where(where),
    entitledPublicationIds(userId),
  ]);

  // Cover art stays public even on a paywalled document, so it is fetched
  // separately from the file and never gated with it. One query for the page,
  // then one URL per distinct asset.
  const coverIds = rows
    .map((row) => row.coverAssetId)
    .filter((id): id is string => id !== null);

  const covers = coverIds.length
    ? new Map(
        await Promise.all(
          (
            await db
              .select({
                id: mediaAsset.id,
                storageKey: mediaAsset.storageKey,
                visibility: mediaAsset.visibility,
                filename: mediaAsset.filename,
              })
              .from(mediaAsset)
              .where(inArray(mediaAsset.id, coverIds))
          ).map(async (row) => [row.id, await assetUrl(row)] as const),
        ),
      )
    : new Map<string, string>();

  const totalItems = totals?.total ?? 0;

  const items: PublicationCard[] = rows.map((row) => {
    // Signing in is the floor, whatever the document costs. A free report is
    // still a report somebody filled a form in to receive, and the library
    // page is public so that it can advertise them, not so that it can serve
    // them. An anonymous caller gets the card and a lock, and the download
    // route refuses them in the same terms.
    const canDownload =
      userId !== undefined &&
      (!row.requiresPurchase || entitled.has(row.publicationId));

    return {
      slug: row.slug,
      title: row.title,
      abstract: row.abstract,
      publicationType: row.publicationType,
      category: categoryOf(row.category),
      publishedOn: row.publishedOn,
      requiresPurchase: row.requiresPurchase,
      canDownload,
      coverUrl: row.coverAssetId ? (covers.get(row.coverAssetId) ?? null) : null,
      scope: row.scopeSlug
        ? { slug: row.scopeSlug, displayName: row.scopeName as string }
        : null,
      period: row.periodLabel ? { label: row.periodLabel } : null,
      downloadCount: row.downloadCount,
    };
  });

  return {
    items,
    meta: {
      page: input.page,
      pageSize: input.pageSize,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / input.pageSize)),
    },
  };
}

/**
 * Whether this caller holds a live entitlement to one document.
 *
 * The same three conditions as `entitledPublicationIds`, asked about a single
 * row: not revoked, not expired, and expiry compared by the database so the
 * API server's clock has no say.
 */
async function isEntitled(userId: string, publicationId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: entitlement.id })
    .from(entitlement)
    .where(
      and(
        eq(entitlement.userId, userId),
        eq(entitlement.publicationId, publicationId),
        isNull(entitlement.revokedAt),
        or(isNull(entitlement.expiresAt), sql`${entitlement.expiresAt} > now()`) as SQL,
      ),
    )
    .limit(1);

  return row !== undefined;
}

/**
 * Authorise a download and mint the link that serves it.
 *
 * The bytes never pass through this process. The caller is checked here, then
 * sent to a URL signed for this one object and expiring in minutes, so a
 * hundred people downloading a report costs the API a hundred signatures
 * rather than a hundred file transfers. It also means the link cannot be
 * shared usefully for long, which a permanent URL to a paid report would be.
 *
 * Signing in is required even for a free document, and the list says the same
 * thing with `canDownload`, so the two cannot disagree about what is open.
 *
 * @param userId The signed-in caller. The route ahead of this one guarantees
 *   there is one.
 * @returns The URL to redirect to, and the name to save the file under.
 * @throws NotFoundError when no published document has that slug, and when a
 *   published one somehow has no file. A draft is not found either: it is not
 *   a document yet, and saying otherwise tells an outsider what is coming.
 * @throws ForbiddenError when the document is paywalled and this caller has
 *   not bought it.
 */
export async function resolvePublicationDownload(
  slug: string,
  userId: string,
): Promise<PublicationDownloadResponse> {
  const [row] = await db
    .select({
      id: publication.id,
      title: publication.title,
      requiresPurchase: publication.requiresPurchase,
      storageKey: mediaAsset.storageKey,
      visibility: mediaAsset.visibility,
      filename: mediaAsset.filename,
    })
    .from(publication)
    .leftJoin(mediaAsset, eq(mediaAsset.id, publication.fileAssetId))
    .where(and(eq(publication.slug, slug), eq(publication.status, 'published')))
    .limit(1);

  if (!row) {
    throw new NotFoundError(`No published document at ${slug}`);
  }

  // chk_publication_published makes this unreachable for a published row. It
  // stays because the join is a left one and the columns are nullable, and
  // because a missing file is a 404 rather than a 500 either way.
  if (!row.storageKey) {
    throw new NotFoundError(`No file has been attached to ${slug}`);
  }

  if (row.requiresPurchase && !(await isEntitled(userId, row.id))) {
    throw new ForbiddenError('That document has not been purchased on this account');
  }

  // Counted on the redirect rather than on the fetch, because the fetch goes
  // straight to the bucket and this process never hears about it. It counts
  // links handed out, which is the closest honest thing.
  await db
    .update(publication)
    .set({ downloadCount: sql`${publication.downloadCount} + 1` })
    .where(eq(publication.id, row.id));

  return {
    url: await assetUrl(
      {
        storageKey: row.storageKey,
        visibility: row.visibility as string,
        filename: row.filename as string,
      },
      row.filename as string,
    ),
    filename: row.filename as string,
    // Worked out here rather than left to the client to guess. A link that has
    // already expired and one that never worked look the same from a browser,
    // and only this side knows how long it was signed for.
    expiresAt: new Date(Date.now() + env().S3_SIGNED_URL_TTL * 1000).toISOString(),
  };
}
