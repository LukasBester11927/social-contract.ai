import type { Page } from './pagination';
import type { PublicationCategory, PublicationStatus } from './publications';

/**
 * A stored file, as the admin views name it.
 *
 * `storageKey` is the pointer the bucket understands and is here for
 * diagnosis, not for fetching. `url` is the half a browser can use.
 */
export interface PublicationAsset {
  id: string;
  /** The key in the bucket. For support, not for fetching. */
  storageKey: string;
  /**
   * Where to fetch it, straight from storage rather than through this API.
   *
   * A document is private, so this is signed and runs out after
   * `S3_SIGNED_URL_TTL`: re-read the record for a fresh one. Cover art is
   * public, so its URL is durable. Either way it holds for a draft and an
   * archived row, which is what makes these the right URLs for the management
   * screens and the wrong ones to put on a public page.
   */
  url: string;
  filename: string;
  mimeType: string;
  byteSize: number;
}

/**
 * A document as the management screens see it.
 *
 * Wider than `PublicationCard`, which is the public library's view: this adds
 * `id`, `status`, the raw `createdAt` and `updatedAt`, and the file's real
 * size and name. Nothing here is gated, because everything that can reach it
 * is already an admin.
 *
 * `file` is nullable even though creating a document requires a PDF. A draft
 * can be created through the seed, and `publication.file_asset_id` is
 * `ON DELETE SET NULL`, so a row whose asset went away is a state the type
 * has to be able to describe.
 */
export interface AdminPublicationRecord {
  id: string;
  slug: string;
  title: string;
  abstract: string | null;
  /** One of `PUBLICATION_TYPE_CODES`. */
  publicationType: string;
  /** The governance theme it is filed under. Null on an unfiled document. */
  category: PublicationCategory | null;
  /** Date only, `YYYY-MM-DD`. */
  publishedOn: string | null;
  status: PublicationStatus;
  requiresPurchase: boolean;
  downloadCount: number;
  file: PublicationAsset | null;
  cover: PublicationAsset | null;
  /** The municipality, province or country the document is about. */
  scope: { id: string; slug: string; displayName: string } | null;
  period: { id: string; label: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminPublicationListQuery {
  /** Matches a title, an abstract or a slug, case insensitively. */
  search?: string;
  /** Statuses, comma separated. Defaults to every status, drafts included. */
  status?: string;
  /** Publication types, comma separated. */
  type?: string;
  /** A single `PUBLICATION_CATEGORIES` code. */
  category?: string;
  /** Index scope slug, when filtering to one municipality's documents. */
  scope?: string;
  page?: number;
  pageSize?: number;
}

export type AdminPublicationListResponse = Page<AdminPublicationRecord>;

/**
 * The fields `POST /api/admin/publications` accepts.
 *
 * Sent as `multipart/form-data`, not JSON, because the PDF comes with it and
 * a base64 body would inflate a 20MB report by a third for no gain. Every
 * field below therefore arrives as a string and is coerced by the Zod schema;
 * this interface describes what the values mean, not their wire type.
 *
 * The PDF is the `file` part and is required: a publication with nothing to
 * download is a card whose only button does nothing, which is what
 * `chk_publication_published` exists to prevent. Cover art is the optional
 * `cover` part, a PNG, JPEG or WebP. Neither is described below, because a
 * file is not a field.
 */
export interface AdminPublicationCreateRequest {
  title: string;
  /** Derived from the title when omitted. Must be unique. */
  slug?: string;
  abstract?: string;
  /** One of `PUBLICATION_TYPE_CODES`. Defaults to `report`. */
  publicationType?: string;
  /** One of `PUBLICATION_CATEGORY_CODES`. */
  category?: string;
  /** Date only, `YYYY-MM-DD`. Required when creating as `published`. */
  publishedOn?: string;
  /** Defaults to `draft`, so a document is never live by accident. */
  status?: PublicationStatus;
  requiresPurchase?: boolean;
  /** `reporting_period.label`, for example `2024/25`. */
  year?: string;
  /** `index_scope.slug`, when the document is about one place. */
  scope?: string;
}

/**
 * The fields `PATCH /api/admin/publications/:id` accepts.
 *
 * Also `multipart/form-data`, so that replacing the PDF or the cover is the
 * same request as correcting a title. It accepts a JSON body too, for a
 * change that carries no file. Every field is optional and at least one of
 * them, or a file, has to be present: a PATCH that silently does nothing and
 * answers 200 is how a client with a typo in a field name goes unnoticed.
 *
 * `abstract`, `category`, `publishedOn`, `year` and `scope` accept an empty
 * string to mean "clear this". The other fields have no null to send them to,
 * which is why `clearCover` exists.
 */
export interface AdminPublicationUpdateRequest extends Partial<AdminPublicationCreateRequest> {
  /**
   * Remove the cover art.
   *
   * A flag rather than an empty value, because the cover arrives as a file
   * part and a file part has no empty form. Sending a new `cover` wins over
   * it, so a request carrying both is a replacement.
   */
  clearCover?: boolean;
}
