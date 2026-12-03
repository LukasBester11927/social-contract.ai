import type { ContentPageResponse } from '@social-contracts/shared/api-types';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/client';
import { contentPage, mediaAsset } from '../db/schema';
import { NotFoundError } from '../errors/http-error';
import { assetUrl } from '../media/media.service';

/**
 * Fetch one published editorial page.
 *
 * Drafts are invisible here. A page being written is not a page, and telling
 * an anonymous caller that `pricing-2027` exists but is not ready leaks
 * something the client has not announced. Draft and missing come back as the
 * same 404.
 *
 * @param slug Already lower-cased by the schema.
 * @throws NotFoundError When no published page has that slug.
 */
export async function getPage(slug: string): Promise<ContentPageResponse> {
  const [row] = await db
    .select({
      slug: contentPage.slug,
      title: contentPage.title,
      pageType: contentPage.pageType,
      body: contentPage.body,
      metaTitle: contentPage.metaTitle,
      metaDescription: contentPage.metaDescription,
      showInNav: contentPage.showInNav,
      navLabel: contentPage.navLabel,
      navOrder: contentPage.navOrder,
      publishedAt: contentPage.publishedAt,
      updatedAt: contentPage.updatedAt,
      assetStorageKey: mediaAsset.storageKey,
      assetVisibility: mediaAsset.visibility,
      assetFilename: mediaAsset.filename,
      assetAltText: mediaAsset.altText,
      assetWidth: mediaAsset.width,
      assetHeight: mediaAsset.height,
    })
    .from(contentPage)
    .leftJoin(mediaAsset, eq(mediaAsset.id, contentPage.ogImageAssetId))
    .where(and(eq(contentPage.slug, slug), eq(contentPage.status, 'published')))
    .limit(1);

  if (!row) {
    throw new NotFoundError(`No published page at ${slug}`);
  }

  const ogImageUrl = row.assetStorageKey
    ? await assetUrl({
        storageKey: row.assetStorageKey,
        visibility: row.assetVisibility as string,
        filename: row.assetFilename as string,
      })
    : null;

  return {
    slug: row.slug,
    title: row.title,
    pageType: row.pageType,
    body: row.body,
    meta: {
      // Fall back to the page title, so a page with no SEO fields still gets a
      // sensible <title> and no consumer has to remember to do this itself.
      title: row.metaTitle ?? row.title,
      description: row.metaDescription,
      ogImage: ogImageUrl
        ? {
            url: ogImageUrl,
            altText: row.assetAltText,
            width: row.assetWidth,
            height: row.assetHeight,
          }
        : null,
    },
    nav: {
      show: row.showInNav,
      label: row.navLabel,
      order: row.navOrder,
    },
    // chk_content_page_published guarantees this is set on a published row, so
    // the null branch is unreachable. It stays because the column is nullable
    // and the type has to say so.
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}
