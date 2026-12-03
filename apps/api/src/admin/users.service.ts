import type {
  AdminUserListResponse,
  AdminUserRecord,
  AssignedMunicipality,
} from '@social-contracts/shared/api-types';
import type { SQL } from 'drizzle-orm';
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
} from 'drizzle-orm';
import { revokeAllForUser } from '../auth/tokens.service';
import { db, type Tx } from '../db/client';
import {
  auditLog,
  municipality,
  userMunicipalityAccess,
  userProfile,
  users,
} from '../db/schema';
import { BadRequestError, ForbiddenError, NotFoundError } from '../errors/http-error';
import {
  assignmentsByUser,
  reachesEveryMunicipality,
} from '../profile/municipality-access.service';
import type { UserListInput, UserUpdateInput } from './users.schemas';

/**
 * Every column the admin views need, and no others.
 *
 * Written out rather than selecting the table, which is what keeps
 * `password_hash` from reaching a response the day somebody adds a field to
 * the record type and wires it up from a spread.
 */
const projection = {
  id: users.id,
  email: users.email,
  displayName: users.displayName,
  role: users.role,
  emailVerifiedAt: users.emailVerifiedAt,
  lastLoginAt: users.lastLoginAt,
  disabledAt: users.disabledAt,
  createdAt: users.createdAt,
  profileCompletedAt: userProfile.completedAt,
};

/** One selected row. The left join makes `profileCompletedAt` nullable. */
interface Row {
  id: string;
  email: string;
  displayName: string | null;
  role: AdminUserRecord['role'];
  emailVerifiedAt: Date | null;
  lastLoginAt: Date | null;
  disabledAt: Date | null;
  createdAt: Date;
  profileCompletedAt: Date | null;
}

/**
 * @param municipalities What this account has been assigned, which is a
 *   second query away rather than a column on the row: see
 *   {@link assignmentsByUser}.
 */
function toRecord(row: Row, municipalities: AssignedMunicipality[]): AdminUserRecord {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    role: row.role,
    emailVerifiedAt: row.emailVerifiedAt?.toISOString() ?? null,
    lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
    disabledAt: row.disabledAt?.toISOString() ?? null,
    onboardingCompletedAt: row.profileCompletedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    municipalities,
    // The stored assignments are reported whatever the role, so a promotion
    // and a demotion do not lose them, and this is what says they are being
    // overridden right now. The screens read this rather than the role, which
    // is what keeps the rule in `reachesEveryMunicipality` alone.
    hasEveryMunicipality: reachesEveryMunicipality(row.role),
  };
}

/**
 * Attach each row's assignments, in one query for the whole page.
 *
 * @param rows The selected users, in the order they should stay in.
 * @returns The records, in that same order.
 */
async function toRecords(rows: Row[]): Promise<AdminUserRecord[]> {
  const byUser = await assignmentsByUser(rows.map((row) => row.id));

  return rows.map((row) => toRecord(row, byUser.get(row.id) ?? []));
}

/** The list and the single read answer with the same shape, from one query. */
function selectUsers() {
  return db
    .select(projection)
    .from(users)
    .leftJoin(userProfile, eq(userProfile.userId, users.id));
}

/**
 * One page of users, newest first.
 *
 * Newest first because the question this screen is usually opened with is
 * about somebody who just arrived: an invitation that was accepted this
 * morning, or a registration that should not have happened. Alphabetical
 * order buries both.
 *
 * @param input Validated filters and paging.
 * @returns The page, with `totalItems` counted under the same filters, so a
 *   client can size its pager without a second call.
 */
export async function listUsers(input: UserListInput): Promise<AdminUserListResponse> {
  const clauses: SQL[] = [];

  if (input.role) {
    clauses.push(inArray(users.role, input.role));
  }

  if (input.status === 'active') {
    clauses.push(isNull(users.disabledAt));
  } else if (input.status === 'disabled') {
    clauses.push(isNotNull(users.disabledAt));
  }

  if (input.search) {
    const term = `%${input.search}%`;
    clauses.push(or(ilike(users.email, term), ilike(users.displayName, term)) as SQL);
  }

  // `and()` of nothing is undefined, which Drizzle reads as an unfiltered
  // query. That is the right answer for a list with no filters on it.
  const where = clauses.length > 0 ? (and(...clauses) as SQL) : undefined;
  const offset = (input.page - 1) * input.pageSize;

  const [rows, [totals]] = await Promise.all([
    selectUsers()
      .where(where)
      .orderBy(desc(users.createdAt))
      .limit(input.pageSize)
      .offset(offset),
    db.select({ total: count() }).from(users).where(where),
  ]);

  const totalItems = totals?.total ?? 0;

  return {
    items: await toRecords(rows),
    meta: {
      page: input.page,
      pageSize: input.pageSize,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / input.pageSize)),
    },
  };
}

/**
 * One user, for the detail view behind a row in the list.
 *
 * @throws NotFoundError When no user has that id. Nothing is leaked by
 *   saying so: the caller is an admin who can list every account anyway.
 */
export async function findUser(id: string): Promise<AdminUserRecord> {
  const [row] = await selectUsers().where(eq(users.id, id)).limit(1);

  if (!row) {
    throw new NotFoundError(`No user with id ${id}`);
  }

  const [record] = await toRecords([row]);

  return record;
}

/**
 * Turn demarcation codes into the ids the join table stores, refusing any it
 * does not recognise.
 *
 * Unpublished municipalities are resolvable here, unlike everywhere else in
 * this API. A municipality is prepared before it is published, and the person
 * preparing it is exactly who needs the assignment first; the publish flag
 * still decides what their dashboard shows them, in `listMunicipalities`.
 *
 * @param codes Demarcation codes, already upper-cased and de-duplicated by
 *   the schema.
 * @returns The ids, in no particular order. Empty for an empty input, which
 *   is how every assignment is taken away.
 * @throws BadRequestError When a code matches nothing, naming the ones that
 *   did not. Silently dropping them would answer 200 to an admin who has just
 *   mistyped a code and leave them believing the access was granted.
 */
async function resolveMunicipalityIds(codes: string[]): Promise<string[]> {
  if (codes.length === 0) {
    return [];
  }

  const rows = await db
    .select({ id: municipality.id, code: municipality.demarcationCode })
    .from(municipality)
    .where(inArray(municipality.demarcationCode, codes));

  if (rows.length !== codes.length) {
    const found = new Set(rows.map((row) => row.code));
    throw new BadRequestError('No municipality has that demarcation code', {
      municipalityCodes: codes.filter((code) => !found.has(code)),
    });
  }

  return rows.map((row) => row.id);
}

/**
 * The demarcation codes an account currently holds, for the audit trail.
 *
 * Codes and not ids, so the row still reads a year from now and survives the
 * municipality it names being removed from the register: `audit_log` has no
 * foreign keys for exactly this reason.
 *
 * @param tx The open transaction, so the before and after readings sit either
 *   side of the write rather than racing it.
 * @returns Alphabetical, so two readings of an unchanged set compare equal.
 */
async function assignedCodes(tx: Tx, userId: string): Promise<string[]> {
  const rows = await tx
    .select({ code: municipality.demarcationCode })
    .from(userMunicipalityAccess)
    .innerJoin(municipality, eq(municipality.id, userMunicipalityAccess.municipalityId))
    .where(eq(userMunicipalityAccess.userId, userId))
    .orderBy(asc(municipality.demarcationCode));

  return rows.map((row) => row.code);
}

/**
 * Change a user's role, the municipalities they may open, suspend them, or
 * restore them.
 *
 * Disabling rather than deleting is the schema's own decision, recorded on
 * `users.disabled_at`: a deleted row takes every audit trail that references
 * it with it. So there is no delete here, and `disabled: false` is how a
 * suspension is undone.
 *
 * A role change and a suspension revoke every refresh token the user holds.
 * Otherwise either would leave their existing sessions running until each
 * access token aged out, because `requireAuth` verifies a signature and does
 * not read the database. The access token already in a browser stays valid
 * for up to `JWT_ACCESS_TTL`; cutting the refresh chain is what stops it
 * being renewed, which is the shortest honest answer this token model has.
 *
 * Changing the municipalities revokes nothing, and needs to revoke nothing.
 * None of it is carried in the token: `listAccessibleMunicipalities` and
 * `assertMunicipalityAccess` read `user_municipality_access` on every
 * request, so taking a municipality away shuts that door on the next call
 * rather than whenever the access token happens to expire. That is the return
 * on access not being a claim the way `role` and `ver` are.
 *
 * @param id The user being changed.
 * @param actorUserId The admin making the change, from `req.auth`.
 * @returns The user as they now are, in the same shape the list returns.
 * @throws NotFoundError When no user has that id.
 * @throws BadRequestError When a demarcation code names no municipality.
 * @throws ForbiddenError When an admin aims a role change or a suspension at
 *   their own account. That rule is also what makes an empty system
 *   impossible: every change leaves its author's admin account intact, so the
 *   last admin can never be demoted or suspended, and nobody is locked out of
 *   the system by a mis-click. Assigning municipalities to oneself is not
 *   refused: it is neither dangerous nor irreversible, and for an admin it
 *   changes nothing anyway, since they already reach every municipality.
 */
export async function updateUser(
  id: string,
  input: UserUpdateInput,
  actorUserId: string,
): Promise<AdminUserRecord> {
  if (
    id === actorUserId &&
    (input.role !== undefined || input.disabled !== undefined)
  ) {
    throw new ForbiddenError(
      input.role !== undefined
        ? 'You cannot change your own role. Ask another admin.'
        : 'You cannot disable your own account. Ask another admin.',
    );
  }

  // Resolved before the transaction opens. A mistyped code is the caller's
  // error and should cost nothing, and looking the codes up inside would hold
  // the row lock below across a query whose only other outcome is to fail the
  // whole thing.
  const municipalityIds =
    input.municipalityCodes === undefined
      ? undefined
      : await resolveMunicipalityIds(input.municipalityCodes);

  await db.transaction(async (tx) => {
    // Locked for the same reason rotation locks: two admins acting on one
    // account at once would otherwise each write over the other's decision
    // and each log an audit row claiming theirs was the change that stuck.
    const [before] = await tx
      .select({ role: users.role, disabledAt: users.disabledAt })
      .from(users)
      .where(eq(users.id, id))
      .for('update')
      .limit(1);

    if (!before) {
      throw new NotFoundError(`No user with id ${id}`);
    }

    const disabledAt =
      input.disabled === undefined
        ? before.disabledAt
        : input.disabled
          ? (before.disabledAt ?? new Date())
          : null;

    // `updated_at` is left alone: `trg_users_updated_at` maintains it.
    const [after] = await tx
      .update(users)
      .set({ role: input.role ?? before.role, disabledAt })
      .where(eq(users.id, id))
      .returning({ role: users.role, disabledAt: users.disabledAt });

    const roleChanged = after.role !== before.role;
    const suspended = after.disabledAt !== null && before.disabledAt === null;

    if (roleChanged || suspended) {
      await revokeAllForUser(tx, id);
    }

    // Read before the write and again after it, or the audit row would report
    // the same set twice. Both readings are skipped entirely when the request
    // did not carry `municipalityCodes`, so the payload can distinguish "took
    // every municipality away" from "left them alone", which one empty array
    // could not.
    const beforeCodes =
      municipalityIds === undefined ? undefined : await assignedCodes(tx, id);

    if (municipalityIds !== undefined) {
      // Replaced wholesale rather than diffed. The request carries the
      // complete set, so a delete and an insert give the same answer in two
      // statements with no third case for an id that is in both halves of a
      // diff. It sits after the `for update` above, so two admins editing one
      // account cannot interleave into a set neither of them chose.
      await tx
        .delete(userMunicipalityAccess)
        .where(eq(userMunicipalityAccess.userId, id));

      if (municipalityIds.length > 0) {
        await tx.insert(userMunicipalityAccess).values(
          municipalityIds.map((municipalityId) => ({
            userId: id,
            municipalityId,
            grantedByUserId: actorUserId,
          })),
        );
      }
    }

    await tx.insert(auditLog).values({
      actorUserId,
      action: 'user.update',
      entityType: 'users',
      entityId: id,
      beforeData: {
        role: before.role,
        disabledAt: before.disabledAt?.toISOString() ?? null,
        ...(beforeCodes === undefined ? {} : { municipalityCodes: beforeCodes }),
      },
      afterData: {
        role: after.role,
        disabledAt: after.disabledAt?.toISOString() ?? null,
        ...(municipalityIds === undefined
          ? {}
          : { municipalityCodes: await assignedCodes(tx, id) }),
      },
    });
  });

  // Read back through the same projection the list uses. Two shapes for one
  // resource is how clients end up with two parsers.
  return findUser(id);
}
