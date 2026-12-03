import { asc, eq } from 'drizzle-orm';
import { db } from '../db/client';
import { municipality } from '../db/schema';

/** One `<url>` in the sitemap. `lastModified` is left out of the XML when null. */
export interface SitemapEntry {
  path: string;
  lastModified: Date | null;
}

/**
 * The public site's own pages, in the order they are listed.
 *
 * These are the routes under `SiteLayout` in `apps/web/src/app/app.routes.ts`
 * that carry `indexable: true` in their data, less the two "coming soon"
 * placeholders (`/phase-2`, `/publications`), which are a paragraph each and
 * would be reported as thin content. Add a page here when it is added there.
 */
export const STATIC_SITEMAP_PATHS: readonly string[] = [
  '/',
  '/explore',
  '/services',
  '/contact',
  '/terms-of-use',
  '/privacy-policy',
  '/cookies-policy',
];

/**
 * Every page a search engine should know about: the static pages, then one
 * public profile per published municipality.
 *
 * Unpublished municipalities are left out for the reason `/explore/:slug`
 * 404s on them: `is_published` is the gate on the public register, and a
 * sitemap is part of the register.
 *
 * @returns The static pages alone when nothing is published yet.
 */
export async function listSitemapEntries(): Promise<SitemapEntry[]> {
  const rows = await db
    .select({ slug: municipality.slug, updatedAt: municipality.updatedAt })
    .from(municipality)
    .where(eq(municipality.isPublished, true))
    .orderBy(asc(municipality.slug));

  return [
    ...STATIC_SITEMAP_PATHS.map((path) => ({ path, lastModified: null })),
    ...rows.map((row) => ({
      path: `/explore/${encodeURIComponent(row.slug)}`,
      lastModified: row.updatedAt,
    })),
  ];
}

const XML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

const escapeXml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => XML_ESCAPES[char]);

/**
 * Renders entries as a sitemaps.org `urlset` against the web app's origin.
 *
 * `origin` is `WEB_APP_URL`, not the API's own host: on AWS the two are
 * different hostnames, and a sitemap lists the pages people visit. The
 * protocol allows a sitemap on another host as long as the listed host's
 * robots.txt points at it, which is what `infra/scripts/deploy-web.sh`
 * writes into the production build.
 *
 * `lastmod` is the date alone. The protocol accepts a full timestamp, but a
 * municipality's `updated_at` moves on edits nobody searching would notice,
 * and a day is as precise as any crawler schedules to.
 */
export function renderSitemap(
  origin: string,
  entries: readonly SitemapEntry[],
): string {
  const base = origin.replace(/\/+$/, '');
  const urls = entries.map((entry) => {
    const lastmod = entry.lastModified
      ? `<lastmod>${entry.lastModified.toISOString().slice(0, 10)}</lastmod>`
      : '';
    return `  <url><loc>${escapeXml(base + entry.path)}</loc>${lastmod}</url>`;
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}
