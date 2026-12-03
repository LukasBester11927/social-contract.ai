import type {
  AdminPublicationListResponse,
  AdminPublicationRecord,
  PublicationAsset,
  PublicationStatus,
} from '@social-contracts/shared/api-types';
import { publicationCategoryName } from '@social-contracts/shared/api-types';
import type { SQL } from 'drizzle-orm';
import { and, count, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { extname } from 'node:path';
import { db } from '../db/client';
import { isUniqueViolation } from '../db/errors';
import {
  auditLog,
  entitlement,
  indexScope,
  mediaAsset,
  product,
  publication,
  reportingPeriod,
} from '../db/schema';
import { BadRequestError, ConflictError, NotFoundError } from '../errors/http-error';
import { assetUrl, deleteAsset, storeAsset } from '../media/media.service';
import { IMAGE_EXTENSIONS, mediaContentType } from '../middleware/upload';
import { objectStore } from '../storage/object-store';
import type {
  AdminPublicationListInput,
  PublicationCreateInput,
  PublicationUpdateInput,
} from './admin-publications.schemas';
import { publicationSlug } from './admin-publications.schemas';

/** The uploaded PDF, as multer hands it over. */
export interface UploadedDocument {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

/**
 * The file's `media_asset`. The cover's is aliased separately below.
 *
 * A publication joins `media_asset` twice, for the PDF and for the cover art.
 * The second join needs its own alias or Postgres has one `media_asset` in
 * scope for both, and the two ON clauses contradict each other into an empty
 * result rather than adding a column.
 */
const fileAsset = mediaAsset;
const coverAsset = alias(mediaAsset, 'cover_asset');

/**
 * A publication row with everything the management views show.
 *
 * Written out rather than selecting the tables, so a column added to
 * `media_asset` or `publication` does not appear in a response because
 * somebody wired it up from a spread.
 */
function selectPublications() {
  return db
    .select({
      id: publication.id,
      slug: publication.slug,
      title: publication.title,
      abstract: publication.abstract,
      publicationType: publication.publicationType,
      category: publication.category,
      publishedOn: publication.publishedOn,
      status: publication.status,
      requiresPurchase: publication.requiresPurchase,
      downloadCount: publication.downloadCount,
      createdAt: publication.createdAt,
      updatedAt: publication.updatedAt,
      fileId: fileAsset.id,
      fileStorageKey: fileAsset.storageKey,
      fileVisibility: fileAsset.visibility,
      fileFilename: fileAsset.filename,
      fileMimeType: fileAsset.mimeType,
      fileByteSize: fileAsset.byteSize,
      coverId: coverAsset.id,
      coverStorageKey: coverAsset.storageKey,
      coverVisibility: coverAsset.visibility,
      coverFilename: coverAsset.filename,
      coverMimeType: coverAsset.mimeType,
      coverByteSize: coverAsset.byteSize,
      scopeId: indexScope.id,
      scopeSlug: indexScope.slug,
      scopeName: indexScope.displayName,
      periodId: reportingPeriod.id,
      periodLabel: reportingPeriod.label,
    })
    .from(publication)
    .leftJoin(fileAsset, eq(fileAsset.id, publication.fileAssetId))
    .leftJoin(coverAsset, eq(coverAsset.id, publication.coverAssetId))
    .leftJoin(indexScope, eq(indexScope.id, publication.indexScopeId))
    .leftJoin(reportingPeriod, eq(reportingPeriod.id, publication.reportingPeriodId));
}

/** One row of {@link selectPublications}, the only thing {@link toRecord} reads. */
type Row = Awaited<ReturnType<typeof selectPublications>>[number];

/**
 * One of a publication's two assets, with a URL a browser can follow.
 *
 * The URL is minted here rather than pointing at a route on this API, exactly
 * as `POST /admin/media` does for the media library. A private asset gets a
 * signed URL good for `S3_SIGNED_URL_TTL`, a public one gets its durable
 * address, and either way the bytes never travel through this process.
 *
 * The columns arrive nullable because both joins are left ones, so `id` is
 * the only thing worth testing: a row either has the asset or has none of it.
 *
 * @param id `media_asset.id`, or null when the publication has no such asset.
 * @returns Null when there is no asset, which is a state the type allows:
 *   `file_asset_id` is `ON DELETE SET NULL` and the seed writes rows with no
 *   cover.
 */
async function assetOf(
  id: string | null,
  storageKey: string | null,
  visibility: string | null,
  filename: string | null,
  mimeType: string | null,
  byteSize: number | null,
): Promise<PublicationAsset | null> {
  if (id === null) {
    return null;
  }

  return {
    id,
    storageKey: storageKey as string,
    url: await assetUrl({
      storageKey: storageKey as string,
      visibility: visibility as string,
      filename: filename as string,
    }),
    filename: filename as string,
    mimeType: mimeType as string,
    byteSize: byteSize as number,
  };
}

async function toRecord(row: Row): Promise<AdminPublicationRecord> {
  const categoryName = publicationCategoryName(row.category);

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    abstract: row.abstract,
    publicationType: row.publicationType,
    // Null on a code the shared taxonomy no longer lists, exactly as the
    // public card does, so a stale row degrades to unfiled rather than to a
    // badge reading `audit_outcomes`.
    category:
      row.category !== null && categoryName !== null
        ? { code: row.category, name: categoryName }
        : null,
    publishedOn: row.publishedOn,
    status: row.status as PublicationStatus,
    requiresPurchase: row.requiresPurchase,
    downloadCount: row.downloadCount,
    file: await assetOf(
      row.fileId,
      row.fileStorageKey,
      row.fileVisibility,
      row.fileFilename,
      row.fileMimeType,
      row.fileByteSize,
    ),
    cover: await assetOf(
      row.coverId,
      row.coverStorageKey,
      row.coverVisibility,
      row.coverFilename,
      row.coverMimeType,
      row.coverByteSize,
    ),
    scope: row.scopeId
      ? {
          id: row.scopeId,
          slug: row.scopeSlug as string,
          displayName: row.scopeName as string,
        }
      : null,
    period: row.periodId
      ? { id: row.periodId, label: row.periodLabel as string }
      : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * One page of documents, newest first.
 *
 * Ordered by `created_at` rather than by `published_on`, which the public
 * library uses. A draft has no publication date at all, and those are exactly
 * the rows this screen is opened to find, so ordering on a column that is
 * null for half of them would bury them.
 *
 * @param input Validated filters and paging.
 * @returns The page, with `totalItems` counted under the same filters.
 */
export async function listAdminPublications(
  input: AdminPublicationListInput,
): Promise<AdminPublicationListResponse> {
  const clauses: SQL[] = [];

  if (input.search) {
    const term = `%${input.search}%`;
    clauses.push(
      or(
        ilike(publication.title, term),
        ilike(publication.abstract, term),
        ilike(publication.slug, term),
      ) as SQL,
    );
  }

  if (input.status) {
    clauses.push(inArray(publication.status, input.status));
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

  // `and()` of nothing is undefined, which Drizzle reads as unfiltered. That
  // is the right answer for a list with no filters on it.
  const where = clauses.length > 0 ? (and(...clauses) as SQL) : undefined;
  const offset = (input.page - 1) * input.pageSize;

  const [rows, [totals]] = await Promise.all([
    selectPublications()
      .where(where)
      .orderBy(desc(publication.createdAt))
      .limit(input.pageSize)
      .offset(offset),
    // The count repeats the scope join because `?scope=` filters on it. The
    // other three joins cannot change the count, so they are left off.
    db
      .select({ total: count() })
      .from(publication)
      .leftJoin(indexScope, eq(indexScope.id, publication.indexScopeId))
      .where(where),
  ]);

  const totalItems = totals?.total ?? 0;

  return {
    items: await Promise.all(rows.map(toRecord)),
    meta: {
      page: input.page,
      pageSize: input.pageSize,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / input.pageSize)),
    },
  };
}

/**
 * One document, for the detail view behind a row in the list.
 *
 * @throws NotFoundError When no publication has that id. Nothing is leaked by
 *   saying so: the caller can list every row anyway.
 */
export async function findAdminPublication(
  id: string,
): Promise<AdminPublicationRecord> {
  const [row] = await selectPublications().where(eq(publication.id, id)).limit(1);

  if (!row) {
    throw new NotFoundError(`No publication with id ${id}`);
  }

  return await toRecord(row);
}

/**
 * Turn a period label into its id.
 *
 * Unlike `resolvePeriod`, an unpublished period is accepted: a report is
 * often written about a period before that period's scores go live, and
 * refusing the link would mean coming back to set it later.
 *
 * @param label `reporting_period.label`, or null to clear the link.
 * @throws BadRequestError When no period carries that label.
 */
async function resolvePeriodId(label: string | null): Promise<string | null> {
  if (label === null) {
    return null;
  }

  const [row] = await db
    .select({ id: reportingPeriod.id })
    .from(reportingPeriod)
    .where(eq(reportingPeriod.label, label))
    .limit(1);

  if (!row) {
    throw new BadRequestError(`No reporting period labelled ${label}`);
  }

  return row.id;
}

/**
 * Turn an index scope slug into its id.
 *
 * @param slug `index_scope.slug`, or null to clear the link.
 * @throws BadRequestError When no scope carries that slug.
 */
async function resolveScopeId(slug: string | null): Promise<string | null> {
  if (slug === null) {
    return null;
  }

  const [row] = await db
    .select({ id: indexScope.id })
    .from(indexScope)
    .where(eq(indexScope.slug, slug))
    .limit(1);

  if (!row) {
    throw new BadRequestError(`No index scope with slug ${slug}`);
  }

  return row.id;
}

/**
 * Write the PDF to the bucket and record it as a `media_asset`.
 *
 * `private`, so the only way to it is a URL this API signs for one caller and
 * a few minutes. That is the paywall's teeth: `GET /publications/:slug/download`
 * checks the entitlement and then signs, and there is no durable address a
 * signed-in reader could pass on.
 *
 * `storeAsset` writes the object before the row and deletes the object again
 * if the row fails, for the reason given there. What it cannot undo is a
 * caller that fails afterwards (a slug conflict, most likely), which leaves
 * an asset nothing references. That is inert, and {@link discardAssets}
 * clears it up on the paths where it is expected.
 *
 * @param file The upload, straight from multer's memory storage.
 * @param userId The admin who uploaded it, recorded on the asset.
 * @returns The new `media_asset.id`.
 */
async function storeDocument(file: UploadedDocument, userId: string): Promise<string> {
  const asset = await storeAsset({
    buffer: file.buffer,
    filename: file.originalname,
    // Not `file.mimetype`, which is whatever the client's form said. S3 hands
    // the stored type back to the next reader, so it comes from this API's
    // own extension map and the upload filter has already limited that to
    // `.pdf`.
    mimeType: 'application/pdf',
    visibility: 'private',
    folder: 'publications',
    uploadedByUserId: userId,
  });

  return asset.id;
}

/**
 * Write cover art to the bucket and record it as a `media_asset`.
 *
 * `public`, unlike the document, and that is the whole difference between the
 * two. Cover art is how a locked report is advertised to a visitor who has no
 * account, so it is filed under the `public/` prefix and served unsigned from
 * `S3_PUBLIC_BASE_URL` with a long cache, which is also what an og:image
 * needs: a crawler fetching the page days later gets an address that still
 * works.
 *
 * `width` and `height` are left null. Nothing here decodes the image, and a
 * guessed dimension is worse than an absent one for a client sizing a slot.
 *
 * @param file The upload, straight from multer's memory storage.
 * @param userId The admin who uploaded it, recorded on the asset.
 * @returns The new `media_asset.id`.
 * @throws BadRequestError When the extension is not one the upload filter
 *   allows. Unreachable through the routes, which check first; here so the
 *   function cannot file something under a public prefix on the strength of
 *   an extension nobody vetted.
 */
async function storeCover(file: UploadedDocument, userId: string): Promise<string> {
  const extension = extname(file.originalname).toLowerCase();

  if (!IMAGE_EXTENSIONS.includes(extension)) {
    throw new BadRequestError(
      `Cover art must be one of ${IMAGE_EXTENSIONS.join(', ')}`,
    );
  }

  const asset = await storeAsset({
    buffer: file.buffer,
    filename: file.originalname,
    mimeType: mediaContentType(file.originalname),
    visibility: 'public',
    folder: 'covers',
    altText: null,
    uploadedByUserId: userId,
  });

  return asset.id;
}

/**
 * Drop assets written for a request that then failed.
 *
 * The bytes and the row are written before the `publication` row they are
 * for, so a create that fails afterwards (a slug already taken, most likely)
 * would otherwise leave a PDF nothing references. Cleanup is best effort and
 * never masks the original failure: the caller is already throwing something
 * more useful than "could not tidy up".
 *
 * @param assetIds The assets this request created. Undefined entries are
 *   skipped, so a caller can pass an optional cover without checking.
 */
async function discardAssets(assetIds: (string | undefined)[]): Promise<void> {
  for (const id of assetIds) {
    if (!id) {
      continue;
    }

    try {
      await deleteAsset(id);
    } catch {
      // Leaves an orphan, which is inert. Nothing is served from an asset no
      // publication points at.
    }
  }
}

/** What the audit trail records about a document, before and after. */
function auditShape(record: AdminPublicationRecord) {
  return {
    slug: record.slug,
    title: record.title,
    publicationType: record.publicationType,
    category: record.category?.code ?? null,
    status: record.status,
    publishedOn: record.publishedOn,
    requiresPurchase: record.requiresPurchase,
    fileAssetId: record.file?.id ?? null,
    coverAssetId: record.cover?.id ?? null,
  };
}

/**
 * Create a document from a form and a PDF.
 *
 * The file is required. `chk_publication_published` already refuses a live
 * document with nothing to download, and letting one be created as a draft
 * with no file only defers the same problem to whoever presses Publish.
 *
 * @param input The validated form fields.
 * @param file The uploaded PDF.
 * @param actorUserId The admin creating it, from `req.auth`.
 * @returns The stored document, in the same shape the list returns.
 * @throws ConflictError If the generated slug is somehow taken. The random
 *   suffix makes that vanishingly unlikely, so this is a backstop for the
 *   column's unique index rather than something a caller should plan for.
 * @throws BadRequestError When `year` or `scope` names nothing.
 */
export async function createPublication(
  input: PublicationCreateInput,
  file: UploadedDocument,
  cover: UploadedDocument | undefined,
  actorUserId: string,
): Promise<AdminPublicationRecord> {
  const slug = publicationSlug(input.title);

  const [periodId, indexScopeId] = await Promise.all([
    resolvePeriodId(input.year ?? null),
    resolveScopeId(input.scope ?? null),
  ]);

  const fileAssetId = await storeDocument(file, actorUserId);
  const coverAssetId = cover ? await storeCover(cover, actorUserId) : null;

  let id: string;
  try {
    const [row] = await db
      .insert(publication)
      .values({
        slug,
        title: input.title,
        abstract: input.abstract ?? null,
        publicationType: input.publicationType,
        category: input.category ?? null,
        publishedOn: input.publishedOn ?? null,
        reportingPeriodId: periodId,
        indexScopeId,
        fileAssetId,
        coverAssetId,
        requiresPurchase: input.requiresPurchase,
        status: input.status,
      })
      .returning({ id: publication.id });

    id = row.id;
  } catch (error) {
    // Nothing references these now and nothing will, so they go rather than
    // sitting in the store forever as the residue of a double submit.
    await discardAssets([fileAssetId, coverAssetId ?? undefined]);

    if (isUniqueViolation(error)) {
      throw new ConflictError(`A publication already uses the slug ${slug}`);
    }
    throw error;
  }

  const record = await findAdminPublication(id);

  await db.insert(auditLog).values({
    actorUserId,
    action: 'publication.create',
    entityType: 'publication',
    entityId: id,
    afterData: auditShape(record),
  });

  return record;
}

/**
 * Change a document, and optionally replace its file.
 *
 * Nothing is deleted here and there is no DELETE route to go with it, for the
 * reason `admin/users.service.ts` gives about accounts: `entitlement` and
 * `product` both reference `publication.id`, and the entitlement reference
 * cascades, so dropping a row would take the record of who bought it with it.
 * `status: 'archived'` is what withdrawing a document means.
 *
 * The previous file is left in the store when a new one is uploaded. An
 * `entitlement` may have been sold against the edition somebody downloaded,
 * and the bytes are cheap next to being unable to say what was sold.
 *
 * @param id The document being changed.
 * @param input The validated form fields. Every one is optional; `abstract`,
 *   `category`, `publishedOn`, `year` and `scope` accept null to clear.
 * @param file A replacement PDF, or undefined to keep the current one.
 * @param actorUserId The admin making the change, from `req.auth`.
 * @returns The document as it now is.
 * @throws NotFoundError When no publication has that id.
 * @throws NotFoundError When no publication carries that id.
 * @throws BadRequestError When publishing would leave the row without a date
 *   or a file, which `chk_publication_published` would otherwise refuse as a
 *   500, and when `year` or `scope` names nothing.
 */
export async function updatePublication(
  id: string,
  input: PublicationUpdateInput,
  files: { file?: UploadedDocument; cover?: UploadedDocument },
  actorUserId: string,
): Promise<AdminPublicationRecord> {
  const { file, cover } = files;
  const before = await findAdminPublication(id);

  const status = input.status ?? before.status;
  const publishedOn =
    input.publishedOn === undefined ? before.publishedOn : input.publishedOn;

  // Checked here rather than left to the constraint, so the editor gets the
  // field name back. `file` is always present after an upload, and a document
  // created through this API always has one, so in practice this catches the
  // missing date.
  if (status === 'published' && !publishedOn) {
    throw new BadRequestError('Give a publication date before publishing', {
      publishedOn: ['Required when status is published'],
    });
  }

  if (status === 'published' && !file && !before.file) {
    throw new BadRequestError('Attach a file before publishing', {
      file: ['Required when status is published'],
    });
  }

  const [periodId, indexScopeId] = await Promise.all([
    input.year === undefined ? undefined : resolvePeriodId(input.year),
    input.scope === undefined ? undefined : resolveScopeId(input.scope),
  ]);

  const fileAssetId = file ? await storeDocument(file, actorUserId) : undefined;

  // A new image, an explicit removal, or leave whatever is there alone. The
  // three-way split is why `clearCover` exists at all: a file part has no way
  // to say "none", the way an empty text field does.
  const coverAssetId = cover
    ? await storeCover(cover, actorUserId)
    : input.clearCover
      ? null
      : undefined;

  // `updated_at` is left alone: `trg_publication_updated_at` maintains it.
  // Undefined keys are omitted by Drizzle, so a field nobody sent keeps its
  // stored value without this having to read and write it back.
  try {
    await db
      .update(publication)
      .set({
        // No slug. It is derived once, at creation, and then fixed: it is part
        // of the public URL, so rewriting it because a title was corrected
        // would break every link already handed out.
        title: input.title,
        abstract: input.abstract,
        publicationType: input.publicationType,
        category: input.category,
        publishedOn: input.publishedOn,
        reportingPeriodId: periodId,
        indexScopeId,
        fileAssetId,
        coverAssetId,
        requiresPurchase: input.requiresPurchase,
        status: input.status,
      })
      .where(eq(publication.id, id));
  } catch (error) {
    await discardAssets([fileAssetId, coverAssetId ?? undefined]);
    throw error;
  }

  const after = await findAdminPublication(id);

  // The superseded cover goes, unlike the superseded PDF, which stays. The
  // reason for keeping an old edition of the document is that somebody may
  // have downloaded the one it replaced and the store is cheap next to being
  // unable to say what they got. A cover is decoration: nothing cites it, and
  // keeping every thumbnail anybody ever replaced is just litter in the
  // bucket.
  if (before.cover && before.cover.id !== after.cover?.id) {
    await discardAssets([before.cover.id]);
  }

  await db.insert(auditLog).values({
    actorUserId,
    action: 'publication.update',
    entityType: 'publication',
    entityId: id,
    beforeData: auditShape(before),
    afterData: auditShape(after),
  });

  return after;
}

/**
 * Delete a document, its assets and its stored bytes.
 *
 * A real delete, not an archive. `PATCH status=archived` is still the right
 * answer for withdrawing something that was ever live, and this is for the
 * other case: a draft uploaded by mistake, a duplicate, a test row. Which one
 * you want is the caller's decision, so both exist.
 *
 * What makes the hard delete safe is the guard below rather than the row
 * being unimportant. `entitlement.publication_id` is `ON DELETE CASCADE`, so
 * deleting a document somebody holds access to would silently delete the
 * record that they hold it: no error, no trace, and a refund request nobody
 * can answer. So an entitlement, live or revoked, makes this a 409 pointing
 * at archiving instead. Revoked ones count: a revoked entitlement is the
 * history of a refund, and that is exactly what must not vanish.
 *
 * `product.publication_id` is `ON DELETE RESTRICT`, so a priced product would
 * make the delete fail anyway. It is checked here so the answer is a 409
 * naming the problem rather than a 500 out of a foreign key.
 *
 * The audit row survives, because `audit_log.entity_id` is a plain uuid with
 * no foreign key to anything. That is the whole reason it can outlive what it
 * describes.
 *
 * @param id The document to delete.
 * @param actorUserId The admin doing it, from `req.auth`.
 * @throws NotFoundError When no publication has that id.
 * @throws ConflictError When an entitlement or a product references it. The
 *   message says to archive, because that is what the caller actually wants.
 */
export async function deletePublication(
  id: string,
  actorUserId: string,
): Promise<void> {
  const before = await findAdminPublication(id);

  const [[entitlements], [products]] = await Promise.all([
    db
      .select({ total: count() })
      .from(entitlement)
      .where(eq(entitlement.publicationId, id)),
    db.select({ total: count() }).from(product).where(eq(product.publicationId, id)),
  ]);

  if (entitlements.total > 0) {
    throw new ConflictError(
      `${entitlements.total} entitlement(s) reference this publication, and deleting it would delete them too. Archive it instead.`,
    );
  }

  if (products.total > 0) {
    throw new ConflictError(
      `${products.total} product(s) sell this publication. Retire the product first, or archive the publication instead.`,
    );
  }

  // The audit row goes in first, inside the transaction. Written afterwards
  // it would be lost whenever the delete succeeded and the process died
  // before the log, which is the one ordering that loses the only remaining
  // trace of the row.
  await db.transaction(async (tx) => {
    await tx.insert(auditLog).values({
      actorUserId,
      action: 'publication.delete',
      entityType: 'publication',
      entityId: id,
      beforeData: auditShape(before),
    });

    await tx.delete(publication).where(eq(publication.id, id));

    // After the publication, never before: `file_asset_id` is
    // `ON DELETE SET NULL`, so removing an asset first would quietly blank
    // the column and leave a document with nothing to download if the
    // delete then rolled back.
    for (const asset of [before.file, before.cover]) {
      if (asset) {
        await tx.delete(mediaAsset).where(eq(mediaAsset.id, asset.id));
      }
    }
  });

  // Outside the transaction, because a rollback cannot put a file back. The
  // rows are gone by now, so the worst case is bytes nothing references,
  // which is the same inert orphan a failed upload leaves.
  for (const asset of [before.file, before.cover]) {
    if (asset) {
      try {
        await objectStore().remove(asset.storageKey);
      } catch {
        // Already gone, or a store that is refusing. Neither is worth
        // failing a delete that has already committed.
      }
    }
  }
}
