import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDatabase, db, pingDatabase } from '../db/client';
import { entitlement, mediaAsset, publication, users } from '../db/schema';
import { ForbiddenError, NotFoundError } from '../errors/http-error';
import { publicationListSchema } from './publications.schemas';
import { listPublications, resolvePublicationDownload } from './publications.service';

/** Real Postgres, skipped rather than failed when there is none. */
let reachable = false;
try {
  await pingDatabase();
  reachable = true;
} catch {
  reachable = false;
}

const FREE = 'free-report';
const PAID = 'paid-report';

const query = publicationListSchema.parse({});

/** Just the two slugs this file cares about, keyed for a direct lookup. */
async function cards(userId: string | undefined) {
  const { items } = await listPublications(query, userId);

  return new Map(items.map((item) => [item.slug, item]));
}

describe.skipIf(!reachable)('listPublications', () => {
  let buyerId: string;
  let strangerId: string;

  beforeAll(async () => {
    await db.execute(sql`truncate table users, publication, media_asset cascade`);

    const [buyer, stranger] = await db
      .insert(users)
      .values([
        { email: 'buyer@example.test', passwordHash: 'x' },
        { email: 'stranger@example.test', passwordHash: 'x' },
      ])
      .returning();

    buyerId = buyer.id;
    strangerId = stranger.id;

    // `chk_publication_published` refuses a published row with no file, which
    // is the whole point of the column this test is about.
    const [freeFile, paidFile] = await db
      .insert(mediaAsset)
      .values([
        {
          storageKey: 'private/publications/free.pdf',
          bucket: 'test-bucket',
          visibility: 'private',
          filename: 'free.pdf',
          mimeType: 'application/pdf',
          byteSize: 1,
        },
        {
          storageKey: 'private/publications/paid.pdf',
          bucket: 'test-bucket',
          visibility: 'private',
          filename: 'paid.pdf',
          mimeType: 'application/pdf',
          byteSize: 1,
        },
      ])
      .returning();

    const [, paid] = await db
      .insert(publication)
      .values([
        {
          slug: FREE,
          title: 'A free report',
          publicationType: 'report',
          publishedOn: '2026-01-01',
          fileAssetId: freeFile.id,
          requiresPurchase: false,
          status: 'published',
        },
        {
          slug: PAID,
          title: 'A paid report',
          publicationType: 'report',
          publishedOn: '2026-01-02',
          fileAssetId: paidFile.id,
          requiresPurchase: true,
          status: 'published',
        },
      ])
      .returning();

    // `grant` rather than `purchase`, which `chk_entitlement_purchase` will
    // not accept without a `customer_order` behind it. The access check reads
    // the row, not how it got there.
    await db
      .insert(entitlement)
      .values({ userId: buyerId, publicationId: paid.id, source: 'grant' });
  });

  afterAll(async () => {
    await db.execute(sql`truncate table users, publication, media_asset cascade`);
    await closeDatabase();
  });

  it('locks every file for an anonymous caller, free ones included', async () => {
    const items = await cards(undefined);

    // The card is still advertised. It is the file that needs an account: the
    // library page is public so that it can show what exists, not so that it
    // can hand the documents out.
    expect(items.get(FREE)?.canDownload).toBe(false);
    expect(items.get(PAID)?.canDownload).toBe(false);
  });

  it('still describes the locked documents', async () => {
    const items = await cards(undefined);

    expect(items.get(FREE)?.title).toBe('A free report');
    expect(items.get(FREE)?.requiresPurchase).toBe(false);
  });

  it('unlocks a free document for any signed-in caller', async () => {
    const items = await cards(strangerId);

    expect(items.get(FREE)?.canDownload).toBe(true);
  });

  it('keeps a paywalled document locked without an entitlement', async () => {
    const items = await cards(strangerId);

    expect(items.get(PAID)?.canDownload).toBe(false);
  });

  it('unlocks a paywalled document for the caller who holds it', async () => {
    const items = await cards(buyerId);

    expect(items.get(PAID)?.canDownload).toBe(true);
  });

  it('never puts a storage key on the wire', async () => {
    const items = await cards(buyerId);

    // The bucket is private, so a key is no use to a client and knowing one is
    // the first half of guessing another. Downloads go through the route.
    expect(JSON.stringify(items.get(PAID))).not.toContain('private/publications');
  });

  describe('the download link', () => {
    it('signs a link for a free document and any signed-in caller', async () => {
      const download = await resolvePublicationDownload(FREE, strangerId);

      expect(download.filename).toBe('free.pdf');
      expect(download.url).toContain('private/publications/free.pdf');
    });

    it('counts a download when it hands the link out', async () => {
      const [before] = await db
        .select({ count: publication.downloadCount })
        .from(publication)
        .where(eq(publication.slug, FREE));

      await resolvePublicationDownload(FREE, strangerId);

      const [after] = await db
        .select({ count: publication.downloadCount })
        .from(publication)
        .where(eq(publication.slug, FREE));

      expect(after.count).toBe(before.count + 1);
    });

    it('refuses a paywalled document to a caller who has not bought it', async () => {
      await expect(resolvePublicationDownload(PAID, strangerId)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });

    it('serves a paywalled document to the caller who holds it', async () => {
      const download = await resolvePublicationDownload(PAID, buyerId);

      expect(download.filename).toBe('paid.pdf');
    });

    it('answers a slug nobody has published with a 404', async () => {
      await expect(
        resolvePublicationDownload('no-such-report', buyerId),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });
});
