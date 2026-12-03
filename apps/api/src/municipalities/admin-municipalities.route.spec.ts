import type { UserRole } from '@social-contracts/shared/api-types';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { createApp } from '../app';
import { passwordHasher } from '../auth/password';
import { signAccessToken } from '../auth/tokens.service';
import { closeDatabase, db, pingDatabase } from '../db/client';
import {
  auditLog,
  datasetImport,
  indexScope,
  metricDefinition,
  mediaAsset,
  metricValue,
  municipality,
  municipalityType,
  pillar,
  province,
  reportingPeriod,
  users,
} from '../db/schema';
import { country } from '../db/schema/country';
import {
  buildSciWorkbook,
  SCI_FIXTURE_YEAR,
  TWO_PILLARS,
} from '../imports/sci-workbook.fixture';
import {
  MemoryObjectStore,
  setObjectStore,
  UnconfiguredObjectStore,
} from '../storage/object-store';
import { closeTestServer, testServer } from '../test-server';

/**
 * These exercise a real Postgres. When no database is reachable the whole
 * block is skipped rather than failed, so `npm test` still passes for
 * someone who has not run `npm run db:up`.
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

afterAll(async () => {
  await closeTestServer(server);
  await closeDatabase();
});

const PATH = '/api/admin/municipalities';
const PASSWORD = 'a-sufficiently-long-password';

/** A two-column sheet the metric importer reads without complaint. */
const SHEET = Buffer.from('metric_code,score\nwater_reliability,7.5\n');

/** Keeps every account this file makes on a distinct address. */
let seq = 0;

async function makeUser(role: UserRole) {
  const [row] = await db
    .insert(users)
    .values({
      email: `muni-${role}-${(seq += 1)}@example.com`,
      passwordHash: await passwordHasher.hash(PASSWORD),
      role,
      emailVerifiedAt: new Date(),
    })
    .returning();

  return { ...row, header: `Bearer ${await signAccessToken(row)}` };
}

/** The four fields a create cannot do without. */
const MINIMUM = {
  name: 'Swartland',
  demarcationCode: 'WC015',
  province: 'WC',
  type: 'local',
};

/** Posts a municipality, optionally with a spreadsheet attached. */
function create(
  header: string,
  fields: Record<string, string> = MINIMUM,
  sheet?: Buffer,
  // The extension decides which reader opens the file, so a workbook case
  // has to send one. Defaults to the CSV most of these upload.
  filename = 'readings.csv',
) {
  const req = request(server).post(PATH).set('Authorization', header);

  for (const [key, value] of Object.entries(fields)) {
    req.field(key, value);
  }

  if (sheet) {
    req.attach('data', sheet, filename);
  }

  return req;
}

/**
 * The bucket, for the length of this file. The importer keeps a copy of
 * every spreadsheet it reads, and a store of its own means the suite does
 * not need MinIO up to do it.
 */
const store = new MemoryObjectStore();

describe.skipIf(!reachable)('admin municipality management', () => {
  let admin: Awaited<ReturnType<typeof makeUser>>;

  beforeAll(() => {
    setObjectStore(store);
  });

  afterAll(() => {
    setObjectStore(undefined);
  });

  beforeEach(async () => {
    await db.execute(
      sql`truncate table users, country, municipality_type, pillar, reporting_period, metric_definition, dataset, audit_log, media_asset cascade`,
    );

    const [za] = await db
      .insert(country)
      .values({ isoCode: 'ZA', name: 'South Africa', slug: 'south-africa' })
      .returning();

    await db.insert(province).values([
      {
        countryId: za.id,
        code: 'ZA-WC',
        abbreviation: 'WC',
        name: 'Western Cape',
        slug: 'western-cape',
      },
      {
        countryId: za.id,
        code: 'ZA-EC',
        abbreviation: 'EC',
        name: 'Eastern Cape',
        slug: 'eastern-cape',
      },
    ]);

    await db.insert(municipalityType).values([
      {
        code: 'local',
        name: 'Local Municipality',
        shortLabel: 'Local',
        categoryLetter: 'B',
      },
      {
        code: 'district',
        name: 'District Municipality',
        shortLabel: 'District',
        categoryLetter: 'C',
      },
    ]);

    await db.insert(reportingPeriod).values([
      {
        label: '2024/25',
        periodStart: '2024-07-01',
        periodEnd: '2025-06-30',
        isPublished: true,
      },
      // The year the SCI workbook fixture reports against. The flat CSV cases
      // below use the one above; only the workbook case needs this.
      {
        label: SCI_FIXTURE_YEAR,
        periodStart: '2025-07-01',
        periodEnd: '2026-06-30',
        isPublished: true,
      },
    ]);

    // An SCI workbook is filed by pillar, so its sheets have to name rows
    // that exist. The flat format has no pillars and ignores these.
    await db.insert(pillar).values([
      { code: 'audit_outcomes', name: 'Audit Outcomes', displayOrder: 1 },
      { code: 'procurement_scm', name: 'Procurement and SCM', displayOrder: 2 },
    ]);

    await db
      .insert(metricDefinition)
      .values({ code: 'water_reliability', name: 'Water service reliability' });

    admin = await makeUser('admin');
  });

  afterEach(async () => {
    await db.execute(
      sql`truncate table users, country, municipality_type, pillar, reporting_period, metric_definition, dataset, audit_log, media_asset cascade`,
    );
  });

  describe('POST /admin/municipalities', () => {
    it('refuses an anonymous caller', async () => {
      const res = await request(server).post(PATH).field('name', 'Swartland');

      expect(res.status).toBe(401);
    });

    it('refuses an ordinary user, who may not add to the register', async () => {
      const user = await makeUser('user');
      const res = await create(user.header);

      expect(res.status).toBe(403);
    });

    it('creates the municipality and the index scope it hangs data off', async () => {
      const res = await create(admin.header);

      expect(res.status).toBe(201);
      expect(res.body.municipality).toMatchObject({
        demarcationCode: 'WC015',
        name: 'Swartland',
        slug: 'swartland',
        isPublished: false,
        province: { abbreviation: 'WC' },
        type: { code: 'local' },
        metricValueCount: 0,
      });
      expect(res.body.import).toBeNull();

      // The scope is the point. Without it the municipality can never carry
      // a reading, a score or an action plan.
      const [scope] = await db
        .select()
        .from(indexScope)
        .where(eq(indexScope.slug, 'swartland'));

      expect(scope).toMatchObject({ scopeType: 'municipal', displayName: 'Swartland' });
      expect(res.body.municipality.indexScopeSlug).toBe('swartland');
    });

    it('records who created it', async () => {
      await create(admin.header);

      const [entry] = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, 'municipality.create'));

      expect(entry).toMatchObject({
        actorUserId: admin.id,
        entityType: 'municipality',
      });
    });

    it('applies an attached spreadsheet to the period it names', async () => {
      const res = await create(
        admin.header,
        { ...MINIMUM, periodStart: '2024-07-01', periodEnd: '2025-06-30' },
        SHEET,
      );

      expect(res.status).toBe(201);
      expect(res.body.import).toMatchObject({
        status: 'applied',
        acceptedRowCount: 1,
        municipality: { code: 'WC015' },
        period: { label: '2024/25' },
      });

      const readings = await db.select().from(metricValue);
      expect(readings).toHaveLength(1);
      expect(res.body.municipality.metricValueCount).toBe(1);
    });

    it('backs the spreadsheet up privately, and will not let it be deleted', async () => {
      const res = await create(
        admin.header,
        { ...MINIMUM, periodStart: '2024-07-01', periodEnd: '2025-06-30' },
        SHEET,
      );

      expect(res.status).toBe(201);

      const [record] = await db.select().from(datasetImport);
      const [asset] = await db
        .select()
        .from(mediaAsset)
        .where(eq(mediaAsset.id, record.sourceAssetId as string));

      expect(asset.visibility).toBe('private');
      expect(asset.storageKey).toMatch(/(^|\/)private\/imports\//);
      expect(store.objects.get(asset.storageKey)?.body.equals(SHEET)).toBe(true);

      const removed = await request(server)
        .delete(`/api/admin/media/${asset.id}`)
        .set('Authorization', admin.header);

      expect(removed.status).toBe(409);
      expect(store.objects.has(asset.storageKey)).toBe(true);
    });

    it('creates nothing when the spreadsheet cannot be backed up', async () => {
      // A municipality with readings and no copy of the file they came from
      // is the state the backup exists to rule out, so a bucket that is down
      // stops the whole request before the insert.
      setObjectStore(new UnconfiguredObjectStore());

      try {
        const res = await create(
          admin.header,
          { ...MINIMUM, periodStart: '2024-07-01', periodEnd: '2025-06-30' },
          SHEET,
        );

        expect(res.status).toBe(503);
        expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
        expect(await db.select().from(municipality)).toHaveLength(0);
        expect(await db.select().from(datasetImport)).toHaveLength(0);
      } finally {
        setObjectStore(store);
      }
    });

    it('keeps the municipality when the spreadsheet is rejected', async () => {
      // An unknown metric code stops the file. The register entry somebody
      // typed is still worth keeping, and a corrected sheet is re-uploaded
      // rather than retyped.
      const res = await create(
        admin.header,
        { ...MINIMUM, periodStart: '2024-07-01', periodEnd: '2025-06-30' },
        Buffer.from('metric_code,score\nno_such_metric,7.5\n'),
      );

      expect(res.status).toBe(201);
      expect(res.body.import.status).toBe('rejected');
      expect(res.body.import.issues[0].errorCode).toBe('UNKNOWN_METRIC');
      expect(res.body.municipality.demarcationCode).toBe('WC015');
      expect(await db.select().from(metricValue)).toHaveLength(0);
    });

    it('reads an SCI workbook, and writes its pillars and headline', async () => {
      // The shape the client's municipal dashboard actually has: a summary
      // sheet and one sheet per pillar, with the metric table starting part
      // way down each. Nothing on the request says which format it is; the
      // importer decides from the file, so this also covers that detection
      // surviving the create route.
      const res = await create(
        admin.header,
        { ...MINIMUM, periodStart: '2025-07-01', periodEnd: '2026-06-30' },
        await buildSciWorkbook(TWO_PILLARS),
        'sci-dashboard.xlsx',
      );

      expect(res.status).toBe(201);
      expect(res.body.import).toMatchObject({
        format: 'sci_workbook',
        status: 'applied',
      });

      // Three metrics across the two pillar sheets, and a headline weighted
      // from them. A flat file carries none of this, which is why `scores` is
      // nullable at all.
      expect(res.body.import.acceptedRowCount).toBe(3);
      expect(
        res.body.import.scores.pillars.map((p: { code: string }) => p.code),
      ).toEqual(['audit_outcomes', 'procurement_scm']);
      expect(res.body.import.scores.overallScore).toBeCloseTo(7.2, 5);
      expect(res.body.municipality.metricValueCount).toBe(3);

      // The workbook names metrics rather than codes, so the catalogue is
      // written from the file. Without that, every row would be UNKNOWN_METRIC.
      expect((await db.select().from(metricDefinition)).length).toBeGreaterThan(1);
    });

    it('creates nothing when the file is neither shape', async () => {
      const res = await create(
        admin.header,
        { ...MINIMUM, periodStart: '2024-07-01', periodEnd: '2025-06-30' },
        Buffer.from('this is not a spreadsheet at all'),
        'notes.csv',
      );

      expect(res.status).toBe(400);
      // The pre-flight is the point: a file the importer cannot read must not
      // leave a municipality behind for somebody to clean up.
      expect(await db.select().from(municipality)).toHaveLength(0);
    });

    it('asks for the period when a spreadsheet arrives without one', async () => {
      const res = await create(admin.header, MINIMUM, SHEET);

      expect(res.status).toBe(400);
      expect(await db.select().from(municipality)).toHaveLength(0);
    });

    it('creates nothing when the dates run backwards', async () => {
      const res = await create(
        admin.header,
        { ...MINIMUM, periodStart: '2025-06-30', periodEnd: '2024-07-01' },
        SHEET,
      );

      expect(res.status).toBe(422);
      expect(res.body.error.details.periodEnd).toBeDefined();
      // A request that answers with an error should not have created anything.
      expect(await db.select().from(municipality)).toHaveLength(0);
    });

    it('creates nothing when only one of the dates is given', async () => {
      const res = await create(
        admin.header,
        { ...MINIMUM, periodStart: '2024-07-01' },
        SHEET,
      );

      expect(res.status).toBe(422);
      expect(res.body.error.details.periodEnd).toBeDefined();
      expect(await db.select().from(municipality)).toHaveLength(0);
    });

    it('refuses a demarcation code already in the register', async () => {
      await create(admin.header);
      const res = await create(admin.header, { ...MINIMUM, name: 'Swartland Again' });

      expect(res.status).toBe(409);
      expect(res.body.error.message).toContain('WC015');
    });

    it('refuses a slug already in use, naming the field to change', async () => {
      await create(admin.header);
      const res = await create(admin.header, {
        ...MINIMUM,
        demarcationCode: 'WC099',
        name: 'Swartland',
      });

      expect(res.status).toBe(409);
      expect(res.body.error.message).toContain('swartland');
    });

    it('refuses a province nobody has heard of', async () => {
      const res = await create(admin.header, { ...MINIMUM, province: 'ZZ' });

      expect(res.status).toBe(400);
    });

    it('takes the optional detail fields, numbers included', async () => {
      const res = await create(admin.header, {
        ...MINIMUM,
        seatTown: 'Malmesbury',
        websiteUrl: 'https://swartland.org.za',
        latitude: '-33.460000',
        longitude: '18.730000',
        population: '133762',
        isPublished: 'true',
      });

      expect(res.status).toBe(201);
      expect(res.body.municipality).toMatchObject({
        seatTown: 'Malmesbury',
        websiteUrl: 'https://swartland.org.za',
        latitude: -33.46,
        longitude: 18.73,
        population: 133762,
        householdCount: null,
        isPublished: true,
      });
    });
  });

  describe('GET /admin/municipalities', () => {
    beforeEach(async () => {
      await create(admin.header).expect(201);
      await create(admin.header, {
        name: 'Kouga',
        demarcationCode: 'EC108',
        province: 'EC',
        type: 'local',
        isPublished: 'true',
      }).expect(201);
    });

    it('serves the drafts the public register withholds', async () => {
      const res = await request(server).get(PATH).set('Authorization', admin.header);

      expect(res.status).toBe(200);
      expect(res.body.items.map((item: { name: string }) => item.name)).toEqual([
        'Kouga',
        'Swartland',
      ]);
      expect(res.body.meta.totalItems).toBe(2);
    });

    it('filters to the drafts', async () => {
      const res = await request(server)
        .get(`${PATH}?status=draft`)
        .set('Authorization', admin.header);

      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0].name).toBe('Swartland');
    });

    it('finds one by demarcation code', async () => {
      const res = await request(server)
        .get(`${PATH}?search=EC108`)
        .set('Authorization', admin.header);

      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0].name).toBe('Kouga');
    });

    it('filters by province, on either spelling of the code', async () => {
      for (const code of ['WC', 'ZA-WC']) {
        const res = await request(server)
          .get(`${PATH}?province=${code}`)
          .set('Authorization', admin.header);

        expect(res.body.items.map((item: { name: string }) => item.name)).toEqual([
          'Swartland',
        ]);
      }
    });
  });

  describe('PATCH /admin/municipalities/:id', () => {
    let id: string;

    beforeEach(async () => {
      const res = await create(admin.header);
      id = res.body.municipality.id;
    });

    it('takes a municipality live', async () => {
      const res = await request(server)
        .patch(`${PATH}/${id}`)
        .set('Authorization', admin.header)
        .send({ isPublished: true });

      expect(res.status).toBe(200);
      expect(res.body.isPublished).toBe(true);
    });

    it('carries a rename through to the index scope', async () => {
      const res = await request(server)
        .patch(`${PATH}/${id}`)
        .set('Authorization', admin.header)
        .send({ name: 'Swartland Local' });

      expect(res.status).toBe(200);

      const [scope] = await db
        .select()
        .from(indexScope)
        .where(eq(indexScope.municipalityId, id));

      // The scope's display name is what the publication filter and the
      // enquiry queue label a place with. Letting it drift renames the
      // municipality on one screen and not on three others.
      expect(scope.displayName).toBe('Swartland Local');
      // The slug is not recomputed: it is part of a public address.
      expect(scope.slug).toBe('swartland');
      expect(res.body.slug).toBe('swartland');
    });

    it('clears a field with null', async () => {
      await request(server)
        .patch(`${PATH}/${id}`)
        .set('Authorization', admin.header)
        .send({ seatTown: 'Malmesbury' })
        .expect(200);

      const res = await request(server)
        .patch(`${PATH}/${id}`)
        .set('Authorization', admin.header)
        .send({ seatTown: '' });

      expect(res.body.seatTown).toBeNull();
    });

    it('refuses a PATCH with nothing in it', async () => {
      const res = await request(server)
        .patch(`${PATH}/${id}`)
        .set('Authorization', admin.header)
        .send({});

      expect(res.status).toBe(400);
    });

    it('refuses a municipality as its own district', async () => {
      const res = await request(server)
        .patch(`${PATH}/${id}`)
        .set('Authorization', admin.header)
        .send({ district: 'WC015' });

      expect(res.status).toBe(400);
    });

    it('does not accept a new demarcation code', async () => {
      const res = await request(server)
        .patch(`${PATH}/${id}`)
        .set('Authorization', admin.header)
        .send({ demarcationCode: 'WC099' });

      // Unknown keys are ignored by the schema, so the request is refused
      // for carrying no field this endpoint accepts rather than for the key
      // itself. Either way the code does not move.
      expect(res.status).toBe(400);
      const [row] = await db.select().from(municipality).where(eq(municipality.id, id));
      expect(row.demarcationCode).toBe('WC015');
    });
  });

  describe('DELETE /admin/municipalities/:id', () => {
    it('removes a municipality nothing references', async () => {
      const { body } = await create(admin.header);

      const res = await request(server)
        .delete(`${PATH}/${body.municipality.id}`)
        .set('Authorization', admin.header);

      expect(res.status).toBe(204);
      expect(await db.select().from(municipality)).toHaveLength(0);
      // The scope goes with it through the cascade.
      expect(await db.select().from(indexScope)).toHaveLength(0);
    });

    it('refuses one carrying readings, and says what to do instead', async () => {
      const { body } = await create(
        admin.header,
        { ...MINIMUM, periodStart: '2024-07-01', periodEnd: '2025-06-30' },
        SHEET,
      );

      const res = await request(server)
        .delete(`${PATH}/${body.municipality.id}`)
        .set('Authorization', admin.header);

      expect(res.status).toBe(409);
      expect(res.body.error.message).toContain('readings');
      expect(res.body.error.message).toContain('Unpublish');
      // Nothing was taken with it.
      expect(await db.select().from(metricValue)).toHaveLength(1);
    });

    it('refuses an ordinary user', async () => {
      const { body } = await create(admin.header);
      const user = await makeUser('user');

      const res = await request(server)
        .delete(`${PATH}/${body.municipality.id}`)
        .set('Authorization', user.header);

      expect(res.status).toBe(403);
    });
  });
});
