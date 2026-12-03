import type { Page } from './pagination';

/**
 * The library's subject taxonomy, in the order the category rail lists them.
 *
 * Deliberately not the pillars. A pillar is a weighted component of the score
 * and there are eight of them; these are the ten governance themes an editor
 * files a document under, and the two lists drifted apart the moment the
 * design named "Public Scandals". Keeping them separate means renaming a
 * pillar cannot silently recategorise the library.
 *
 * Shared because three places have to agree on it: the check constraint on
 * `publication.category`, the query schema that validates `?category=`, and
 * the rail the web app renders.
 */
export const PUBLICATION_CATEGORIES = [
  { code: 'audit_outcomes', name: 'Audit Outcomes' },
  { code: 'financial_management', name: 'Financial Management' },
  { code: 'procurement', name: 'Procurement' },
  { code: 'supply_chain_management', name: 'Supply Chain Management' },
  { code: 'ict', name: 'ICT' },
  { code: 'wasteful_spending', name: 'Wasteful Spending' },
  { code: 'social_stability', name: 'Social Stability' },
  { code: 'public_scandals', name: 'Public Scandals' },
  { code: 'livability', name: 'Livability' },
  { code: 'citizen_score', name: 'Citizen Score' },
] as const;

export type PublicationCategoryCode = (typeof PUBLICATION_CATEGORIES)[number]['code'];

export interface PublicationCategory {
  code: string;
  name: string;
}

/** The codes alone, for a Zod enum or a SQL `IN` list. */
export const PUBLICATION_CATEGORY_CODES: readonly PublicationCategoryCode[] =
  PUBLICATION_CATEGORIES.map((category) => category.code);

/**
 * The display name for a category code, or null for one we do not know.
 *
 * Null rather than the raw code: a code that survived the check constraint but
 * not this list means the two got out of step, and "audit_outcomes" rendered
 * in a badge is a bug report, whereas a missing badge is a gap.
 */
export function publicationCategoryName(code: string | null): string | null {
  if (code === null) {
    return null;
  }

  return (
    PUBLICATION_CATEGORIES.find((category) => category.code === code)?.name ?? null
  );
}

/**
 * A document in the report library.
 *
 * `canDownload` is the paywall. True when the document is free or the caller
 * has bought it, false otherwise, and the card renders either way: title,
 * abstract and cover stay public, so a locked document is still advertised.
 *
 * No storage key reaches a client. The file is fetched from
 * `GET /publications/:slug/download`, which checks the same two conditions
 * again and redirects to a short-lived signed URL. A key in this payload
 * would be either useless (the bucket is private) or a way around that check.
 */
export interface PublicationCard {
  slug: string;
  title: string;
  abstract: string | null;
  /** `report`, `brief`, `methodology`, `dataset` or `press`. */
  publicationType: string;
  /** The governance theme it is filed under. Null on an unfiled document. */
  category: PublicationCategory | null;
  /** Date only, `YYYY-MM-DD`. */
  publishedOn: string | null;
  requiresPurchase: boolean;
  /** True when this caller can download it. */
  canDownload: boolean;
  /**
   * Where to fetch the cover image, ready to put in a `src`. Null when the
   * document has none.
   *
   * Never gated, unlike the file. Cover art is how a locked document is
   * advertised, so hiding it would defeat the point of listing one. It is a
   * durable URL on the storage origin rather than a path on this API, which
   * is why the covers are the one thing filed under the `public/` prefix.
   */
  coverUrl: string | null;
  /** The municipality, province or country the document is about. */
  scope: { slug: string; displayName: string } | null;
  period: { label: string } | null;
  downloadCount: number;
}

export interface PublicationListQuery {
  search?: string;
  /** Publication types, comma separated. */
  type?: string;
  /** A single `PUBLICATION_CATEGORIES` code, from the category rail. */
  category?: string;
  /** Index scope slug, when browsing one municipality's documents. */
  scope?: string;
  page?: number;
  pageSize?: number;
}

export type PublicationListResponse = Page<PublicationCard>;

/**
 * The answer to `GET /publications/:slug/download`.
 *
 * A link rather than the bytes, and a link that stops working. The API checks
 * the account and the entitlement, then signs a URL for that one object; the
 * browser fetches it straight from storage, so a report nobody has bought is
 * refused here and a report somebody has bought does not travel through the
 * API at all.
 */
export interface PublicationDownloadResponse {
  url: string;
  /** What the browser will save it as. */
  filename: string;
  /** ISO 8601. After this the URL is refused by storage. */
  expiresAt: string;
}

/**
 * The document kinds `publication.publication_type` accepts.
 *
 * Here for the same reason the categories are: the check constraint, the
 * admin schema that validates a create or an update, and any picker the
 * editor sees all have to agree, and a value that passes Zod but not the
 * constraint surfaces as a 500 on insert rather than a 422 on the field.
 */
export const PUBLICATION_TYPES = [
  { code: 'report', name: 'Report' },
  { code: 'brief', name: 'Brief' },
  { code: 'methodology', name: 'Methodology' },
  { code: 'dataset', name: 'Dataset' },
  { code: 'press', name: 'Press release' },
] as const;

export type PublicationTypeCode = (typeof PUBLICATION_TYPES)[number]['code'];

/** The codes alone, for a Zod enum or a SQL `IN` list. */
export const PUBLICATION_TYPE_CODES: readonly PublicationTypeCode[] =
  PUBLICATION_TYPES.map((type) => type.code);

/**
 * The lifecycle of a document in the library.
 *
 * `draft` is invisible to the public list. `published` is live, and the
 * `chk_publication_published` constraint will not allow it without a date and
 * a file. `archived` is how a document is withdrawn: the row stays, because
 * `entitlement` and `product` reference it and somebody may have bought it.
 */
export const PUBLICATION_STATUSES = ['draft', 'published', 'archived'] as const;

export type PublicationStatus = (typeof PUBLICATION_STATUSES)[number];

/**
 * How each status is written for a reader.
 *
 * The stored values are lower case because they are what the check constraint
 * and the query string carry; these are what a person should see. A record
 * type rather than a parallel array, so adding a status to the tuple above
 * fails to compile until it is named here, which is what keeps a screen from
 * quietly rendering a raw code.
 */
export const PUBLICATION_STATUS_NAMES: Readonly<Record<PublicationStatus, string>> = {
  draft: 'Draft',
  published: 'Published',
  archived: 'Archived',
};
