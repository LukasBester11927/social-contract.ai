import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDatabase, db, pingDatabase } from '../db/client';
import {
  country,
  entitlement,
  indexScope,
  municipality,
  municipalityType,
  province,
  userMunicipalityAccess,
  users,
} from '../db/schema';
import { ForbiddenError } from '../errors/http-error';
import {
  assertMunicipalityAccess,
  listAccessibleMunicipalities,
  type MunicipalityActor,
} from './municipality-access.service';
import type { DashboardMunicipalitiesInput } from './profile.schemas';

let reachable = false;
try {
  await pingDatabase();
  reachable = true;
} catch {
  reachable = false;
}

/**
 * One country, province, type and three municipalities, each with its own
 * municipal `index_scope`. Built once in `beforeAll` rather than per test,
 * because the fixture itself is not what any test here is exercising.
 *
 * It clears the geography tables first, as `ranks.spec.ts` does. The files
 * run one at a time and each cleans up after itself, so in a whole run this
 * changes nothing; what it buys is that a file left half-finished, or a
 * single spec run on its own after another, does not fail on a duplicate ZA
 * before a single assertion has run.
 *
 * @returns Both ids for each municipality. The scope id is what an
 *   `entitlement` points at and the municipality id is what an assignment
 *   does, and the tests below turn on the two no longer being the same thing.
 */
async function seedMunicipalities() {
  await db.execute(
    sql`truncate table municipality, province, country, municipality_type cascade`,
  );

  const [za] = await db
    .insert(country)
    .values({ isoCode: 'ZA', name: 'South Africa', slug: 'south-africa' })
    .returning({ id: country.id });

  const [wc] = await db
    .insert(province)
    .values({
      countryId: za.id,
      code: 'ZA-WC',
      abbreviation: 'WC',
      name: 'Western Cape (test)',
      slug: 'western-cape-test',
    })
    .returning({ id: province.id });

  const [local] = await db
    .insert(municipalityType)
    .values({
      code: 'local-test',
      name: 'Local (test)',
      shortLabel: 'Local',
      categoryLetter: 'B',
    })
    .returning({ id: municipalityType.id });

  async function oneMunicipality(code: string, name: string, isPublished = true) {
    const [row] = await db
      .insert(municipality)
      .values({
        demarcationCode: code,
        name,
        slug: `${code.toLowerCase()}-test`,
        provinceId: wc.id,
        municipalityTypeId: local.id,
        isPublished,
      })
      .returning({ id: municipality.id });

    const [scope] = await db
      .insert(indexScope)
      .values({
        scopeType: 'municipal',
        countryId: za.id,
        municipalityId: row.id,
        slug: `${code.toLowerCase()}-test-scope`,
        displayName: name,
      })
      .returning({ id: indexScope.id });

    return { municipalityId: row.id, scopeId: scope.id };
  }

  return {
    assigned: await oneMunicipality('ZZ1', 'Assigned Test Municipality'),
    unassigned: await oneMunicipality('ZZ2', 'Unassigned Test Municipality'),
    unpublished: await oneMunicipality('ZZ3', 'Unpublished Test Municipality', false),
  };
}

async function oneUser(email: string, role: 'user' | 'admin' = 'user') {
  const [row] = await db
    .insert(users)
    .values({
      email,
      passwordHash: 'not-a-real-hash',
      role,
      emailVerifiedAt: new Date(),
    })
    .returning({ id: users.id });

  return { userId: row.id, role } satisfies MunicipalityActor;
}

/**
 * What the sidenav sends: a sort and nothing else, which is the shape the
 * schema produces from an empty query string.
 */
const WHOLE: DashboardMunicipalitiesInput = { sort: 'name_asc' };

const codesOf = (result: { items: { code: string }[] }) =>
  result.items.map((item) => item.code).sort();

/**
 * One suite and one fixture for both functions, because both close the pool
 * on the way out and the second to do it would find it already closed. The
 * fixture is also unique on a slug and a demarcation code, so building it
 * twice would fail before that.
 */
describe.skipIf(!reachable)('municipality access', () => {
  let fixture: Awaited<ReturnType<typeof seedMunicipalities>>;

  beforeAll(async () => {
    fixture = await seedMunicipalities();
  });

  afterAll(async () => {
    await db.execute(
      sql`truncate table municipality, province, country, municipality_type, users cascade`,
    );
    await closeDatabase();
  });

  describe('listAccessibleMunicipalities', () => {
    /**
     * The state every invited account starts in, and the one worth pinning
     * hardest: the previous version of this function answered the whole
     * register here, so a regression is silent unless something says an
     * unassigned account gets nothing.
     */
    it('gives an account with no assignments nothing at all', async () => {
      const actor = await oneUser('none@example.com');

      const result = await listAccessibleMunicipalities(WHOLE, actor);

      expect(result.items).toEqual([]);
      expect(result.meta.totalItems).toBe(0);
    });

    it('gives an account only the municipalities assigned to it', async () => {
      const actor = await oneUser('assigned@example.com');
      await db.insert(userMunicipalityAccess).values({
        userId: actor.userId,
        municipalityId: fixture.assigned.municipalityId,
      });

      expect(codesOf(await listAccessibleMunicipalities(WHOLE, actor))).toEqual([
        'ZZ1',
      ]);
    });

    /**
     * An admin has no rows in the table and reaches everything by role. That is
     * what keeps the account that hands out assignments from starting with none
     * of its own, which is the bug that killed the `entitlement` gate this
     * replaces.
     */
    it('gives an admin the whole register with nothing assigned to them', async () => {
      const actor = await oneUser('admin@example.com', 'admin');

      expect(codesOf(await listAccessibleMunicipalities(WHOLE, actor))).toEqual([
        'ZZ1',
        'ZZ2',
      ]);
    });

    /**
     * `entitlement` is the commerce record and still gates publication
     * downloads. It used to gate this too, and a grant sitting in it must not
     * quietly widen a dashboard any more, or there would be two tables deciding
     * one question.
     */
    it('is not widened by an entitlement to a municipality', async () => {
      const actor = await oneUser('entitled@example.com');
      await db.insert(entitlement).values({
        userId: actor.userId,
        indexScopeId: fixture.unassigned.scopeId,
        source: 'grant',
      });

      expect(await listAccessibleMunicipalities(WHOLE, actor)).toMatchObject({
        items: [],
      });

      await db.execute(sql`truncate table entitlement`);
    });

    /**
     * Access is to the register, which is not the same as to every row in the
     * table. An unpublished municipality is one being prepared, and the public
     * list withholds it for that reason; this list is built on the same
     * function and inherits the rule, assignment or no assignment.
     */
    it('withholds a municipality that is not published, even when assigned', async () => {
      const actor = await oneUser('draft@example.com');
      await db.insert(userMunicipalityAccess).values({
        userId: actor.userId,
        municipalityId: fixture.unpublished.municipalityId,
      });

      expect(await listAccessibleMunicipalities(WHOLE, actor)).toMatchObject({
        items: [],
      });
    });

    /**
     * The sidenav sends no paging at all and must get everything it may open. A
     * default page size on the schema would truncate the rail silently, which is
     * the failure this pins.
     */
    it('sends every assigned municipality when the caller asks for no page', async () => {
      const actor = await oneUser('rail@example.com', 'admin');

      const result = await listAccessibleMunicipalities(WHOLE, actor);

      expect(result.items).toHaveLength(2);
      expect(result.meta.page).toBe(1);
      expect(result.meta.pageSize).toBeGreaterThanOrEqual(1000);
      expect(result.meta.totalPages).toBe(1);
    });

    /**
     * And the picker, which does send it, gets a page rather than the whole
     * list with a page number written on it. `totalItems` counts everything the
     * caller may open and not the page, which is what the pager is drawn from.
     */
    it('pages when the caller asks for a page', async () => {
      const actor = await oneUser('pager@example.com', 'admin');

      const first = await listAccessibleMunicipalities(
        { ...WHOLE, page: 1, pageSize: 1 },
        actor,
      );
      const second = await listAccessibleMunicipalities(
        { ...WHOLE, page: 2, pageSize: 1 },
        actor,
      );

      expect(first.items).toHaveLength(1);
      expect(second.items).toHaveLength(1);
      expect(first.items[0].code).not.toBe(second.items[0].code);
      expect(first.meta).toMatchObject({ totalItems: 2, totalPages: 2 });
    });

    /**
     * That the order asked for is the order forwarded. Ranking itself belongs to
     * `listMunicipalities` and is covered in `ranks.spec.ts`; the fixture here
     * has no scores, so every rank is null and `rank` would be
     * indistinguishable from the name order it falls back to. Reversing the
     * names proves the parameter is not being pinned on the way through, which
     * is all this function owns.
     */
    it('forwards the order the caller asked for', async () => {
      const actor = await oneUser('sorter@example.com', 'admin');

      const ascending = await listAccessibleMunicipalities({ sort: 'name_asc' }, actor);
      const descending = await listAccessibleMunicipalities(
        { sort: 'name_desc' },
        actor,
      );

      expect(descending.items.map((item) => item.code)).toEqual(
        [...ascending.items.map((item) => item.code)].reverse(),
      );
    });

    /**
     * The picker's filter row. Matching itself is `listMunicipalities`' and is
     * covered with the public register; this pins that each filter survives
     * the trip through here rather than being dropped on the way to the query.
     */
    it('forwards the search', async () => {
      const actor = await oneUser('searcher@example.com', 'admin');

      const result = await listAccessibleMunicipalities(
        { ...WHOLE, search: 'Unassigned' },
        actor,
      );

      expect(result.items.map((item) => item.code)).toEqual(['ZZ2']);
    });

    it.each<[string, Partial<DashboardMunicipalitiesInput>]>([
      ['type', { type: ['metro'] }],
      ['province', { province: ['GP'] }],
      ['band', { band: ['strong'] }],
    ])('forwards the %s filter', async (name, filter) => {
      // Nothing in the fixture is a metro, in Gauteng or scored at all, so a
      // filter that arrived would empty the list and one that was dropped
      // would leave both rows standing.
      const actor = await oneUser(`filter-${name}@example.com`, 'admin');

      const result = await listAccessibleMunicipalities(
        { ...WHOLE, ...filter, page: 1, pageSize: 12 },
        actor,
      );

      expect(result.items).toEqual([]);
      expect(result.meta.totalItems).toBe(0);
    });

    /**
     * A filter narrows what the caller asked to see, never what they may
     * open: a search matching a municipality the account was not assigned
     * still finds nothing.
     */
    it('does not let a search reach past the assignments', async () => {
      const actor = await oneUser('search-gate@example.com');
      await db.insert(userMunicipalityAccess).values({
        userId: actor.userId,
        municipalityId: fixture.assigned.municipalityId,
      });

      const result = await listAccessibleMunicipalities(
        { ...WHOLE, search: 'Unassigned' },
        actor,
      );

      expect(result.items).toEqual([]);
    });
  });

  /**
   * The gate the list alone cannot be. Demarcation codes are public and sit in
   * every dashboard URL, so an account that has been assigned one municipality
   * reaches the others by typing, unless the per-municipality routes ask.
   */
  describe('assertMunicipalityAccess', () => {
    it('passes for a municipality the account has been assigned', async () => {
      const actor = await oneUser('gate-yes@example.com');
      await db.insert(userMunicipalityAccess).values({
        userId: actor.userId,
        municipalityId: fixture.assigned.municipalityId,
      });

      await expect(assertMunicipalityAccess(actor, 'ZZ1')).resolves.toBeUndefined();
    });

    it('refuses one it has not', async () => {
      const actor = await oneUser('gate-no@example.com');
      await db.insert(userMunicipalityAccess).values({
        userId: actor.userId,
        municipalityId: fixture.assigned.municipalityId,
      });

      await expect(assertMunicipalityAccess(actor, 'ZZ2')).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });

    /**
     * One account's grant must not answer for another's. This is what a stray
     * `&&` in place of `and()` on the lookup would break, and the symptom would
     * be every code passing the moment anybody was assigned it.
     */
    it("does not let one account borrow another account's assignment", async () => {
      const owner = await oneUser('gate-owner@example.com');
      const other = await oneUser('gate-other@example.com');
      await db.insert(userMunicipalityAccess).values({
        userId: owner.userId,
        municipalityId: fixture.assigned.municipalityId,
      });

      await expect(assertMunicipalityAccess(other, 'ZZ1')).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });

    it('passes an admin with nothing assigned to them', async () => {
      const actor = await oneUser('gate-admin@example.com', 'admin');

      await expect(assertMunicipalityAccess(actor, 'ZZ2')).resolves.toBeUndefined();
    });

    /**
     * A code that names nothing grants nothing, so it is refused here rather
     * than looked up and 404ed. The routes that are public anyway still answer
     * 404 for it, from the service that actually reads the municipality.
     */
    it('refuses a code that names no municipality', async () => {
      const actor = await oneUser('gate-unknown@example.com');

      await expect(assertMunicipalityAccess(actor, 'NOPE')).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });
  });
});
