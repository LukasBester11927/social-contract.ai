import { createHash, randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import type { MediaFolder, MediaVisibility } from '@social-contracts/shared/api-types';
import { eq } from 'drizzle-orm';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { db } from '../db/client';
import { datasetImport, type MediaAsset, mediaAsset } from '../db/schema';
import { ConflictError, NotFoundError } from '../errors/http-error';
import { objectStore } from '../storage/object-store';

export interface StoreAssetInput {
  buffer: Buffer;
  /** The name it was uploaded under. Kept on the row, not in the key. */
  filename: string;
  mimeType: string;
  visibility: MediaVisibility;
  folder: MediaFolder;
  altText?: string | null;
  uploadedByUserId?: string | null;
  width?: number | null;
  height?: number | null;
}

/**
 * The key an object is written under.
 *
 * Shaped `<prefix>public/covers/<uuid>.pdf`, and the first segment after the
 * environment prefix is the whole access model: everything under `public/` is
 * served unsigned by a bucket policy or a CloudFront behaviour, everything
 * else is only reachable through a URL this API signs. One prefix to write
 * that rule against, rather than a rule per folder.
 *
 * The uploaded filename is deliberately not in the key. It travels on the row
 * and in `Content-Disposition`, so a download still saves as
 * `kouga-2024-25.pdf`, while the key itself stays free of spaces, accents and
 * anything a caller chose, and two files of the same name cannot collide.
 *
 * @param filename Only its extension is used, lower-cased and stripped of
 *   anything but letters and digits.
 */
export function buildStorageKey(
  visibility: MediaVisibility,
  folder: MediaFolder,
  filename: string,
): string {
  const extension = extname(filename)
    .toLowerCase()
    .replace(/[^a-z0-9.]/g, '');
  const scope = visibility === 'public' ? 'public' : 'private';

  return `${env().S3_KEY_PREFIX}${scope}/${folder}/${randomUUID()}${extension.slice(0, 10)}`;
}

/**
 * Write the bytes, then the row that describes them.
 *
 * That order, and the compensating delete below, because the two stores
 * cannot be made to commit together. Writing the row first would leave a
 * publication pointing at a key with nothing behind it, which is a 404 for
 * every reader from then on; an object with no row is invisible instead, and
 * the worst it costs is storage until something sweeps it.
 *
 * @param input The bytes, and what the row should say about them.
 * @returns The stored row, with the key and bucket the object actually
 *   landed in.
 * @throws Whatever the store throws. `UnconfiguredObjectStore` throws on
 *   every call, so an API with no `S3_BUCKET` fails here rather than writing
 *   a row about a file it never kept.
 */
export async function storeAsset(input: StoreAssetInput): Promise<MediaAsset> {
  const store = objectStore();
  const key = buildStorageKey(input.visibility, input.folder, input.filename);
  const checksum = createHash('sha256').update(input.buffer).digest('hex');

  const stored = await store.put({
    key,
    body: input.buffer,
    contentType: input.mimeType,
    filename: input.filename,
    // A public object's URL is durable and its key is a uuid, so a long
    // cache is safe: a replacement is a new key, never new bytes under the
    // old one. Private objects are fetched through a signed URL, which is
    // already short lived, so the cache header is left to the store.
    cacheControl:
      input.visibility === 'public' ? 'public, max-age=31536000, immutable' : undefined,
  });

  try {
    const [row] = await db
      .insert(mediaAsset)
      .values({
        storageKey: stored.key,
        bucket: stored.bucket,
        visibility: input.visibility,
        filename: input.filename.slice(0, 255),
        mimeType: input.mimeType.slice(0, 100),
        byteSize: stored.byteSize,
        checksumSha256: checksum,
        width: input.width ?? null,
        height: input.height ?? null,
        altText: input.altText?.slice(0, 255) ?? null,
        uploadedByUserId: input.uploadedByUserId ?? null,
      })
      .returning();

    return row;
  } catch (error) {
    // The row is the only thing that will ever name this key, so without it
    // the object is unreachable. Best effort: a failed cleanup is logged and
    // the original error is what the caller sees.
    await store.remove(stored.key).catch((cleanupError: unknown) => {
      logger.error(
        { err: cleanupError, key: stored.key },
        'Orphaned object: the media_asset row failed and the object could not be removed',
      );
    });

    throw error;
  }
}

/**
 * The URL a client should fetch this asset from.
 *
 * Public assets get the durable URL when a public base is configured, and a
 * signed one when it is not, so a deployment without a CDN still renders
 * rather than showing gaps. Private assets are always signed, and the signing
 * happens here rather than at the edge: it is the last point that knows the
 * caller was allowed the file.
 *
 * @param downloadAs Ask the browser to save it under this name instead of
 *   displaying it.
 * @returns An absolute URL, good until the signature expires.
 */
export async function assetUrl(
  asset: Pick<MediaAsset, 'storageKey' | 'visibility' | 'filename'>,
  downloadAs?: string,
): Promise<string> {
  const store = objectStore();

  if (asset.visibility === 'public' && downloadAs === undefined) {
    const url = store.publicUrl(asset.storageKey);

    if (url) {
      return url;
    }
  }

  return store.signedUrl(asset.storageKey, { downloadAs });
}

/**
 * Drop an asset, row and object both.
 *
 * The row goes first, and deleting it can be refused: every reference is
 * `ON DELETE SET NULL`, so a published report would be left with no file, and
 * `chk_publication_published` rejects that. A live document's file therefore
 * cannot be deleted out from under it, which is the right answer.
 *
 * The file an import was read from is refused outright. It is the backup of
 * municipal data, `dataset_import.source_asset_id` would quietly go null, and
 * nothing would say the readings had ever had a source. The infrastructure
 * denies the API's role a delete under `private/imports/` as well, so the
 * row would go and the object would stay; this answers before either.
 *
 * @throws NotFoundError when no asset has that id.
 * @throws ConflictError when an import was read from it.
 */
export async function deleteAsset(id: string): Promise<void> {
  const [source] = await db
    .select({ id: datasetImport.id })
    .from(datasetImport)
    .where(eq(datasetImport.sourceAssetId, id))
    .limit(1);

  if (source) {
    throw new ConflictError(
      'That file is the backup of an import and cannot be deleted',
    );
  }

  const [row] = await db
    .delete(mediaAsset)
    .where(eq(mediaAsset.id, id))
    .returning({ storageKey: mediaAsset.storageKey });

  if (!row) {
    throw new NotFoundError('No asset with that id');
  }

  await objectStore().remove(row.storageKey);
}
