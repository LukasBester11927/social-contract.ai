import { eq, sql } from 'drizzle-orm';
import type { UserRole } from '@social-contracts/shared/api-types';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { closeTestServer, testServer } from '../test-server';
import { passwordHasher } from '../auth/password';
import { signAccessToken } from '../auth/tokens.service';
import { closeDatabase, db, pingDatabase } from '../db/client';
import {
  auditLog,
  entitlement,
  indexScope,
  mediaAsset,
  publication,
  reportingPeriod,
  users,
} from '../db/schema';
import { country } from '../db/schema/country';
import { MemoryObjectStore, setObjectStore } from '../storage/object-store';

/**
 * These exercise a real Postgres. When no database is reachable the whole
 * block is skipped rather than failed, so `npm test` still passes for someone
 * who has not run `npm run db:up`.
 */
let reachable = false;
try {
  await pingDatabase();
  reachable = true;
} catch {
  reachable = false;
}

const app = createApp();
const server = await testServer(app);

afterAll(() => closeTestServer(server));

const PREFIX = '/api';
const PASSWORD = 'a-sufficiently-long-password';

/**
 * A byte string that starts like a PDF.
 *
 * The upload filter goes by extension, so the content is never parsed. It is
 * a recognisable header anyway, because a test fixture that is the word
 * "test" makes a failure look like a truncation.
 */
const PDF = Buffer.from('%PDF-1.7\nnot really a pdf, but it is bytes\n%%EOF\n');

/** A PNG header, for the same reason the PDF has one. */
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

/** Keeps every account this file makes on a distinct address. */
let seq = 0;

async function makeUser(role: UserRole) {
  const [row] = await db
    .insert(users)
    .values({
      email: `pub-${role}-${(seq += 1)}@example.com`,
      passwordHash: await passwordHasher.hash(PASSWORD),
      role,
      emailVerifiedAt: new Date(),
    })
    .returning();

  return { ...row, header: `Bearer ${await signAccessToken(row)}` };
}

/** Posts a document with the given form fields, a PDF, and optionally a cover. */
function create(
  header: string,
  fields: Record<string, string> = {},
  options: { cover?: boolean } = {},
) {
  const req = request(server)
    .post(`${PREFIX}/admin/publications`)
    .set('Authorization', header);

  for (const [key, value] of Object.entries(fields)) {
    req.field(key, value);
  }

  req.attach('file', PDF, 'audit-outcomes.pdf');

  if (options.cover) {
    req.attach('cover', PNG, 'cover.png');
  }

  return req;
}

/** A published document with a cover, which several tests below start from. */
async function published(header: string, fields: Record<string, string> = {}) {
  const res = await create(header, {
    title: 'Audit Outcomes',
    status: 'published',
    publishedOn: '2025-03-01',
    ...fields,
  });

  expect(res.status).toBe(201);
  return res.body;
}

/**
 * The bucket, for the length of this file.
 *
 * A store of its own rather than the one `objectStore()` would build, so the
 * assertions below can read back exactly what was written without the suite
 * needing MinIO up. `setObjectStore(undefined)` in `afterAll` puts the
 * process back.
 */
const store = new MemoryObjectStore();

/** The bytes at a storage key, or undefined when nothing is there. */
function stored(key: string): Buffer | undefined {
  return store.objects.get(key)?.body;
}

describe.skipIf(!reachable)('admin publication management', () => {
  beforeAll(() => {
    setObjectStore(store);
  });

  afterEach(async () => {
    await db.execute(
      sql`truncate table users, publication, media_asset, country, reporting_period, audit_log, entitlement, product cascade`,
    );
  });

  describe('POST /admin/publications', () => {
    it('refuses an anonymous caller', async () => {
      const res = await request(server)
        .post(`${PREFIX}/admin/publications`)
        .attach('file', PDF, 'report.pdf');

      expect(res.status).toBe(401);
    });

    it('refuses an ordinary user', async () => {
      const reader = await makeUser('user');

      const res = await create(reader.header, { title: 'Audit Outcomes' });

      expect(res.status).toBe(403);
    });

    it('stores the document, the file and an audit row', async () => {
      const editor = await makeUser('admin');

      const res = await create(editor.header, {
        title: 'Audit Outcomes 2024/25',
        abstract: 'What the auditor general found.',
        publicationType: 'report',
        category: 'audit_outcomes',
        requiresPurchase: 'true',
      });

      expect(res.status).toBe(201);
      // Derived from the title, never given, and carrying a random suffix so
      // that two documents sharing a title cannot collide. The slash in a
      // financial year becomes a hyphen like any other separator, rather than
      // being dropped into "202425".
      expect(res.body.slug).toMatch(/^audit-outcomes-2024-25-[a-z0-9]{1,6}$/);
      expect(res.body).toMatchObject({
        title: 'Audit Outcomes 2024/25',
        abstract: 'What the auditor general found.',
        publicationType: 'report',
        category: { code: 'audit_outcomes', name: 'Audit Outcomes' },
        // Never live by accident: publishing is a separate, deliberate PATCH.
        status: 'draft',
        requiresPurchase: true,
        downloadCount: 0,
        cover: null,
        scope: null,
        period: null,
      });
      expect(res.body.file).toMatchObject({
        filename: 'audit-outcomes.pdf',
        mimeType: 'application/pdf',
        byteSize: PDF.byteLength,
      });
      expect(res.headers['cache-control']).toBe('no-store');

      // The bytes really reached the bucket, under a key nobody chose.
      expect(stored(res.body.file.storageKey)?.equals(PDF)).toBe(true);
      // Private, so the only way to it is a URL this API signs.
      expect(res.body.file.storageKey).toMatch(
        /^private\/publications\/[0-9a-f-]+\.pdf$/,
      );

      const [entry] = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.entityId, res.body.id));
      expect(entry.action).toBe('publication.create');
      expect(entry.actorUserId).toBe(editor.id);
    });

    it('stores cover art alongside the PDF when one is sent', async () => {
      const editor = await makeUser('admin');

      const res = await create(
        editor.header,
        { title: 'Audit Outcomes' },
        { cover: true },
      );

      expect(res.status).toBe(201);
      expect(res.body.cover).toMatchObject({
        filename: 'cover.png',
        mimeType: 'image/png',
        byteSize: PNG.byteLength,
      });
      // Under `public/`, which is the whole difference between a cover and
      // the document: one bucket policy is written against that first
      // segment. The uploaded format is kept, nothing here re-encodes it.
      expect(res.body.cover.storageKey).toMatch(/^public\/covers\/[0-9a-f-]+\.png$/);
      expect(stored(res.body.cover.storageKey)?.equals(PNG)).toBe(true);
    });

    it('refuses a cover that is not an image, naming the field', async () => {
      const editor = await makeUser('admin');

      const res = await request(server)
        .post(`${PREFIX}/admin/publications`)
        .set('Authorization', editor.header)
        .field('title', 'Audit Outcomes')
        .attach('file', PDF, 'report.pdf')
        .attach('cover', PDF, 'cover.pdf');

      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain('cover');
    });

    it('refuses a file in a field nothing expects', async () => {
      const editor = await makeUser('admin');

      const res = await request(server)
        .post(`${PREFIX}/admin/publications`)
        .set('Authorization', editor.header)
        .field('title', 'Audit Outcomes')
        .attach('file', PDF, 'report.pdf')
        .attach('extra', PDF, 'extra.pdf');

      expect(res.status).toBe(400);
    });

    it('gives two documents with the same title their own slugs', async () => {
      const editor = await makeUser('admin');

      const first = await create(editor.header, { title: 'Audit Outcomes' });
      const second = await create(editor.header, { title: 'Audit Outcomes' });

      // Honestly sharing a title is normal: an annual report keeps its name.
      // The random suffix is what lets the second one through where a bare
      // derived slug would have collided and been refused.
      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect(second.body.slug).not.toBe(first.body.slug);
      expect(first.body.slug).toMatch(/^audit-outcomes-[a-z0-9]{1,6}$/);
      expect(second.body.slug).toMatch(/^audit-outcomes-[a-z0-9]{1,6}$/);
    });

    it('insists on a file', async () => {
      const editor = await makeUser('admin');

      const res = await request(server)
        .post(`${PREFIX}/admin/publications`)
        .set('Authorization', editor.header)
        .field('title', 'Audit Outcomes');

      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain('file');
    });

    it('refuses anything that is not a PDF', async () => {
      const editor = await makeUser('admin');

      const res = await request(server)
        .post(`${PREFIX}/admin/publications`)
        .set('Authorization', editor.header)
        .field('title', 'Audit Outcomes')
        .attach('file', PDF, 'report.docx');

      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain('.pdf');
    });

    it('refuses a type the check constraint would reject, as a 422', async () => {
      const editor = await makeUser('admin');

      const res = await create(editor.header, {
        title: 'Audit Outcomes',
        publicationType: 'pamphlet',
      });

      expect(res.status).toBe(422);
      expect(res.body.error.details.publicationType).toBeDefined();
    });

    it('will not publish without a date, rather than tripping the constraint', async () => {
      const editor = await makeUser('admin');

      const res = await create(editor.header, {
        title: 'Audit Outcomes',
        status: 'published',
      });

      expect(res.status).toBe(422);
      expect(res.body.error.details.publishedOn).toBeDefined();
    });

    it('publishes in one step when the date comes with it', async () => {
      const editor = await makeUser('admin');

      const res = await create(editor.header, {
        title: 'Audit Outcomes',
        status: 'published',
        publishedOn: '2025-03-01',
      });

      expect(res.status).toBe(201);
      expect(res.body.status).toBe('published');
      expect(res.body.publishedOn).toBe('2025-03-01');
    });

    it('links a reporting period and a scope by their own identifiers', async () => {
      const editor = await makeUser('admin');
      const [za] = await db
        .insert(country)
        .values({ isoCode: 'ZA', name: 'South Africa', slug: 'south-africa' })
        .returning();
      await db.insert(reportingPeriod).values({
        label: '2024/25',
        periodStart: '2024-07-01',
        periodEnd: '2025-06-30',
        isPublished: true,
      });
      await db.insert(indexScope).values({
        scopeType: 'national',
        countryId: za.id,
        slug: 'za',
        displayName: 'South Africa',
      });

      const res = await create(editor.header, {
        title: 'National Overview',
        year: '2024/25',
        scope: 'za',
      });

      expect(res.status).toBe(201);
      expect(res.body.period).toMatchObject({ label: '2024/25' });
      expect(res.body.scope).toMatchObject({ slug: 'za', displayName: 'South Africa' });
    });

    it('rejects a year no period carries', async () => {
      const editor = await makeUser('admin');

      const res = await create(editor.header, {
        title: 'National Overview',
        year: '1999/00',
      });

      expect(res.status).toBe(400);
    });
  });

  describe('GET /admin/publications', () => {
    it('lists drafts, which the public endpoint does not', async () => {
      const editor = await makeUser('admin');
      await create(editor.header, { title: 'A Draft Report' });

      const [admin, publicList] = await Promise.all([
        request(server)
          .get(`${PREFIX}/admin/publications`)
          .set('Authorization', editor.header),
        request(server).get(`${PREFIX}/publications`),
      ]);

      expect(admin.status).toBe(200);
      expect(admin.body.items).toHaveLength(1);
      expect(admin.body.meta).toMatchObject({
        page: 1,
        pageSize: 25,
        totalItems: 1,
        totalPages: 1,
      });
      expect(publicList.body.items).toHaveLength(0);
    });

    it('filters on status, type and search, and counts under the filter', async () => {
      const editor = await makeUser('admin');
      await create(editor.header, {
        title: 'Procurement Brief',
        publicationType: 'brief',
      });
      await create(editor.header, {
        title: 'Audit Outcomes',
        status: 'published',
        publishedOn: '2025-03-01',
      });

      const byStatus = await request(server)
        .get(`${PREFIX}/admin/publications?status=published`)
        .set('Authorization', editor.header);
      expect(byStatus.body.items.map((item: { title: string }) => item.title)).toEqual([
        'Audit Outcomes',
      ]);
      expect(byStatus.body.meta.totalItems).toBe(1);

      const byType = await request(server)
        .get(`${PREFIX}/admin/publications?type=brief`)
        .set('Authorization', editor.header);
      expect(byType.body.items).toHaveLength(1);

      const bySearch = await request(server)
        .get(`${PREFIX}/admin/publications?search=procure`)
        .set('Authorization', editor.header);
      expect(bySearch.body.items).toHaveLength(1);
    });

    it('orders by when the document was created, so drafts are not buried', async () => {
      const editor = await makeUser('admin');
      // The first one is published and dated; the second is an undated draft.
      // Ordering on `published_on` would put the draft last, which is the
      // opposite of what this screen is opened for.
      await create(editor.header, {
        title: 'Older Published',
        status: 'published',
        publishedOn: '2020-01-01',
      });
      await create(editor.header, { title: 'Newer Draft' });

      const res = await request(server)
        .get(`${PREFIX}/admin/publications`)
        .set('Authorization', editor.header);

      expect(res.body.items.map((item: { title: string }) => item.title)).toEqual([
        'Newer Draft',
        'Older Published',
      ]);
    });
  });

  describe('GET /admin/publications/:id', () => {
    it('404s on an id nothing uses', async () => {
      const editor = await makeUser('admin');

      const res = await request(server)
        .get(`${PREFIX}/admin/publications/3f1c5c2e-0000-4000-8000-000000000000`)
        .set('Authorization', editor.header);

      expect(res.status).toBe(404);
    });

    it('422s on a path segment that is not a uuid', async () => {
      const editor = await makeUser('admin');

      const res = await request(server)
        .get(`${PREFIX}/admin/publications/not-a-uuid`)
        .set('Authorization', editor.header);

      expect(res.status).toBe(422);
    });
  });

  describe('the URLs in a response', () => {
    it('gives the list and the detail a URL for every asset', async () => {
      const editor = await makeUser('admin');
      const created = await create(
        editor.header,
        { title: 'Audit Outcomes' },
        { cover: true },
      );
      const id = created.body.id;

      const [list, detail] = await Promise.all([
        request(server)
          .get(`${PREFIX}/admin/publications`)
          .set('Authorization', editor.header),
        request(server)
          .get(`${PREFIX}/admin/publications/${id}`)
          .set('Authorization', editor.header),
      ]);

      for (const record of [list.body.items[0], detail.body]) {
        // The PDF is private, so its URL is signed and runs out. The cover is
        // public, so it is the durable address a crawler can come back to.
        expect(record.file.url).toContain(record.file.storageKey);
        expect(record.file.url).toContain('expires_in=');
        expect(record.cover.url).toContain(record.cover.storageKey);
        expect(record.cover.url).not.toContain('expires_in=');
        // The storage key is still there, for support rather than fetching.
        expect(record.cover.storageKey).toContain('public/covers/');
      }
    });

    it('gives the public card a cover URL whoever is asking', async () => {
      const admin = await makeUser('admin');
      await create(
        admin.header,
        { title: 'Audit Outcomes', status: 'published', publishedOn: '2025-03-01' },
        { cover: true },
      );

      const anonymous = await request(server).get(`${PREFIX}/publications`);

      expect(anonymous.body.items[0].coverUrl).toContain('public/covers/');
      // Not signed in, so no download. The cover is not gated with it.
      expect(anonymous.body.items[0].canDownload).toBe(false);
    });

    it('has no cover URL on a document without one', async () => {
      const admin = await makeUser('admin');
      await published(admin.header);

      const res = await request(server).get(`${PREFIX}/publications`);

      expect(res.body.items[0].coverUrl).toBeNull();
    });

    /**
     * A key is no use to a client, the bucket being private, and knowing one
     * is the first half of guessing another. It stays off the public card
     * even for the caller who may download the document.
     */
    it('keeps storage keys off the public card', async () => {
      const admin = await makeUser('admin');
      const reader = await makeUser('user');
      await create(
        admin.header,
        { title: 'Audit Outcomes', status: 'published', publishedOn: '2025-03-01' },
        { cover: true },
      );

      const res = await request(server)
        .get(`${PREFIX}/publications`)
        .set('Authorization', reader.header);

      expect(res.body.items[0].canDownload).toBe(true);
      expect(JSON.stringify(res.body.items[0])).not.toContain('private/publications');
    });
  });

  describe('PATCH /admin/publications/:id', () => {
    it('changes fields and writes a before and after audit row', async () => {
      const editor = await makeUser('admin');
      const created = await create(editor.header, { title: 'Audit Outcomes' });

      const res = await request(server)
        .patch(`${PREFIX}/admin/publications/${created.body.id}`)
        .set('Authorization', editor.header)
        .field('title', 'Audit Outcomes, revised')
        .field('category', 'financial_management');

      expect(res.status).toBe(200);
      expect(res.body.title).toBe('Audit Outcomes, revised');
      expect(res.body.category.code).toBe('financial_management');
      // The slug is not rewritten from the new title: a link already given out
      // keeps working.
      expect(res.body.slug).toBe(created.body.slug);

      const [entry] = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, 'publication.update'));
      expect(entry.beforeData).toMatchObject({ title: 'Audit Outcomes' });
      expect(entry.afterData).toMatchObject({ title: 'Audit Outcomes, revised' });
    });

    it('clears a field sent empty', async () => {
      const editor = await makeUser('admin');
      const created = await create(editor.header, {
        title: 'Audit Outcomes',
        abstract: 'Something provisional.',
      });

      const res = await request(server)
        .patch(`${PREFIX}/admin/publications/${created.body.id}`)
        .set('Authorization', editor.header)
        .field('abstract', '');

      expect(res.status).toBe(200);
      expect(res.body.abstract).toBeNull();
    });

    it('replaces the file and leaves the old asset behind', async () => {
      const editor = await makeUser('admin');
      const created = await create(editor.header, { title: 'Audit Outcomes' });
      const second = Buffer.from('%PDF-1.7\nsecond edition\n%%EOF\n');

      const res = await request(server)
        .patch(`${PREFIX}/admin/publications/${created.body.id}`)
        .set('Authorization', editor.header)
        .attach('file', second, 'audit-outcomes-v2.pdf');

      expect(res.status).toBe(200);
      expect(res.body.file.id).not.toBe(created.body.file.id);
      expect(res.body.file.filename).toBe('audit-outcomes-v2.pdf');

      expect(stored(res.body.file.storageKey)?.equals(second)).toBe(true);

      // The superseded edition is still there. Somebody may have been sold it.
      const assets = await db.select().from(mediaAsset);
      expect(assets).toHaveLength(2);
      expect(stored(created.body.file.storageKey)?.equals(PDF)).toBe(true);
    });

    /**
     * `express.json()` is mounted app-wide, so a PATCH with no file arrives
     * as JSON perfectly happily and a client has no reason to think it
     * should not. The boolean is the part that would otherwise break: the
     * multipart form sends the string `"false"`, and a schema that only knew
     * that shape would answer 422 to a real `false`.
     */
    it('takes a JSON body too, real booleans and all', async () => {
      const editor = await makeUser('admin');
      const created = await create(editor.header, {
        title: 'Audit Outcomes',
        requiresPurchase: 'true',
      });

      const res = await request(server)
        .patch(`${PREFIX}/admin/publications/${created.body.id}`)
        .set('Authorization', editor.header)
        .send({ requiresPurchase: false, title: 'Audit Outcomes, free' });

      expect(res.status).toBe(200);
      expect(res.body.requiresPurchase).toBe(false);
      expect(res.body.title).toBe('Audit Outcomes, free');
    });

    it('refuses a PATCH with neither a field nor a file', async () => {
      const editor = await makeUser('admin');
      const created = await create(editor.header, { title: 'Audit Outcomes' });

      const res = await request(server)
        .patch(`${PREFIX}/admin/publications/${created.body.id}`)
        .set('Authorization', editor.header)
        .field('unknown', 'ignored');

      expect(res.status).toBe(400);
    });

    it('will not publish a document that still has no date', async () => {
      const editor = await makeUser('admin');
      const created = await create(editor.header, { title: 'Audit Outcomes' });

      const res = await request(server)
        .patch(`${PREFIX}/admin/publications/${created.body.id}`)
        .set('Authorization', editor.header)
        .field('status', 'published');

      expect(res.status).toBe(400);
      expect(res.body.error.details.publishedOn).toBeDefined();
    });

    it('publishes once the date is there, and the public list picks it up', async () => {
      const editor = await makeUser('admin');
      const created = await create(editor.header, { title: 'Audit Outcomes' });

      const res = await request(server)
        .patch(`${PREFIX}/admin/publications/${created.body.id}`)
        .set('Authorization', editor.header)
        .field('status', 'published')
        .field('publishedOn', '2025-03-01');

      expect(res.status).toBe(200);

      const library = await request(server).get(`${PREFIX}/publications`);
      expect(library.body.items.map((item: { slug: string }) => item.slug)).toEqual([
        created.body.slug,
      ]);
    });

    it('archives rather than deleting, and that takes it off the public list', async () => {
      const editor = await makeUser('admin');
      const created = await create(editor.header, {
        title: 'Audit Outcomes',
        status: 'published',
        publishedOn: '2025-03-01',
      });

      const res = await request(server)
        .patch(`${PREFIX}/admin/publications/${created.body.id}`)
        .set('Authorization', editor.header)
        .field('status', 'archived');

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('archived');

      const library = await request(server).get(`${PREFIX}/publications`);
      expect(library.body.items).toHaveLength(0);

      // The row is still there: `entitlement` and `product` reference it.
      const rows = await db.select().from(publication);
      expect(rows).toHaveLength(1);
    });

    it('replaces the cover, and clears it on request', async () => {
      const editor = await makeUser('admin');
      const created = await create(
        editor.header,
        { title: 'Audit Outcomes' },
        { cover: true },
      );
      const second = Buffer.from('89504e470d0a1a0a00000000', 'hex');

      const replaced = await request(server)
        .patch(`${PREFIX}/admin/publications/${created.body.id}`)
        .set('Authorization', editor.header)
        .attach('cover', second, 'cover-v2.png');

      expect(replaced.status).toBe(200);
      expect(replaced.body.cover.filename).toBe('cover-v2.png');
      expect(replaced.body.cover.id).not.toBe(created.body.cover.id);
      // The PDF is untouched: the two files are independent parts.
      expect(replaced.body.file.id).toBe(created.body.file.id);

      // The replaced cover is gone, row and bytes. Unlike a superseded PDF,
      // which is kept because somebody may have been sold that edition, a
      // thumbnail nothing points at is just litter.
      expect(stored(created.body.cover.storageKey)).toBeUndefined();

      const cleared = await request(server)
        .patch(`${PREFIX}/admin/publications/${created.body.id}`)
        .set('Authorization', editor.header)
        .field('clearCover', 'true');

      expect(cleared.status).toBe(200);
      expect(cleared.body.cover).toBeNull();
      expect(stored(replaced.body.cover.storageKey)).toBeUndefined();

      // The PDF is still there through all of it.
      expect(stored(created.body.file.storageKey)?.equals(PDF)).toBe(true);
    });

    it('takes a new cover over a clear when a request carries both', async () => {
      const editor = await makeUser('admin');
      const created = await create(editor.header, { title: 'Audit Outcomes' });

      const res = await request(server)
        .patch(`${PREFIX}/admin/publications/${created.body.id}`)
        .set('Authorization', editor.header)
        .field('clearCover', 'true')
        .attach('cover', PNG, 'cover.png');

      expect(res.status).toBe(200);
      expect(res.body.cover).not.toBeNull();
    });

    it('counts a cover on its own as a change', async () => {
      const editor = await makeUser('admin');
      const created = await create(editor.header, { title: 'Audit Outcomes' });

      const res = await request(server)
        .patch(`${PREFIX}/admin/publications/${created.body.id}`)
        .set('Authorization', editor.header)
        .attach('cover', PNG, 'cover.png');

      expect(res.status).toBe(200);
    });
  });

  describe('DELETE /admin/publications/:id', () => {
    it('refuses an ordinary user', async () => {
      // This used to assert that an editor could file a report but not
      // delete one. With two roles there is no account that can do the first
      // and not the second, so what is left to prove is that a reader reaches
      // neither. The document is created by an admin because a reader cannot
      // create one either.
      const owner = await makeUser('admin');
      const reader = await makeUser('user');
      const created = await create(owner.header, { title: 'Audit Outcomes' });

      const res = await request(server)
        .delete(`${PREFIX}/admin/publications/${created.body.id}`)
        .set('Authorization', reader.header);

      expect(res.status).toBe(403);
    });

    it('removes the row, its assets and its bytes', async () => {
      const admin = await makeUser('admin');
      const created = await create(
        admin.header,
        { title: 'Audit Outcomes' },
        { cover: true },
      );

      const res = await request(server)
        .delete(`${PREFIX}/admin/publications/${created.body.id}`)
        .set('Authorization', admin.header);

      expect(res.status).toBe(204);
      expect(await db.select().from(publication)).toHaveLength(0);
      expect(await db.select().from(mediaAsset)).toHaveLength(0);
      expect(stored(created.body.file.storageKey)).toBeUndefined();
      expect(stored(created.body.cover.storageKey)).toBeUndefined();
    });

    it('leaves the audit trail behind, which is the point of it', async () => {
      const admin = await makeUser('admin');
      const created = await create(admin.header, { title: 'Audit Outcomes' });

      await request(server)
        .delete(`${PREFIX}/admin/publications/${created.body.id}`)
        .set('Authorization', admin.header);

      const [entry] = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, 'publication.delete'));
      expect(entry.entityId).toBe(created.body.id);
      expect(entry.actorUserId).toBe(admin.id);
      expect(entry.beforeData).toMatchObject({ title: 'Audit Outcomes' });
    });

    /**
     * The guard that makes a hard delete defensible.
     * `entitlement.publication_id` cascades, so without this the row
     * recording that somebody bought the report would vanish with the report,
     * silently, and a refund request would have nothing to check against.
     */
    it('refuses when somebody holds an entitlement, and keeps everything', async () => {
      const admin = await makeUser('admin');
      const buyer = await makeUser('user');
      const created = await published(admin.header);

      await db.insert(entitlement).values({
        userId: buyer.id,
        publicationId: created.id,
        source: 'grant',
      });

      const res = await request(server)
        .delete(`${PREFIX}/admin/publications/${created.id}`)
        .set('Authorization', admin.header);

      expect(res.status).toBe(409);
      expect(res.body.error.message).toContain('Archive it instead');
      expect(await db.select().from(publication)).toHaveLength(1);
      expect(await db.select().from(entitlement)).toHaveLength(1);
    });

    it('refuses on a revoked entitlement too, because that is a refund', async () => {
      const admin = await makeUser('admin');
      const buyer = await makeUser('user');
      const created = await published(admin.header);

      await db.insert(entitlement).values({
        userId: buyer.id,
        publicationId: created.id,
        source: 'grant',
        revokedAt: new Date(),
      });

      const res = await request(server)
        .delete(`${PREFIX}/admin/publications/${created.id}`)
        .set('Authorization', admin.header);

      expect(res.status).toBe(409);
    });

    it('404s on an id nothing uses', async () => {
      const admin = await makeUser('admin');

      const res = await request(server)
        .delete(`${PREFIX}/admin/publications/3f1c5c2e-0000-4000-8000-000000000000`)
        .set('Authorization', admin.header);

      expect(res.status).toBe(404);
    });
  });
});

describe.skipIf(!reachable)('GET /publications/:slug/download', () => {
  beforeAll(() => {
    setObjectStore(store);
  });

  afterEach(async () => {
    await db.execute(
      sql`truncate table users, publication, media_asset, audit_log, entitlement cascade`,
    );
  });

  it('refuses an anonymous caller', async () => {
    const admin = await makeUser('admin');
    const doc = await published(admin.header);

    const res = await request(server).get(
      `${PREFIX}/publications/${doc.slug}/download`,
    );

    expect(res.status).toBe(401);
  });

  it('refuses a caller whose address is still unconfirmed', async () => {
    const admin = await makeUser('admin');
    const doc = await published(admin.header);

    const [row] = await db
      .insert(users)
      .values({
        email: `unverified-${(seq += 1)}@example.com`,
        passwordHash: await passwordHasher.hash(PASSWORD),
        role: 'user',
      })
      .returning();

    const res = await request(server)
      .get(`${PREFIX}/publications/${doc.slug}/download`)
      .set('Authorization', `Bearer ${await signAccessToken(row)}`);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  /**
   * JSON and not a 302. The access token lives in a signal and is put on the
   * wire by an interceptor, so a redirect followed by a plain `<a href>`
   * navigation would arrive with no Authorization header at all.
   */
  it('signs a link to a free report for any verified account, staff or not', async () => {
    const admin = await makeUser('admin');
    const reader = await makeUser('user');
    const doc = await published(admin.header);

    const res = await request(server)
      .get(`${PREFIX}/publications/${doc.slug}/download`)
      .set('Authorization', reader.header);

    expect(res.status).toBe(200);
    expect(res.body.filename).toBe('audit-outcomes.pdf');
    expect(res.headers['cache-control']).toBe('no-store');
    // The link expires, which is what a permanent URL to a report would not.
    expect(Date.parse(res.body.expiresAt)).toBeGreaterThan(Date.now());

    // It points at this document's own object, and the bytes behind it are
    // the ones that were uploaded.
    const [asset] = await db
      .select()
      .from(mediaAsset)
      .where(eq(mediaAsset.id, doc.file.id));
    expect(res.body.url).toContain(asset.storageKey);
    expect(stored(asset.storageKey)?.equals(PDF)).toBe(true);
  });

  /**
   * Counted when the link is handed out, not when the bytes move. The fetch
   * goes straight to the bucket and this process never hears about it, so
   * links issued is the closest honest thing.
   */
  it('counts the download', async () => {
    const admin = await makeUser('admin');
    const reader = await makeUser('user');
    const doc = await published(admin.header);

    await request(server)
      .get(`${PREFIX}/publications/${doc.slug}/download`)
      .set('Authorization', reader.header);

    const [row] = await db.select().from(publication);
    expect(row.downloadCount).toBe(1);
  });

  it('refuses a paywalled report to an account that has not bought it', async () => {
    const admin = await makeUser('admin');
    const reader = await makeUser('user');
    const doc = await published(admin.header, { requiresPurchase: 'true' });

    const res = await request(server)
      .get(`${PREFIX}/publications/${doc.slug}/download`)
      .set('Authorization', reader.header);

    expect(res.status).toBe(403);
  });

  it('signs a link for an account holding a live entitlement', async () => {
    const admin = await makeUser('admin');
    const buyer = await makeUser('user');
    const doc = await published(admin.header, { requiresPurchase: 'true' });

    await db.insert(entitlement).values({
      userId: buyer.id,
      publicationId: doc.id,
      source: 'grant',
    });

    const res = await request(server)
      .get(`${PREFIX}/publications/${doc.slug}/download`)
      .set('Authorization', buyer.header);

    expect(res.status).toBe(200);
    expect(res.body.filename).toBe('audit-outcomes.pdf');
  });

  it.each([
    ['revoked', { revokedAt: new Date() }],
    // Granted in the past as well as expired in it: `chk_entitlement_window`
    // requires `expires_at > granted_at`, so an expiry alone is a row the
    // database is right to refuse.
    [
      'expired',
      {
        grantedAt: new Date(Date.now() - 7_200_000),
        expiresAt: new Date(Date.now() - 3_600_000),
      },
    ],
  ])('refuses on a %s entitlement', async (_label, overrides) => {
    const admin = await makeUser('admin');
    const buyer = await makeUser('user');
    const doc = await published(admin.header, { requiresPurchase: 'true' });

    await db.insert(entitlement).values({
      userId: buyer.id,
      publicationId: doc.id,
      source: 'grant',
      ...overrides,
    });

    const res = await request(server)
      .get(`${PREFIX}/publications/${doc.slug}/download`)
      .set('Authorization', buyer.header);

    expect(res.status).toBe(403);
  });

  /**
   * A draft is not "not yet purchasable", it is something nobody has agreed
   * to release. An editor checks one through the URL on the admin record, and
   * this route must not be a way around the status column.
   */
  it('404s on a draft, even for an admin', async () => {
    const admin = await makeUser('admin');
    const draft = await create(admin.header, { title: 'Audit Outcomes' });

    const res = await request(server)
      .get(`${PREFIX}/publications/${draft.body.slug}/download`)
      .set('Authorization', admin.header);

    expect(res.status).toBe(404);
  });

  it('404s on an archived one', async () => {
    const admin = await makeUser('admin');
    const doc = await published(admin.header);
    await request(server)
      .patch(`${PREFIX}/admin/publications/${doc.id}`)
      .set('Authorization', admin.header)
      .field('status', 'archived');

    const res = await request(server)
      .get(`${PREFIX}/publications/${doc.slug}/download`)
      .set('Authorization', admin.header);

    expect(res.status).toBe(404);
  });

  it('422s on a slug that is not slug-shaped', async () => {
    const reader = await makeUser('user');

    const res = await request(server)
      .get(`${PREFIX}/publications/..%2Fetc%2Fpasswd/download`)
      .set('Authorization', reader.header);

    expect(res.status).toBe(422);
  });
});

/**
 * The paywall stops at the PDF, which is why a cover is the one thing a
 * publication files under the `public/` prefix: no route of ours stands
 * between an anonymous visitor and the art that advertises a locked report.
 */
describe.skipIf(!reachable)('cover art on a public card', () => {
  beforeAll(() => {
    setObjectStore(store);
  });

  afterEach(async () => {
    await db.execute(
      sql`truncate table users, publication, media_asset, audit_log, entitlement cascade`,
    );
  });

  it('gives an anonymous visitor a durable URL to a paywalled document', async () => {
    const admin = await makeUser('admin');
    await create(
      admin.header,
      {
        title: 'Audit Outcomes',
        status: 'published',
        publishedOn: '2025-03-01',
        requiresPurchase: 'true',
      },
      { cover: true },
    );

    const res = await request(server).get(`${PREFIX}/publications`);

    const card = res.body.items[0];
    expect(card.canDownload).toBe(false);
    expect(card.coverUrl).toContain('public/covers/');
    // Durable rather than signed: an og:image a crawler fetches days later
    // has to still work.
    expect(card.coverUrl).not.toContain('expires_in=');
  });

  it('has no cover URL for a document with none', async () => {
    const admin = await makeUser('admin');
    await published(admin.header);

    const res = await request(server).get(`${PREFIX}/publications`);

    expect(res.body.items[0].coverUrl).toBeNull();
  });

  it("does not list a draft's cover, which is the admin record's job", async () => {
    const admin = await makeUser('admin');
    const created = await create(
      admin.header,
      { title: 'Audit Outcomes' },
      { cover: true },
    );

    const publicRes = await request(server).get(`${PREFIX}/publications`);

    expect(publicRes.body.items).toHaveLength(0);
    expect(created.body.cover.url).toContain(created.body.cover.storageKey);
  });
});

/**
 * Last, and once. The pool is process-wide, so a `closeDatabase` inside any
 * describe above would take whichever block runs after it out with a
 * "Called end on pool more than once".
 */
afterAll(async () => {
  setObjectStore(undefined);

  if (reachable) {
    await closeDatabase();
  }
});
