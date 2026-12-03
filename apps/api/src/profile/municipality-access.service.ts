import type {
  AssignedMunicipality,
  MunicipalityListResponse,
  UserRole,
} from '@social-contracts/shared/api-types';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/client';
import { municipality, province, userMunicipalityAccess } from '../db/schema';
import { ForbiddenError } from '../errors/http-error';
import { listMunicipalities } from '../municipalities/municipalities.service';
import type { DashboardMunicipalitiesInput } from './profile.schemas';

/**
 * One page large enough to hold the register whole.
 *
 * South Africa has 257 municipalities and that number moves only when the
 * Demarcation Board redraws the map, so a thousand is the whole list with
 * room to spare.
 *
 * This is what a caller that sends no `page` or `pageSize` gets, which is the
 * sidenav's "Municipal Dashboards" group: a nav rail is not something anybody
 * pages through, and one that stopped at row 25 would hide four fifths of the
 * country behind no control at all. The dashboard's picker does send them and
 * gets a real page.
 *
 * `municipalityListSchema` caps `pageSize` at `MAX_PAGE_SIZE` so a crafted URL
 * cannot ask the public register for one response holding everything. That is
 * a limit on what a caller may ask for, and this is not a caller, so the input
 * below is built here instead of parsed through the schema.
 */
const WHOLE_REGISTER = 1000;

/**
 * Who is asking. Exactly what `req.auth` carries, narrowed to the two fields
 * that decide access, so a handler passes `req.auth` straight through.
 */
export interface MunicipalityActor {
  userId: string;
  role: UserRole;
}

/**
 * Whether this account reaches every municipality regardless of what it has
 * been assigned.
 *
 * An admin does, and that is not a convenience. No route creates an admin but
 * another admin, and `ensureBootstrapAdmin` makes the first one against an
 * empty database: if the gate applied to admins too, the only account that
 * can hand out assignments would start with none and could not open the
 * dashboards it is there to administer. That is the exact shape of the bug
 * that killed the `entitlement` gate this replaces, where the only writer of
 * the rows was the seed.
 *
 * One function rather than `role === 'admin'` spelled out at each call site,
 * so that a middle tier that sees everything, or an admin that does not, is a
 * change here alone.
 */
export function reachesEveryMunicipality(role: UserRole): boolean {
  return role === 'admin';
}

/**
 * The ids of the municipalities an account may open, or null when it may open
 * all of them.
 *
 * Null rather than "every id in the register", and the difference is not
 * cosmetic: a list of ids has to be fetched, has to be kept in step with the
 * register as it grows, and turns every query that takes it into an `IN` over
 * 257 uuids. Null says there is no restriction to apply, and the callers
 * below leave their filter off entirely.
 *
 * @returns Null for an account with universal access, otherwise the assigned
 *   ids. An empty array is a real answer and means the account has been
 *   assigned nothing, which is where every new `user` starts.
 */
export async function accessibleMunicipalityIds(
  actor: MunicipalityActor,
): Promise<string[] | null> {
  if (reachesEveryMunicipality(actor.role)) {
    return null;
  }

  const rows = await db
    .select({ municipalityId: userMunicipalityAccess.municipalityId })
    .from(userMunicipalityAccess)
    .where(eq(userMunicipalityAccess.userId, actor.userId));

  return rows.map((row) => row.municipalityId);
}

/**
 * The municipalities a signed-in user may see a dashboard for.
 *
 * Access is assigned per account by an admin, from the user directory, and
 * `user_municipality_access` is the whole of it. An account that has been
 * assigned nothing sees nothing here, which is the point rather than an edge
 * case: the picker's empty state is what a new user gets until somebody says
 * which municipalities are theirs.
 *
 * This is the third answer this function has given. It began as a join on
 * `entitlement.index_scope_id`, which nothing but the seed ever wrote, so a
 * fresh admin could open nothing; it was then widened to the whole register
 * for every confirmed account. Neither was what the product wanted, which is
 * an assignment somebody makes deliberately. The mistake to avoid repeating
 * is gating on rows that only a fixture writes, so this gate comes with the
 * screen that writes them: see `admin/users.service.ts`.
 *
 * This stays its own function behind its own route rather than the web app
 * filtering the public register, because that is what keeps the rule in one
 * place. `entitlement` is untouched and still gates publication downloads.
 *
 * Reuses {@link listMunicipalities} rather than a card query of its own: the
 * cards (score, band, ranks) are the same shape and carry the same
 * "published only" rule as the public register, and so are the ranking and
 * the paging the picker asks for.
 *
 * @param input The validated query. Without a `year` each card carries its
 *   own municipality's newest score, the one its dashboard opens on; with
 *   one, every card is scored in that period. `page` and
 *   `pageSize` are what separate the two callers, see {@link WHOLE_REGISTER}.
 *   The four filters are the picker's, and narrow what the caller asked to
 *   see rather than what they may open.
 * @param actor The signed-in caller, from `req.auth`.
 * @returns One page of the municipalities this account may open, in the order
 *   asked for. Empty when the account has been assigned none, and also before
 *   anything has been imported; the picker shows both as an empty state. Also
 *   empty when a filter matches nothing, which the picker tells apart by
 *   whether any filter is set.
 * @throws NotFoundError When `year` names a period that is not published.
 */
export async function listAccessibleMunicipalities(
  input: DashboardMunicipalitiesInput,
  actor: MunicipalityActor,
): Promise<MunicipalityListResponse> {
  return listMunicipalities(
    {
      search: input.search,
      type: input.type,
      province: input.province,
      band: input.band,
      year: input.year,
      sort: input.sort,
      page: input.page ?? 1,
      pageSize: input.pageSize ?? WHOLE_REGISTER,
    },
    {
      municipalityIds: await accessibleMunicipalityIds(actor),
      // The cards link to dashboards that open on each one's newest period.
      newestPerMunicipality: true,
    },
  );
}

/**
 * Refuse a caller asking about a municipality that is not theirs.
 *
 * Every per-municipality route behind a session calls this. Narrowing the
 * list the dashboard offers is navigation, not a gate: the codes are short,
 * public and in every URL, so without this a user who has been assigned one
 * municipality reads any of the other 256 by editing the address bar.
 *
 * A 403 rather than a 404. An admin can see the whole register on the public
 * site, so which codes exist is not a secret worth pretending about, and a
 * "not found" for a municipality the visitor can read about elsewhere is the
 * kind of answer that sends people to support.
 *
 * Takes the code rather than the id so the call sits directly beside the
 * route's own `municipalityCodeSchema.parse`, with nothing to look up in
 * between. An unknown code is not this function's business: it grants
 * nothing, so it refuses, and the 404 for a code that genuinely does not
 * exist is the service's to raise on the routes that are public anyway.
 *
 * @param actor The signed-in caller, from `req.auth`.
 * @param code The demarcation code, already upper-cased by the schema.
 * @throws ForbiddenError When the account has not been assigned it.
 */
export async function assertMunicipalityAccess(
  actor: MunicipalityActor,
  code: string,
): Promise<void> {
  if (reachesEveryMunicipality(actor.role)) {
    return;
  }

  const [row] = await db
    .select({ id: userMunicipalityAccess.id })
    .from(userMunicipalityAccess)
    .innerJoin(municipality, eq(municipality.id, userMunicipalityAccess.municipalityId))
    .where(
      and(
        eq(userMunicipalityAccess.userId, actor.userId),
        eq(municipality.demarcationCode, code),
      ),
    )
    .limit(1);

  if (!row) {
    throw new ForbiddenError(
      `You have not been given access to ${code}. Ask an administrator to assign it to you.`,
    );
  }
}

/**
 * The assignments held by each of several accounts, keyed by user id.
 *
 * One query for a page of the user directory rather than one per row: the
 * list draws 25 users and each of them can carry a handful of municipalities,
 * which is 25 round trips for something the database answers in one.
 *
 * @param userIds The accounts to look up. An empty array short-circuits, and
 *   the guard is load bearing: `inArray` with nothing in it is not a query
 *   worth sending.
 * @returns A map with an entry only for the accounts that hold at least one
 *   assignment, so callers default to an empty list rather than reading a
 *   missing key as an error.
 */
export async function assignmentsByUser(
  userIds: string[],
): Promise<Map<string, AssignedMunicipality[]>> {
  const byUser = new Map<string, AssignedMunicipality[]>();

  if (userIds.length === 0) {
    return byUser;
  }

  const rows = await db
    .select({
      userId: userMunicipalityAccess.userId,
      code: municipality.demarcationCode,
      name: municipality.name,
      provinceAbbreviation: province.abbreviation,
    })
    .from(userMunicipalityAccess)
    .innerJoin(municipality, eq(municipality.id, userMunicipalityAccess.municipalityId))
    .innerJoin(province, eq(province.id, municipality.provinceId))
    .where(inArray(userMunicipalityAccess.userId, userIds))
    .orderBy(asc(municipality.name));

  for (const row of rows) {
    const list = byUser.get(row.userId) ?? [];
    list.push({
      code: row.code,
      name: row.name,
      provinceAbbreviation: row.provinceAbbreviation,
    });
    byUser.set(row.userId, list);
  }

  return byUser;
}
