import type {
  AdminInvitationListResponse,
  AdminInvitationRecord,
  AssignedMunicipality,
  InvitationPreview,
  InvitationRecord,
  InvitationStatus,
} from '@social-contracts/shared/api-types';
import type { SQL } from 'drizzle-orm';
import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  gt,
  ilike,
  inArray,
  isNull,
  notExists,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { randomBytes } from 'node:crypto';
import type { InvitationListInput } from '../admin/users.schemas';
import { env } from '../config/env';
import { db, type Tx } from '../db/client';
import { isUniqueViolation } from '../db/errors';
import { auditLog } from '../db/schema/audit-log';
import { municipality } from '../db/schema/municipality';
import { province } from '../db/schema/province';
import { userInvitation, type UserInvitation } from '../db/schema/user-invitation';
import { userInvitationMunicipality } from '../db/schema/user-invitation-municipality';
import { userMunicipalityAccess } from '../db/schema/user-municipality-access';
import { users } from '../db/schema/users';
import { BadRequestError, ConflictError, NotFoundError } from '../errors/http-error';
import { mailer } from '../mail/mailer';
import { invitationEmail } from '../mail/templates/invitation-email';
import { reachesEveryMunicipality } from '../profile/municipality-access.service';
import type { AcceptInvitationInput, CreateInvitationInput } from './auth.schemas';
import { toAuthenticatedUser, type AuthResult } from './auth.service';
import { durationToSeconds } from './duration';
import { passwordHasher } from './password';
import {
  accessTokenTtlSeconds,
  hashToken,
  issueRefreshToken,
  signAccessToken,
  type RequestContext,
} from './tokens.service';

/**
 * 32 bytes of randomness, hex encoded, exactly as the verification link does
 * it. Only its SHA-256 is stored, so the raw token exists in one place: the
 * message sitting in the invitee's inbox.
 */
function newToken(): string {
  return randomBytes(32).toString('hex');
}

function invitationTtlSeconds(): number {
  return durationToSeconds(env().INVITATION_TTL);
}

/**
 * Project a row onto the admin-facing shape, with dates as ISO strings.
 *
 * @param municipalities What the account will be assigned on acceptance, from
 *   {@link invitedMunicipalities}. Passed in rather than fetched here so the
 *   caller that has just written the rows does not read them back.
 */
function toRecord(
  row: UserInvitation,
  municipalities: AssignedMunicipality[],
): InvitationRecord {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    municipalities,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
  };
}

/**
 * Turn demarcation codes into the municipalities they name, for an
 * invitation's own rows.
 *
 * Its own query rather than the admin service's `resolveMunicipalityIds`,
 * because the two want different things back: that one needs ids to write and
 * nothing else, and this needs the name and province to put in a response.
 * They agree on the part that matters, which is that an unknown code is
 * refused rather than dropped.
 *
 * @param codes Already upper-cased and de-duplicated by
 *   `municipalityCodesSchema`.
 * @returns Alphabetical by name, so an admin reads the list in the order the
 *   picker offered it.
 * @throws BadRequestError When a code names no municipality, listing the ones
 *   that did not match. Dropping them silently would tell an admin who
 *   mistyped a code that the access was granted.
 */
async function resolveMunicipalities(
  codes: string[],
): Promise<{ id: string; municipality: AssignedMunicipality }[]> {
  if (codes.length === 0) {
    return [];
  }

  const rows = await db
    .select({
      id: municipality.id,
      code: municipality.demarcationCode,
      name: municipality.name,
      provinceAbbreviation: province.abbreviation,
    })
    .from(municipality)
    .innerJoin(province, eq(province.id, municipality.provinceId))
    .where(inArray(municipality.demarcationCode, codes))
    .orderBy(asc(municipality.name));

  if (rows.length !== codes.length) {
    const found = new Set(rows.map((row) => row.code));
    throw new BadRequestError('No municipality has that demarcation code', {
      municipalityCodes: codes.filter((code) => !found.has(code)),
    });
  }

  return rows.map((row) => ({
    id: row.id,
    municipality: {
      code: row.code,
      name: row.name,
      provinceAbbreviation: row.provinceAbbreviation,
    },
  }));
}

/**
 * The municipalities an invitation carries, for reading one back.
 *
 * @returns Alphabetical by name. Empty for an invitation sent before anybody
 *   decided what the invitee would cover, which is allowed.
 */
async function invitedMunicipalities(
  invitationId: string,
): Promise<AssignedMunicipality[]> {
  return (await municipalitiesByInvitation([invitationId])).get(invitationId) ?? [];
}

/**
 * Decide whether an invitation row can still be used.
 *
 * Unknown, expired, revoked and superseded all produce the same message. A caller
 * holding a token that does not work learns nothing useful from knowing which
 * kind of not-working it is. Already accepted is the exception, and is worth
 * separating: that visitor has an account and needs to be told to sign in,
 * not told their link is broken.
 *
 * @param row The row behind the presented token, or undefined when the hash
 *   matched nothing.
 * @throws ConflictError When the invitation has already been accepted.
 * @throws BadRequestError For every other reason it cannot be used.
 */
function assertUsable(row: UserInvitation | undefined): asserts row is UserInvitation {
  if (row?.acceptedAt != null) {
    throw new ConflictError('That invitation has already been used. Please sign in.');
  }

  if (!row || row.revokedAt !== null || row.expiresAt.getTime() <= Date.now()) {
    throw new BadRequestError('That invitation link is invalid or has expired');
  }
}

/**
 * Serialise every write that decides something about one address's
 * invitations.
 *
 * Creating and resending both look at the address as a whole (which
 * invitation is newest, which links stay live) while another transaction may
 * be inserting a row for it. A row lock cannot cover a row that does not exist
 * yet: a resend racing a re-invite would miss the new invitation, revive the
 * old one, and leave two working links, one of them to the role the re-invite
 * walked back. Locking the address makes the second writer wait for the first
 * to commit and then see what it wrote.
 *
 * Transaction scoped, so it is released by the commit or the rollback and
 * cannot leak. Both callers take it before any row lock, which is what stops
 * them deadlocking on each other.
 */
async function lockAddress(tx: Tx, email: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(lower(${email})))`);
}

/**
 * Invite somebody to create an account, and mail them the link.
 *
 * The admin never sees the token and never handles a password: the invitee
 * sets their own against a single-use hash, which is the whole reason this
 * flow exists rather than an endpoint that takes an address and a password.
 *
 * Any outstanding invitation for the same address is expired as part of the
 * same transaction. Leaving old links alive is how a downgrade goes wrong: an
 * address invited as an admin and then re-invited as a user would still
 * have a working link to the admin role sitting in its inbox. The same goes
 * for the municipalities it carries, which is why they are written against
 * the invitation rather than against the address: re-inviting somebody with a
 * shorter list cannot leave the longer one reachable, because the row holding
 * it is the row that just expired.
 *
 * @param invitedByUserId The admin making the request, recorded on the row so
 *   "who let this person in" has an answer a year from now.
 * @returns The stored invitation, without the token.
 * @throws BadRequestError When a demarcation code names no municipality.
 * @throws ConflictError When the address already has an account. Safe to be
 *   plain about: the caller is an admin, who may already list users.
 * @throws Error When the mailer refuses. The row is left behind rather than
 *   rolled back; it is inert without the token, and a retry supersedes it.
 */
export async function createInvitation(
  input: CreateInvitationInput,
  invitedByUserId: string,
  ctx: RequestContext = {},
): Promise<InvitationRecord> {
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${input.email}`)
    .limit(1);

  if (existing) {
    throw new ConflictError('That email address already has an account');
  }

  const [inviter] = await db
    .select({ displayName: users.displayName })
    .from(users)
    .where(eq(users.id, invitedByUserId))
    .limit(1);

  // Before the transaction, so a mistyped code costs nothing and does not
  // hold a write open across a lookup that can only fail it.
  const municipalities = await resolveMunicipalities(input.municipalityCodes);

  const raw = newToken();

  const row = await db.transaction(async (tx) => {
    await lockAddress(tx, input.email);

    // `now()` on both sides so the comparison and the value come off the
    // database clock. The `created_at` guard keeps the row inside
    // `chk_user_invitation_expiry`, which would reject an expiry that is not
    // after the row was written.
    await tx
      .update(userInvitation)
      .set({ expiresAt: sql`now()` })
      .where(
        and(
          eq(userInvitation.email, input.email),
          isNull(userInvitation.acceptedAt),
          sql`${userInvitation.expiresAt} > now()`,
          sql`${userInvitation.createdAt} < now()`,
        ),
      );

    const [created] = await tx
      .insert(userInvitation)
      .values({
        email: input.email,
        role: input.role,
        invitedByUserId,
        tokenHash: hashToken(raw),
        expiresAt: new Date(Date.now() + invitationTtlSeconds() * 1000),
      })
      .returning();

    if (municipalities.length > 0) {
      await tx.insert(userInvitationMunicipality).values(
        municipalities.map((entry) => ({
          invitationId: created.id,
          municipalityId: entry.id,
        })),
      );
    }

    await tx.insert(auditLog).values({
      actorUserId: invitedByUserId,
      action: 'invite',
      entityType: 'user_invitation',
      entityId: created.id,
      afterData: {
        email: created.email,
        role: created.role,
        // Codes rather than ids, as `user.update` records them, so the two
        // halves of an account's history read the same way.
        municipalityCodes: municipalities.map((entry) => entry.municipality.code),
      },
      ipAddress: ctx.ip ?? null,
    });

    return created;
  });

  // After the commit. Sending inside the transaction would hold it open
  // across a round trip to the relay.
  const link = `${env().WEB_APP_URL}/invitations/${raw}`;

  await mailer().send(
    invitationEmail(
      row.email,
      link,
      env().INVITATION_TTL,
      inviter?.displayName ?? null,
    ),
  );

  return toRecord(
    row,
    municipalities.map((entry) => entry.municipality),
  );
}

/**
 * Read an invitation without spending it, so the page behind the link can say
 * who is being invited before asking for a password.
 *
 * @param raw The token from the link.
 * @returns The address, the role, the municipalities waiting for the account
 *   and who sent it. `invitedBy` is the admin's display name, never their
 *   address: the invitee has no business learning an internal email from a
 *   page they reached with a token.
 * @throws BadRequestError When the token is unknown or expired.
 * @throws ConflictError When it has already been accepted.
 */
export async function previewInvitation(raw: string): Promise<InvitationPreview> {
  const [found] = await db
    .select({ invitation: userInvitation, invitedBy: users.displayName })
    .from(userInvitation)
    .leftJoin(users, eq(users.id, userInvitation.invitedByUserId))
    .where(eq(userInvitation.tokenHash, hashToken(raw)))
    .limit(1);

  assertUsable(found?.invitation);

  return {
    email: found.invitation.email,
    role: found.invitation.role,
    municipalities: await invitedMunicipalities(found.invitation.id),
    invitedBy: found.invitedBy ?? null,
    expiresAt: found.invitation.expiresAt.toISOString(),
  };
}

/**
 * Redeem an invitation: create the account and sign the new user in.
 *
 * The invitation is read and checked before the password is hashed. This
 * route is anonymous, so hashing first let anybody with a made-up token of the
 * right shape spend an Argon2 run of the server's time per request; a link
 * that does not work now costs one indexed lookup and nothing more.
 *
 * Then one transaction, with the invitation row locked and checked again, so
 * two simultaneous submissions cannot both create an account.
 * `email_verified_at` is stamped at the same time: the link arrived at that
 * address and was opened, which is the same proof the verification flow asks
 * for, so making the invitee confirm an address they just demonstrated
 * control of would be theatre.
 *
 * The account starts with no `user_profile` row, so the invitee lands on the
 * onboarding form exactly as a self-service registration does. Nothing an
 * admin fills in on someone else's behalf is worth the guess.
 *
 * What the admin did fill in is copied across here: the municipalities on the
 * invitation become `user_municipality_access` rows in the same transaction
 * that creates the account, so the invitee's first dashboard already has
 * something in it. Copied rather than read through the invitation forever,
 * because the invitation is spent and the assignment is not: the directory
 * edits these rows afterwards and has no business reaching back into an
 * accepted invitation to do it.
 *
 * @param raw The token from the link.
 * @param input The password and optional display name.
 * @returns Tokens and the new profile, the same shape login returns, plus the
 *   refresh token the route turns into a cookie.
 * @throws BadRequestError When the token is unknown or expired.
 * @throws ConflictError When the invitation was already accepted, or when the
 *   address gained an account by some other route since it was sent.
 */
export async function acceptInvitation(
  raw: string,
  input: AcceptInvitationInput,
  ctx: RequestContext = {},
): Promise<AuthResult> {
  const tokenHash = hashToken(raw);

  const [candidate] = await db
    .select()
    .from(userInvitation)
    .where(eq(userInvitation.tokenHash, tokenHash))
    .limit(1);

  assertUsable(candidate);

  // Outside the transaction: Argon2id is deliberately slow, and holding a row
  // lock for the length of a hash is how a queue forms behind it.
  const passwordHash = await passwordHasher.hash(input.password);

  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(userInvitation)
        .where(eq(userInvitation.tokenHash, tokenHash))
        .for('update')
        .limit(1);

      assertUsable(row);

      const [user] = await tx
        .insert(users)
        .values({
          email: row.email.toLowerCase(),
          passwordHash,
          displayName: input.displayName ?? null,
          role: row.role,
          emailVerifiedAt: new Date(),
        })
        .returning();

      await tx
        .update(userInvitation)
        .set({ acceptedAt: new Date(), acceptedUserId: user.id })
        .where(eq(userInvitation.id, row.id));

      // The assignments the invitation carried, copied onto the new account.
      // `granted_by` is the admin who sent the invitation, which is the
      // honest answer to who granted this: the invitee only accepted it.
      const invited = await tx
        .select({ municipalityId: userInvitationMunicipality.municipalityId })
        .from(userInvitationMunicipality)
        .where(eq(userInvitationMunicipality.invitationId, row.id));

      if (invited.length > 0) {
        await tx.insert(userMunicipalityAccess).values(
          invited.map((entry) => ({
            userId: user.id,
            municipalityId: entry.municipalityId,
            grantedByUserId: row.invitedByUserId,
          })),
        );
      }

      await tx.insert(auditLog).values({
        actorUserId: user.id,
        action: 'accept_invitation',
        entityType: 'user_invitation',
        entityId: row.id,
        afterData: { userId: user.id, role: user.role },
        ipAddress: ctx.ip ?? null,
      });

      const refresh = await issueRefreshToken(tx, user.id, ctx);
      const accessToken = await signAccessToken(user);

      return {
        accessToken,
        expiresIn: accessTokenTtlSeconds(),
        user: toAuthenticatedUser(user),
        refresh,
      };
    });
  } catch (error) {
    // Registering with the invited address between the mail going out and the
    // link being opened is rare but legal. `users_email_key` is what catches
    // it; a pre-check would race.
    if (isUniqueViolation(error)) {
      throw new ConflictError('That email address already has an account');
    }

    throw error;
  }
}

/**
 * Where an invitation stands, worked out in the database so the list can
 * filter and sort on it rather than on a page it has already cut.
 *
 * Revoked wins over expired. A link somebody took back and that has since run
 * out as well was still withdrawn on purpose, and that is the part an admin
 * needs to read. Accepted rows never reach this: the list leaves them out.
 */
const invitationStatus = sql<InvitationStatus>`case
  when ${userInvitation.revokedAt} is not null then 'revoked'
  when ${userInvitation.expiresAt} <= now() then 'expired'
  else 'pending'
end`;

/**
 * The admin who sent an invitation. Aliased so that the correlated `users`
 * lookup in {@link listedInvitations} cannot be read as this join.
 */
const inviter = alias(users, 'inviter');

/** The same table again, to ask whether a row has been superseded. */
const newer = alias(userInvitation, 'newer_invitation');

/**
 * The invitations the directory lists: unaccepted, for an address that still
 * has no account, and the newest for that address.
 *
 * Newest only, because re-inviting an address leaves the earlier row behind
 * with its `expires_at` pulled to the moment of the re-invite. Listing both
 * would show the same person twice, once as expired, and offer a Resend on a
 * row whose role and municipalities were deliberately replaced.
 *
 * An address with an account is left out even when its newest invitation
 * was never accepted. `createInvitation` refuses an address that already has
 * an account, so this is an account that arrived by another route after the
 * link went out: the bootstrap admin, the seed, or registration while it was
 * switched on. The person is in the Users tab, and resending them a link
 * would only get a 409.
 */
function listedInvitations(): SQL[] {
  return [
    isNull(userInvitation.acceptedAt),
    notExists(
      db
        .select({ id: users.id })
        .from(users)
        // `lower()` on both sides, which is the expression `users_email_key`
        // indexes, so this is an index probe rather than a scan per row.
        .where(sql`lower(${users.email}) = lower(${userInvitation.email})`),
    ),
    notExists(
      db
        .select({ id: newer.id })
        .from(newer)
        .where(
          and(
            eq(newer.email, userInvitation.email),
            gt(newer.createdAt, userInvitation.createdAt),
          ),
        ),
    ),
  ];
}

/**
 * The columns the directory needs, named one by one so `token_hash` cannot
 * reach a response by way of a spread.
 */
const adminProjection = {
  id: userInvitation.id,
  email: userInvitation.email,
  role: userInvitation.role,
  status: invitationStatus,
  invitedBy: sql<string | null>`coalesce(${inviter.displayName}, ${inviter.email})`,
  createdAt: userInvitation.createdAt,
  lastSentAt: userInvitation.lastSentAt,
  expiresAt: userInvitation.expiresAt,
  revokedAt: userInvitation.revokedAt,
};

function selectAdminInvitations() {
  return db
    .select(adminProjection)
    .from(userInvitation)
    .leftJoin(inviter, eq(inviter.id, userInvitation.invitedByUserId));
}

type AdminRow = Awaited<ReturnType<typeof selectAdminInvitations>>[number];

/**
 * The municipalities each invitation carries, in one query for a whole page.
 *
 * @returns Keyed by invitation id, each list alphabetical. An invitation that
 *   carries nothing has no entry at all.
 */
async function municipalitiesByInvitation(
  ids: string[],
): Promise<Map<string, AssignedMunicipality[]>> {
  const byInvitation = new Map<string, AssignedMunicipality[]>();

  if (ids.length === 0) {
    return byInvitation;
  }

  const rows = await db
    .select({
      invitationId: userInvitationMunicipality.invitationId,
      code: municipality.demarcationCode,
      name: municipality.name,
      provinceAbbreviation: province.abbreviation,
    })
    .from(userInvitationMunicipality)
    .innerJoin(
      municipality,
      eq(municipality.id, userInvitationMunicipality.municipalityId),
    )
    .innerJoin(province, eq(province.id, municipality.provinceId))
    .where(inArray(userInvitationMunicipality.invitationId, ids))
    .orderBy(asc(municipality.name));

  for (const { invitationId, ...entry } of rows) {
    const list = byInvitation.get(invitationId) ?? [];
    list.push(entry);
    byInvitation.set(invitationId, list);
  }

  return byInvitation;
}

async function toAdminRecords(rows: AdminRow[]): Promise<AdminInvitationRecord[]> {
  const byInvitation = await municipalitiesByInvitation(rows.map((row) => row.id));

  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    role: row.role,
    status: row.status,
    municipalities: byInvitation.get(row.id) ?? [],
    hasEveryMunicipality: reachesEveryMunicipality(row.role),
    invitedBy: row.invitedBy,
    createdAt: row.createdAt.toISOString(),
    lastSentAt: row.lastSentAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
  }));
}

/**
 * One page of the invitations nobody has accepted yet, pending ones first and
 * then the most recently sent.
 *
 * Pending first because those are the ones still in somebody's inbox, and
 * the question this tab is usually opened with is whether a particular person
 * has been sent their link.
 *
 * @returns The page, with `totalItems` counted under the same filters. Empty
 *   when every invitation has been accepted, which is the tidy state.
 */
export async function listInvitations(
  input: InvitationListInput,
): Promise<AdminInvitationListResponse> {
  const clauses = listedInvitations();

  if (input.role) {
    clauses.push(inArray(userInvitation.role, input.role));
  }

  if (input.status) {
    clauses.push(sql`${invitationStatus} = ${input.status}`);
  }

  if (input.search) {
    clauses.push(ilike(userInvitation.email, `%${input.search}%`));
  }

  const where = and(...clauses);
  const offset = (input.page - 1) * input.pageSize;

  const [rows, [totals]] = await Promise.all([
    selectAdminInvitations()
      .where(where)
      .orderBy(
        sql`(${invitationStatus} = 'pending') desc`,
        desc(userInvitation.lastSentAt),
        asc(userInvitation.email),
      )
      .limit(input.pageSize)
      .offset(offset),
    db.select({ total: count() }).from(userInvitation).where(where),
  ]);

  const totalItems = totals?.total ?? 0;

  return {
    items: await toAdminRecords(rows),
    meta: {
      page: input.page,
      pageSize: input.pageSize,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / input.pageSize)),
    },
  };
}

/**
 * One invitation in the list's shape, for answering a row action with.
 *
 * @throws NotFoundError When no invitation has that id.
 */
async function findAdminInvitation(id: string): Promise<AdminInvitationRecord> {
  const [row] = await selectAdminInvitations()
    .where(eq(userInvitation.id, id))
    .limit(1);

  if (!row) {
    throw new NotFoundError(`No invitation with id ${id}`);
  }

  const [record] = await toAdminRecords([row]);

  return record;
}

/**
 * Lock an invitation for a row action and refuse the ones no action applies
 * to.
 *
 * @returns The row, with its status worked out on the database clock, the
 *   same one the list uses, so a row the tab shows as pending is pending here.
 * @throws NotFoundError When no invitation has that id.
 * @throws ConflictError When it has been accepted: there is a user now, and
 *   the Users tab is where they are managed.
 */
async function lockActionable(
  tx: Tx,
  id: string,
): Promise<UserInvitation & { status: InvitationStatus }> {
  const [row] = await tx
    .select({ ...getTableColumns(userInvitation), status: invitationStatus })
    .from(userInvitation)
    .where(eq(userInvitation.id, id))
    .for('update')
    .limit(1);

  if (!row) {
    throw new NotFoundError(`No invitation with id ${id}`);
  }

  if (row.acceptedAt !== null) {
    throw new ConflictError('That invitation has already been accepted');
  }

  return row;
}

/**
 * Send an invitation again, with a fresh link and a fresh expiry, to the
 * address it was first sent to.
 *
 * The same row is rewritten rather than a new one inserted: a new token hash,
 * `expires_at` a full `INVITATION_TTL` from now, `last_sent_at` now, and any
 * revocation cleared. Replacing the hash is what retires the old link, so an
 * earlier email still sitting in the inbox stops working the moment this one
 * is minted. Role and municipalities are carried unchanged; to change either,
 * send a new invitation, which supersedes this one.
 *
 * Works on a pending, an expired and a revoked invitation alike. Resending a
 * revoked one is how an admin undoes a revocation, and the confirmation on
 * the screen says so.
 *
 * The mail is sent inside the transaction, unlike `createInvitation`, which
 * sends after its commit. A resend changes a row that already meant something:
 * committing first and then failing to send would kill the link in the inbox,
 * or quietly reinstate a revoked invitation, while the admin is told it did
 * not work. Sending first means a failure rolls all of it back. The price is a
 * row and an address lock held across the round trip to the relay, on one
 * invitation nobody else is touching.
 *
 * @param actorUserId The admin pressing Resend. Their name goes in the email,
 *   since they are the one the recipient may want to ask about it.
 * @returns The invitation as the list now shows it, pending.
 * @throws NotFoundError When no invitation has that id.
 * @throws ConflictError When it has been accepted, when the address has
 *   gained an account by another route, or when a newer invitation has
 *   replaced it.
 * @throws Error When the mailer refuses. Nothing has changed: the old link
 *   still works and a revoked invitation is still revoked.
 */
export async function resendInvitation(
  id: string,
  actorUserId: string,
  ctx: RequestContext = {},
): Promise<AdminInvitationRecord> {
  const [sender] = await db
    .select({ displayName: users.displayName })
    .from(users)
    .where(eq(users.id, actorUserId))
    .limit(1);

  // Read unlocked, only to know which address to lock: an invitation's
  // address never changes. The address lock has to come before the row lock,
  // in the same order `createInvitation` takes them, or the two deadlock.
  const [target] = await db
    .select({ email: userInvitation.email })
    .from(userInvitation)
    .where(eq(userInvitation.id, id))
    .limit(1);

  if (!target) {
    throw new NotFoundError(`No invitation with id ${id}`);
  }

  const raw = newToken();

  await db.transaction(async (tx) => {
    await lockAddress(tx, target.email);
    const row = await lockActionable(tx, id);

    const [account] = await tx
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = lower(${row.email})`)
      .limit(1);

    if (account) {
      throw new ConflictError('That email address already has an account');
    }

    // Compared against the stored `created_at` rather than `row.createdAt`.
    // The column holds microseconds and the `Date` read back holds
    // milliseconds, so the row itself is "newer" than its own rounded copy.
    const [replacement] = await tx
      .select({ id: newer.id })
      .from(newer)
      .innerJoin(userInvitation, eq(userInvitation.id, row.id))
      .where(
        and(
          eq(newer.email, userInvitation.email),
          gt(newer.createdAt, userInvitation.createdAt),
        ),
      )
      .limit(1);

    if (replacement) {
      throw new ConflictError(
        'A newer invitation has been sent to that address. Resend that one instead.',
      );
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + invitationTtlSeconds() * 1000);

    await tx
      .update(userInvitation)
      .set({
        tokenHash: hashToken(raw),
        expiresAt,
        lastSentAt: now,
        revokedAt: null,
        revokedByUserId: null,
      })
      .where(eq(userInvitation.id, row.id));

    await tx.insert(auditLog).values({
      actorUserId,
      action: 'resend_invitation',
      entityType: 'user_invitation',
      entityId: row.id,
      beforeData: {
        expiresAt: row.expiresAt.toISOString(),
        revokedAt: row.revokedAt?.toISOString() ?? null,
      },
      afterData: { expiresAt: expiresAt.toISOString() },
      ipAddress: ctx.ip ?? null,
    });

    await mailer().send(
      invitationEmail(
        row.email,
        `${env().WEB_APP_URL}/invitations/${raw}`,
        env().INVITATION_TTL,
        sender?.displayName ?? null,
      ),
    );
  });

  return findAdminInvitation(id);
}

/**
 * Take a pending invitation back, so its link stops working.
 *
 * The row is kept, with `revoked_at` and who did it, rather than deleted: the
 * audit trail points at it, and the tab shows it as revoked so a second admin
 * can see it was a decision. The invitee is not told. A message saying "your
 * invitation was withdrawn" helps nobody and invites a conversation the admin
 * may want to have in person.
 *
 * @returns The invitation as the list now shows it, revoked.
 * @throws NotFoundError When no invitation has that id.
 * @throws ConflictError When it has been accepted, revoked already, or has
 *   expired. An expired link already works for nobody, so there is nothing
 *   left to take back.
 */
export async function revokeInvitation(
  id: string,
  actorUserId: string,
  ctx: RequestContext = {},
): Promise<AdminInvitationRecord> {
  await db.transaction(async (tx) => {
    const row = await lockActionable(tx, id);

    if (row.status === 'revoked') {
      throw new ConflictError('That invitation has already been revoked');
    }

    if (row.status === 'expired') {
      throw new ConflictError(
        'That invitation has already expired, so there is nothing to revoke',
      );
    }

    await tx
      .update(userInvitation)
      .set({ revokedAt: new Date(), revokedByUserId: actorUserId })
      .where(eq(userInvitation.id, row.id));

    await tx.insert(auditLog).values({
      actorUserId,
      action: 'revoke_invitation',
      entityType: 'user_invitation',
      entityId: row.id,
      beforeData: { email: row.email, expiresAt: row.expiresAt.toISOString() },
      ipAddress: ctx.ip ?? null,
    });
  });

  return findAdminInvitation(id);
}
