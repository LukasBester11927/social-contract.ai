import type {
  AdminMunicipalityCreateResponse,
  AdminMunicipalityListResponse,
  AdminMunicipalityRecord,
  MetricImportResponse,
} from '@social-contracts/shared/api-types';
import type { SQL } from 'drizzle-orm';
import { and, asc, count, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../db/client';
import { isUniqueViolation } from '../db/errors';
import { toNumber } from '../db/numeric';
import {
  auditLog,
  citizenSurveyResponse,
  entitlement,
  indexScope,
  metricValue,
  municipality,
  municipalityAward,
  municipalityType,
  product,
  province,
  publication,
  sciScore,
} from '../db/schema';
import { BadRequestError, ConflictError, NotFoundError } from '../errors/http-error';
import {
  archiveUpload,
  assertReadableImport,
  importMetricValues,
} from '../imports/metric-import.service';
import type {
  AdminMunicipalityListInput,
  MunicipalityCreateInput,
  MunicipalityUpdateInput,
} from './admin-municipalities.schemas';
import { municipalitySlug } from './admin-municipalities.schemas';

/** The spreadsheet of readings, as multer hands it over. */
export interface UploadedSheet {
  buffer: Buffer;
  originalname: string;
}

/**
 * The district a local municipality falls under.
 *
 * `municipality` joins itself here, so the second reference needs its own
 * alias: without one Postgres has a single `municipality` in scope and the
 * two ON clauses contradict each other into an empty result rather than
 * adding three columns.
 */
const district = alias(municipality, 'district');

/**
 * Readings and scores recorded against a row's scope.
 *
 * Scalar subqueries rather than two more joins, because both are one-to-many
 * against `index_scope` and joining them would multiply the register by the
 * number of readings before the counts were taken. `::int` is what keeps
 * `count(*)`, a bigint, from arriving as a string.
 *
 * A row with no `index_scope` counts zero on both, which is correct: nothing
 * can be recorded against a municipality that has no scope to hang it on.
 *
 * Only rows nobody has replaced are counted. Each overlapping re-upload keeps
 * the rows it replaces, so counting them too would have the screen report
 * twice the readings after a correction. The delete guard, which has to see
 * everything a cascade would take, counts all of them.
 */
const metricValueCount = sql<number>`(
  select count(*)::int from ${metricValue}
  where ${metricValue.indexScopeId} = ${indexScope.id}
    and ${metricValue.supersededAt} is null
)`;

const scoreCount = sql<number>`(
  select count(*)::int from ${sciScore}
  where ${sciScore.indexScopeId} = ${indexScope.id}
    and ${sciScore.supersededAt} is null
)`;

/**
 * Every column the management views need, written out rather than selecting
 * the tables.
 *
 * The same reason the user directory does it: a column added to
 * `municipality` should not appear in a response because somebody wired it
 * up from a spread.
 */
function selectMunicipalities() {
  return db
    .select({
      id: municipality.id,
      demarcationCode: municipality.demarcationCode,
      name: municipality.name,
      slug: municipality.slug,
      seatTown: municipality.seatTown,
      websiteUrl: municipality.websiteUrl,
      mapUrl: municipality.mapUrl,
      latitude: municipality.latitude,
      longitude: municipality.longitude,
      population: municipality.population,
      householdCount: municipality.householdCount,
      summary: municipality.summary,
      isPublished: municipality.isPublished,
      createdAt: municipality.createdAt,
      updatedAt: municipality.updatedAt,
      provinceId: province.id,
      provinceCode: province.code,
      provinceAbbreviation: province.abbreviation,
      provinceName: province.name,
      typeId: municipalityType.id,
      typeCode: municipalityType.code,
      typeName: municipalityType.name,
      typeShortLabel: municipalityType.shortLabel,
      districtId: district.id,
      districtCode: district.demarcationCode,
      districtName: district.name,
      indexScopeSlug: indexScope.slug,
      metricValueCount,
      scoreCount,
    })
    .from(municipality)
    .innerJoin(province, eq(province.id, municipality.provinceId))
    .innerJoin(
      municipalityType,
      eq(municipalityType.id, municipality.municipalityTypeId),
    )
    .leftJoin(district, eq(district.id, municipality.districtMunicipalityId))
    .leftJoin(
      indexScope,
      and(
        eq(indexScope.municipalityId, municipality.id),
        eq(indexScope.scopeType, 'municipal'),
      ),
    );
}

type Row = Awaited<ReturnType<typeof selectMunicipalities>>[number];

function toRecord(row: Row): AdminMunicipalityRecord {
  return {
    id: row.id,
    demarcationCode: row.demarcationCode,
    name: row.name,
    slug: row.slug,
    province: {
      id: row.provinceId,
      code: row.provinceCode,
      abbreviation: row.provinceAbbreviation,
      name: row.provinceName,
    },
    type: {
      id: row.typeId,
      code: row.typeCode,
      name: row.typeName,
      shortLabel: row.typeShortLabel,
    },
    district:
      row.districtId === null
        ? null
        : {
            id: row.districtId,
            code: row.districtCode as string,
            name: row.districtName as string,
          },
    seatTown: row.seatTown,
    websiteUrl: row.websiteUrl,
    mapUrl: row.mapUrl,
    // `numeric` arrives as a string from the driver. See `db/numeric.ts` for
    // why converting at the boundary is the right place to do it.
    latitude: toNumber(row.latitude),
    longitude: toNumber(row.longitude),
    population: row.population,
    householdCount: row.householdCount,
    summary: row.summary,
    isPublished: row.isPublished,
    indexScopeSlug: row.indexScopeSlug,
    metricValueCount: row.metricValueCount,
    scoreCount: row.scoreCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * One page of the register, alphabetically.
 *
 * By name rather than newest first, unlike the user directory and the
 * publication library. Those two are opened with a question about something
 * that just appeared; this one is opened with a municipality in mind, and
 * the register barely changes once it is filled.
 *
 * @param input Validated filters and paging.
 * @returns The page, with `totalItems` counted under the same filters.
 */
export async function listAdminMunicipalities(
  input: AdminMunicipalityListInput,
): Promise<AdminMunicipalityListResponse> {
  const clauses: SQL[] = [];

  if (input.search) {
    const term = `%${input.search}%`;
    clauses.push(
      or(
        ilike(municipality.name, term),
        ilike(municipality.demarcationCode, term),
      ) as SQL,
    );
  }

  if (input.province) {
    // Either form, because the filter rails elsewhere in the app use the
    // two-letter abbreviation while `lookups` also publishes the ISO code.
    clauses.push(
      or(
        inArray(province.abbreviation, input.province),
        inArray(province.code, input.province),
      ) as SQL,
    );
  }

  if (input.type) {
    clauses.push(inArray(municipalityType.code, input.type));
  }

  if (input.status) {
    clauses.push(eq(municipality.isPublished, input.status === 'published'));
  }

  const where = clauses.length > 0 ? (and(...clauses) as SQL) : undefined;
  const offset = (input.page - 1) * input.pageSize;

  const [rows, [totals]] = await Promise.all([
    selectMunicipalities()
      .where(where)
      .orderBy(asc(municipality.name))
      .limit(input.pageSize)
      .offset(offset),
    // The count repeats the two inner joins because both carry filters. They
    // are inner joins on NOT NULL columns, so neither can change the total.
    db
      .select({ total: count() })
      .from(municipality)
      .innerJoin(province, eq(province.id, municipality.provinceId))
      .innerJoin(
        municipalityType,
        eq(municipalityType.id, municipality.municipalityTypeId),
      )
      .where(where),
  ]);

  const totalItems = totals?.total ?? 0;

  return {
    items: rows.map(toRecord),
    meta: {
      page: input.page,
      pageSize: input.pageSize,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / input.pageSize)),
    },
  };
}

/**
 * One municipality, for the row behind an edit.
 *
 * @throws NotFoundError When no municipality has that id. Nothing is leaked
 *   by saying so: the caller can list the whole register anyway.
 */
export async function findAdminMunicipality(
  id: string,
): Promise<AdminMunicipalityRecord> {
  const [row] = await selectMunicipalities().where(eq(municipality.id, id)).limit(1);

  if (!row) {
    throw new NotFoundError(`No municipality with id ${id}`);
  }

  return toRecord(row);
}

/**
 * Turn a province code or abbreviation into its ids.
 *
 * The country comes back with it because `index_scope.country_id` is NOT
 * NULL and a municipal scope has no other way to reach one.
 *
 * @throws BadRequestError When nothing carries that code.
 */
async function resolveProvince(
  code: string,
): Promise<{ id: string; countryId: string }> {
  const upper = code.trim().toUpperCase();

  const [row] = await db
    .select({ id: province.id, countryId: province.countryId })
    .from(province)
    .where(or(eq(province.code, upper), eq(province.abbreviation, upper)))
    .limit(1);

  if (!row) {
    throw new BadRequestError(`No province with code ${code}`);
  }

  return row;
}

/**
 * Turn a municipality type code into its id.
 *
 * @throws BadRequestError When nothing carries that code.
 */
async function resolveTypeId(code: string): Promise<string> {
  const [row] = await db
    .select({ id: municipalityType.id })
    .from(municipalityType)
    .where(eq(municipalityType.code, code.trim().toLowerCase()))
    .limit(1);

  if (!row) {
    throw new BadRequestError(`No municipality type with code ${code}`);
  }

  return row.id;
}

/**
 * Turn a district's demarcation code into its id.
 *
 * @param code The district's code, or null to clear the link.
 * @throws BadRequestError When nothing carries that code.
 */
async function resolveDistrictId(code: string | null): Promise<string | null> {
  if (code === null) {
    return null;
  }

  const [row] = await db
    .select({ id: municipality.id })
    .from(municipality)
    .where(eq(municipality.demarcationCode, code))
    .limit(1);

  if (!row) {
    throw new BadRequestError(`No municipality with demarcation code ${code}`);
  }

  return row.id;
}

/**
 * Turn the unique indexes on `municipality` and `index_scope` into messages
 * that name the field somebody has to change.
 *
 * Three columns can collide and they need different answers, so this cannot
 * be one blanket "already exists": a demarcation code clash means the
 * municipality is already in the register, while a slug clash usually means
 * two places share a name and the second one needs a slug given explicitly.
 */
function conflictFor(error: unknown, code: string, slug: string): ConflictError | null {
  if (isUniqueViolation(error, 'municipality_demarcation_code_unique')) {
    return new ConflictError(`${code} is already in the register`);
  }

  if (
    isUniqueViolation(error, 'municipality_slug_unique') ||
    isUniqueViolation(error, 'index_scope_slug_unique')
  ) {
    return new ConflictError(
      `The address "${slug}" is already taken. Give a different slug.`,
    );
  }

  return null;
}

/**
 * Add a municipality to the register, and optionally fill its first year of
 * readings from a spreadsheet.
 *
 * The `index_scope` row is written in the same transaction and is not
 * optional. Every score, reading, insight and action plan hangs off a scope
 * rather than off the municipality, so a municipality created without one is
 * a dashboard that can never have anything on it: that is the state
 * `resolveMunicipalityPeriod` refuses with "has no municipal index scope",
 * and it used to be reachable only through the seed.
 *
 * The spreadsheet is applied after the row is committed, because it needs
 * the scope that transaction created. Both the dates and the file
 * itself are checked before anything is written, so the ordinary ways of
 * getting an import wrong are a 400 with no municipality created rather than
 * a half-finished request. What the pre-flight deliberately does not do is
 * judge the readings: a file whose rows are wrong still creates the
 * municipality and comes back with `import.status: 'rejected'` and the
 * row-by-row complaints, because the demarcation details somebody typed are
 * worth keeping and a corrected file is re-uploaded rather than retyped.
 *
 * Either shape may be attached, a flat sheet of `metric_code` rows or an SCI
 * workbook, and nothing on the request says which: `assertReadableImport`
 * and the importer both decide from the file. An SCI workbook also writes a
 * score per pillar and a weighted headline, which come back on
 * `import.scores`.
 *
 * @param file The spreadsheet, or undefined when none was attached.
 * @param userId The admin creating it, recorded on the audit row and on the
 *   import.
 * @returns The stored municipality, read back through the same projection
 *   the list uses, and the import verdict when there was a file.
 * @throws BadRequestError When the province, type, district or period names
 *   nothing, when the name has no letters or digits to build a slug from, or
 *   when the attached file is neither of the two shapes the importer reads.
 * @throws ConflictError When the demarcation code or the slug is taken.
 * @throws ServiceUnavailableError When the attached file could not be backed
 *   up. Nothing is created.
 */
export async function createMunicipality(
  input: MunicipalityCreateInput,
  file: UploadedSheet | undefined,
  userId: string,
): Promise<AdminMunicipalityCreateResponse> {
  const slug = input.slug ?? municipalitySlug(input.name);

  if (!slug) {
    throw new BadRequestError(
      'That name has no letters or digits to build an address from. Give a slug.',
    );
  }

  const [resolvedProvince, typeId, districtId] = await Promise.all([
    resolveProvince(input.province),
    resolveTypeId(input.type),
    resolveDistrictId(input.district ?? null),
  ]);

  if (file) {
    // The dates are checked in the route, which is the only place that can
    // see both the file and the fields. No period is looked up here: an
    // upload creates the one its dates name.
    //
    // Read here purely to fail fast: a file that is neither a flat sheet nor
    // an SCI workbook should not leave a municipality behind. The importer
    // reads it again, which is a second pass over the same few hundred
    // kilobytes.
    await assertReadableImport(file);
  }

  // Backed up before the insert rather than by the importer afterwards, so a
  // bucket that is down is a 503 with nothing created, not a municipality
  // left behind by a request that answered with an error.
  const sourceAssetId = file ? await archiveUpload(file, userId) : undefined;

  let created: { id: string };

  try {
    created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(municipality)
        .values({
          demarcationCode: input.demarcationCode,
          name: input.name,
          slug,
          provinceId: resolvedProvince.id,
          municipalityTypeId: typeId,
          districtMunicipalityId: districtId,
          seatTown: input.seatTown ?? null,
          websiteUrl: input.websiteUrl ?? null,
          mapUrl: input.mapUrl ?? null,
          // `numeric` columns take the string form: the driver sends a
          // double otherwise and six decimal places of latitude is exactly
          // the precision this column exists to keep.
          latitude: input.latitude?.toString() ?? null,
          longitude: input.longitude?.toString() ?? null,
          population: input.population ?? null,
          householdCount: input.householdCount ?? null,
          summary: input.summary ?? null,
          isPublished: input.isPublished,
        })
        .returning({ id: municipality.id });

      await tx.insert(indexScope).values({
        scopeType: 'municipal',
        countryId: resolvedProvince.countryId,
        municipalityId: row.id,
        slug,
        displayName: input.name,
      });

      await tx.insert(auditLog).values({
        actorUserId: userId,
        action: 'municipality.create',
        entityType: 'municipality',
        entityId: row.id,
        beforeData: null,
        afterData: {
          demarcationCode: input.demarcationCode,
          name: input.name,
          slug,
          isPublished: input.isPublished,
        },
      });

      return row;
    });
  } catch (error) {
    const conflict = conflictFor(error, input.demarcationCode, slug);

    if (conflict) {
      throw conflict;
    }

    throw error;
  }

  let report: MetricImportResponse | null = null;

  if (file) {
    report = await importMetricValues({
      code: input.demarcationCode,
      period: { start: input.periodStart as string, end: input.periodEnd as string },
      file,
      userId,
      sourceAssetId,
    });
  }

  return { municipality: await findAdminMunicipality(created.id), import: report };
}

/**
 * Change a municipality's details, or take it live.
 *
 * The scope's `display_name` follows the name, in the same transaction. It
 * is what the publication filter, the admin scope picker and the enquiry
 * queue all label a place with, so letting the two drift means a
 * municipality renamed here keeps its old name on three other screens.
 *
 * The row is locked for the length of the change, for the reason the user
 * directory locks: two admins editing one municipality at once would
 * otherwise each write over the other and each log an audit row claiming
 * theirs was the change that stuck.
 *
 * @param actorUserId The admin making the change, from `req.auth`.
 * @returns The municipality as it now is, in the shape the list returns.
 * @throws NotFoundError When no municipality has that id.
 * @throws BadRequestError When the province, type or district names nothing.
 */
export async function updateMunicipality(
  id: string,
  input: MunicipalityUpdateInput,
  actorUserId: string,
): Promise<AdminMunicipalityRecord> {
  const provinceIds =
    input.province === undefined ? null : await resolveProvince(input.province);
  const typeId = input.type === undefined ? null : await resolveTypeId(input.type);
  const districtId =
    input.district === undefined ? undefined : await resolveDistrictId(input.district);

  if (districtId !== undefined && districtId === id) {
    // `chk_municipality_not_own_district` would refuse this anyway, as a 500
    // with the message withheld. Saying so here names the field.
    throw new BadRequestError('A municipality cannot be its own district');
  }

  await db.transaction(async (tx) => {
    const [before] = await tx
      .select({
        name: municipality.name,
        isPublished: municipality.isPublished,
        provinceId: municipality.provinceId,
        municipalityTypeId: municipality.municipalityTypeId,
      })
      .from(municipality)
      .where(eq(municipality.id, id))
      .for('update')
      .limit(1);

    if (!before) {
      throw new NotFoundError(`No municipality with id ${id}`);
    }

    // `updated_at` is left alone: `trg_municipality_updated_at` maintains it.
    const [after] = await tx
      .update(municipality)
      .set({
        name: input.name ?? before.name,
        provinceId: provinceIds?.id ?? before.provinceId,
        municipalityTypeId: typeId ?? before.municipalityTypeId,
        ...(districtId === undefined ? {} : { districtMunicipalityId: districtId }),
        ...(input.seatTown === undefined ? {} : { seatTown: input.seatTown }),
        ...(input.websiteUrl === undefined ? {} : { websiteUrl: input.websiteUrl }),
        ...(input.mapUrl === undefined ? {} : { mapUrl: input.mapUrl }),
        ...(input.latitude === undefined
          ? {}
          : { latitude: input.latitude?.toString() ?? null }),
        ...(input.longitude === undefined
          ? {}
          : { longitude: input.longitude?.toString() ?? null }),
        ...(input.population === undefined ? {} : { population: input.population }),
        ...(input.householdCount === undefined
          ? {}
          : { householdCount: input.householdCount }),
        ...(input.summary === undefined ? {} : { summary: input.summary }),
        isPublished: input.isPublished ?? before.isPublished,
      })
      .where(eq(municipality.id, id))
      .returning({ name: municipality.name, isPublished: municipality.isPublished });

    if (after.name !== before.name) {
      await tx
        .update(indexScope)
        .set({ displayName: after.name })
        .where(
          and(eq(indexScope.municipalityId, id), eq(indexScope.scopeType, 'municipal')),
        );
    }

    await tx.insert(auditLog).values({
      actorUserId,
      action: 'municipality.update',
      entityType: 'municipality',
      entityId: id,
      beforeData: { name: before.name, isPublished: before.isPublished },
      afterData: { name: after.name, isPublished: after.isPublished },
    });
  });

  // Read back through the same projection the list uses. Two shapes for one
  // resource is how clients end up with two parsers.
  return findAdminMunicipality(id);
}

/** What a delete would take with it, counted in one round trip. */
interface Dependants {
  metricValues: number;
  scores: number;
  publications: number;
  entitlements: number;
  products: number;
  awards: number;
  surveyResponses: number;
  districtChildren: number;
}

/** The number one `select count(*)` came back with. */
async function tally(query: PromiseLike<{ total: number }[]>): Promise<number> {
  const [row] = await query;

  return row?.total ?? 0;
}

/**
 * Everything that would be affected by removing this municipality.
 *
 * Every entry is here because deleting is quiet about it.
 * `index_scope.municipality_id` cascades, so a delete reaches `metric_value`,
 * `sci_score` and `entitlement` without a word, and
 * `publication.index_scope_id` and `municipality.district_municipality_id`
 * are `ON DELETE SET NULL`, so a filed report and a district's children are
 * silently unfiled instead. `product.index_scope_id` is the only one that
 * would stop a delete on its own, as a foreign key violation and therefore a
 * 500 rather than an answer anybody can act on.
 *
 * `sci_pillar_score`, `scope_insight`, `action_plan` and `metric_evidence`
 * cascade too and are not counted. Nothing writes any of them without
 * readings or a score against the same scope, both of which are counted, so
 * a row carrying one and neither of those does not arise today. It would if
 * the narrative screens ever gained an authoring route, and this is where
 * that would have to be added.
 *
 * @param id The municipality, which may have no `index_scope` at all: the
 *   scope-bound counts are then skipped rather than run against a null.
 */
async function dependantsOf(id: string): Promise<Dependants> {
  const [scope] = await db
    .select({ id: indexScope.id })
    .from(indexScope)
    .where(
      and(eq(indexScope.municipalityId, id), eq(indexScope.scopeType, 'municipal')),
    )
    .limit(1);

  const scopeId = scope?.id;

  const scoped = async (
    build: (scopeId: string) => PromiseLike<{ total: number }[]>,
  ): Promise<number> => (scopeId === undefined ? 0 : tally(build(scopeId)));

  const [
    metricValues,
    scores,
    publications,
    entitlements,
    products,
    awards,
    surveyResponses,
    districtChildren,
  ] = await Promise.all([
    scoped((id) =>
      db
        .select({ total: count() })
        .from(metricValue)
        .where(eq(metricValue.indexScopeId, id)),
    ),
    scoped((id) =>
      db.select({ total: count() }).from(sciScore).where(eq(sciScore.indexScopeId, id)),
    ),
    scoped((id) =>
      db
        .select({ total: count() })
        .from(publication)
        .where(eq(publication.indexScopeId, id)),
    ),
    scoped((id) =>
      db
        .select({ total: count() })
        .from(entitlement)
        .where(eq(entitlement.indexScopeId, id)),
    ),
    scoped((id) =>
      db.select({ total: count() }).from(product).where(eq(product.indexScopeId, id)),
    ),
    tally(
      db
        .select({ total: count() })
        .from(municipalityAward)
        .where(eq(municipalityAward.municipalityId, id)),
    ),
    tally(
      db
        .select({ total: count() })
        .from(citizenSurveyResponse)
        .where(eq(citizenSurveyResponse.municipalityId, id)),
    ),
    tally(
      db
        .select({ total: count() })
        .from(municipality)
        .where(eq(municipality.districtMunicipalityId, id)),
    ),
  ]);

  return {
    metricValues,
    scores,
    publications,
    entitlements,
    products,
    awards,
    surveyResponses,
    districtChildren,
  };
}

/**
 * Remove a municipality that should never have been created.
 *
 * The narrow case, deliberately, exactly as `DELETE /admin/publications/:id`
 * is: a code typed wrong, a duplicate, a test row. Withdrawing a
 * municipality that has ever carried data is `isPublished: false`, which
 * takes it off the public register and out of every dashboard while the
 * readings, the scores and the audit trail stay where they are.
 *
 * Anything at all referencing the row is a 409 naming what, and that is not
 * caution for its own sake. Every reference either cascades or nulls, so
 * without this guard deleting a scored municipality would take a year of
 * imported readings, the scores computed from them and the record of who
 * bought access with it, answer 204, and leave nothing to say it happened.
 *
 * @param actorUserId The admin deleting it, recorded on the audit row, which
 *   outlives the municipality: `audit_log.entity_id` is a plain uuid with no
 *   foreign key.
 * @throws NotFoundError When no municipality has that id.
 * @throws ConflictError When anything references it.
 */
export async function deleteMunicipality(
  id: string,
  actorUserId: string,
): Promise<void> {
  const [row] = await db
    .select({
      name: municipality.name,
      demarcationCode: municipality.demarcationCode,
      isPublished: municipality.isPublished,
    })
    .from(municipality)
    .where(eq(municipality.id, id))
    .limit(1);

  if (!row) {
    throw new NotFoundError(`No municipality with id ${id}`);
  }

  const dependants = await dependantsOf(id);
  const blocking: string[] = [];

  if (dependants.metricValues > 0) blocking.push(`${dependants.metricValues} readings`);
  if (dependants.scores > 0) blocking.push(`${dependants.scores} scores`);
  if (dependants.publications > 0) {
    blocking.push(`${dependants.publications} publications`);
  }
  if (dependants.entitlements > 0) {
    blocking.push(`${dependants.entitlements} grants of access`);
  }
  if (dependants.products > 0) blocking.push(`${dependants.products} products`);
  if (dependants.awards > 0) blocking.push(`${dependants.awards} awards`);
  if (dependants.surveyResponses > 0) {
    blocking.push(`${dependants.surveyResponses} survey responses`);
  }
  if (dependants.districtChildren > 0) {
    blocking.push(`${dependants.districtChildren} municipalities in its district`);
  }

  if (blocking.length > 0) {
    throw new ConflictError(
      `${row.name} has ${blocking.join(', ')} recorded against it. Unpublish it instead, which takes it off the public register and keeps the data.`,
    );
  }

  await db.transaction(async (tx) => {
    // The audit row goes in first. `actor_user_id` is the only foreign key on
    // it and `entity_id` is a plain uuid, so the row outlives what it
    // describes, but writing it after the delete inside one transaction would
    // still leave the ordering to the reader.
    await tx.insert(auditLog).values({
      actorUserId,
      action: 'municipality.delete',
      entityType: 'municipality',
      entityId: id,
      beforeData: {
        demarcationCode: row.demarcationCode,
        name: row.name,
        isPublished: row.isPublished,
      },
      afterData: null,
    });

    // `index_scope` goes with it through the cascade, which is what the
    // guard above has just established is safe.
    await tx.delete(municipality).where(eq(municipality.id, id));
  });
}
