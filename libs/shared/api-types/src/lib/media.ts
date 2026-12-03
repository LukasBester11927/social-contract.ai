/**
 * Where an uploaded file is allowed to be filed.
 *
 * The folder becomes part of the object's key, and the key is what a bucket
 * policy and a CDN behaviour are written against, so this is a closed list on
 * both sides rather than free text.
 */
export const MEDIA_FOLDERS = [
  'covers',
  'publications',
  'banners',
  'logos',
  'pages',
  'imports',
  'invoices',
] as const;

export type MediaFolder = (typeof MEDIA_FOLDERS)[number];

/**
 * `public` is served unsigned and cached: covers, banners, logos, og images.
 * `private` is only ever reached through a URL the API signs for one caller
 * and a few minutes: reports, invoices, the spreadsheets an import came from.
 */
export type MediaVisibility = 'public' | 'private';

/**
 * A stored file, as the API describes it.
 *
 * `url` and not the storage key. A key is no use to a client (the bucket is
 * private) and knowing it is the first half of guessing another one, so it
 * stays on the server side of the wire.
 */
export interface MediaAssetRecord {
  id: string;
  url: string;
  filename: string;
  mimeType: string;
  byteSize: number;
  visibility: MediaVisibility;
  altText: string | null;
  /** ISO 8601. */
  createdAt: string;
}
