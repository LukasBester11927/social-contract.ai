# Authentication API design

Status: seventeen of the eighteen endpoints in section 4 are built and
tested: `register`, `login`, `refresh`, `logout`, `me`, the six invitation
routes, the password reset pair and the four user-management routes. The one
still a proposal is change-password.
Sections 1 to 7
of this document describe shipped behaviour; sections 8 onward mix shipped
and planned, and the tables in section 4 mark which is which.
See section 15 for what changed during the build.
Scope: `../apps/api`, `../libs/shared/api-types`, and the Angular interceptors in `../apps/web`.

This document turns the contract already sketched in the repo (the `users` and
`refresh_tokens` tables, the JWT settings in `config/env.ts`, and the Bruno
requests tagged `planned`) into a buildable specification. Nothing here
contradicts what is already committed; where the repo was silent or
self-contradictory, the decision is called out under "Decisions taken".

---

## 1. What already exists

| Piece                                                                            | Location                                     | State                        |
| -------------------------------------------------------------------------------- | -------------------------------------------- | ---------------------------- |
| `users`, `refresh_tokens`                                                        | `../apps/api/src/db/schema`                  | Migrated                     |
| `user_invitation`, `password_reset_token`, `auth_login_attempt`                  | `../apps/api/src/db/schema`                  | Migrated                     |
| JWT and cookie configuration                                                     | `../apps/api/src/config/env.ts`              | Validated at boot            |
| `cookie-parser`, CORS with `credentials: true`, `trust proxy` from `TRUST_PROXY` | `../apps/api/src/app.ts`                     | Wired                        |
| `ApiErrorBody`, `API_ERROR_CODES`                                                | `../libs/shared/api-types`                   | Includes `RATE_LIMITED`      |
| Error classes                                                                    | `../apps/api/src/errors/http-error.ts`       | `TooManyRequestsError` added |
| Endpoint contract                                                                | `../bruno-collections/social-contracts/Auth` | `planned` tag removed        |

Missing entirely: the router, the services, the middleware, a JWT library and a
password hashing library.

---

## 2. Decisions taken

**Both registration paths exist.** `POST /auth/register` creates self-service
`user` accounts, exactly as `Register.bru` describes. `admin` accounts are
only ever created by an admin through `user_invitation`. Role
escalation is never self-service, so the two mechanisms do not overlap and
neither table becomes dead weight.

> Since superseded in the running system: the self-service half is switched
> off. The route is commented out in `apps/api/src/routes/auth.route.ts` and
> the `/register` screen out of `apps/web/src/app/app.routes.ts`, so every
> account now arrives by invitation. The service, the schema and the rate
> limiting below are all still in place, and the rest of this document
> describes them as they stand.

**Password hashing: `@node-rs/argon2`.** Argon2id is the current OWASP first
choice, and the Rust-backed binding ships prebuilt binaries for linux-x64,
linux-arm64 and darwin, so the Docker image needs no node-gyp toolchain.
Parameters: `memoryCost: 19456` (19 MiB), `timeCost: 2`, `parallelism: 1`,
which is the OWASP minimum configuration. The digest carries its own parameters,
so raising them later only affects new hashes and old ones stay verifiable.

**JWT library: `jose`.** ESM-first, actively maintained, fully typed, and it
verifies `iss`, `aud` and `exp` as part of `jwtVerify` rather than leaving them
to the caller. `jsonwebtoken` would also work but is CJS and looser by default.

**The refresh token is itself a signed JWT.** `env.ts` mandates
`JWT_REFRESH_SECRET`, so an opaque random string would leave that variable
unused. Signing the refresh token means a forged or expired token is rejected on
signature alone, before any database round trip. The database row stays the sole
authority on revocation; the signature is only a cheap pre-filter.

---

## 3. Token model

### Access token

Signed with `JWT_ACCESS_SECRET`, HS256, TTL `JWT_ACCESS_TTL` (15m). Returned in
the login response body. Angular holds it in memory only, never in
`localStorage`, and sends it as `Authorization: Bearer <token>`.

```json
{
  "sub": "0f9c1e2a-...",
  "role": "admin",
  "iss": "social-contracts-api",
  "aud": "social-contracts-web",
  "iat": 1786453044,
  "exp": 1786453944,
  "jti": "b71d..."
}
```

Deliberately minimal. `email` and `displayName` are absent because
they can change inside the token's lifetime and a stale copy in the token would
disagree with the database. The client gets them from `GET /auth/me` and from
the `user` object in the login response.

`role` and `ver` are still in the token, but the API no longer trusts them.
They were put there to save a database read on every authenticated request, at
the cost of a role change or a suspension not taking effect until the access
token expired. That turned out to be the wrong trade: a suspended account kept
working for up to 15 minutes in the browser it was already signed in on.
`requireAuth` now reads the caller's `users` row on every request (one
primary-key lookup), refuses a suspended account with `401 ACCOUNT_DISABLED`,
and takes the role and the verified flag from the row. Disabling a user or
changing their role still revokes all their refresh tokens, so they sign in
again rather than carry on in the old session.

### Refresh token

Signed with `JWT_REFRESH_SECRET`, HS256, TTL `JWT_REFRESH_TTL` (30d). Never
appears in a response body. Travels only in the `sc_rt` cookie.

```json
{
  "sub": "0f9c1e2a-...",
  "jti": "d3a8...",
  "iss": "social-contracts-api",
  "aud": "social-contracts-web",
  "iat": 1786453044,
  "exp": 1789045044
}
```

`jti` is the `refresh_tokens.id` of the row that backs it. The database stores
`sha256(compactJwtString)` in `refresh_tokens.token_hash`, so the raw token
never touches the database, as the schema docblock requires.

### Cookie attributes

```ts
res.cookie(env().REFRESH_COOKIE_NAME, token, {
  httpOnly: true,
  secure: env().NODE_ENV === 'production',
  sameSite: 'lax',
  path: `${env().API_PREFIX}/auth`,
  domain: env().REFRESH_COOKIE_DOMAIN,
  maxAge: refreshTtlMs,
});
```

`path` scoped to `/api/auth` means the cookie is not attached to the hundreds of
ordinary data requests that have no use for it.

`sameSite: 'lax'` is correct only while the API and web app share a registrable
domain, for example `api.socialcontracts.co.za` and `www.socialcontracts.co.za`.
Those are cross-origin but same-site, so a Lax cookie still travels. The
commented-out `REFRESH_COOKIE_DOMAIN` example in `.env.example` suggests that is
the intended deployment shape, but the variable is optional with no default and
is not currently set anywhere, so this is an assumption rather than a settled
fact. Confirm it before production.

If the two ever land on genuinely different registrable domains, Lax silently
stops sending the cookie and refresh breaks in production while working locally.
That case needs `sameSite: 'none'` with `secure: true` unconditionally, and it
should be an explicit `REFRESH_COOKIE_SAMESITE` variable in `env.ts` rather than
something inferred from whether a domain happens to be set.

### CSRF

Three layers, because `sameSite: 'lax'` on its own is weaker than it looks.

- **Lax, with refresh and logout POST-only.** A cross-site form post does not
  carry a Lax cookie. If the cookie is ever relaxed to `none`, a double-submit
  CSRF token becomes mandatory and this document needs revisiting.
- **An `Origin` check on every state-changing auth route**
  (`requireAllowedOrigin`, mounted on the auth router). Lax is about sites,
  not origins, and on the interim `*.mnrtesting.co.za` hostnames every Monkey &
  River app is the same site as this API, so a post from any of them does
  carry the cookie. A request whose `Origin` is not in `CORS_ORIGINS` is a 403.
  One with no `Origin` (Bruno, curl) is let through: only a browser can be made
  to send somebody else's cookie, and browsers put an `Origin` on every POST.
- **No urlencoded body parser.** A form post is a request any page can make a
  browser send without a CORS preflight. With the parser mounted, one could
  post an address and a password to `/auth/login` and sign the visitor into an
  account of the sender's choosing, which needs no cookie at all.

---

## 4. Endpoints

All paths are relative to `API_PREFIX` (default `/api`).

### Public

| Method | Path                              | Auth             | Success | Purpose                                | Status  |
| ------ | --------------------------------- | ---------------- | ------- | -------------------------------------- | ------- |
| POST   | `/auth/register`                  | none             | 201     | Self-service `user` account            | off     |
| POST   | `/auth/login`                     | none             | 200     | Issue access token + refresh cookie    | built   |
| POST   | `/auth/refresh`                   | cookie           | 200     | Rotate refresh, issue new access token | built   |
| POST   | `/auth/logout`                    | cookie, optional | 204     | Revoke refresh token, clear cookie     | built   |
| GET    | `/auth/me`                        | bearer           | 200     | Current user profile                   | built   |
| POST   | `/auth/change-password`           | bearer           | 204     | Change own password                    | planned |
| GET    | `/profile/me`                     | access token     | 200     | The onboarding profile, or null        | done    |
| PUT    | `/profile/me`                     | access token     | 200     | Save the onboarding profile            | done    |
| POST   | `/auth/verify-email`              | none             | 200     | Redeem a verification link             | done    |
| POST   | `/auth/verify-email/resend`       | access token     | 202     | Send another verification link         | done    |
| POST   | `/auth/forgot-password`           | none             | 202     | Send reset link if the email exists    | done    |
| POST   | `/auth/reset-password`            | none             | 204     | Consume reset token, set new password  | done    |
| GET    | `/auth/invitations/:token`        | none             | 200     | Preview an invitation before accepting | done    |
| POST   | `/auth/invitations/:token/accept` | none             | 201     | Create the invited account             | done    |

`off` means written, tested and commented out: `/auth/register` answers 404
today because registration is by invitation only. The 201 in its row is what
it returns when the block in `apps/api/src/routes/auth.route.ts` goes back in.

### Admin

| Method | Path                              | Auth  | Success | Purpose                            | Status |
| ------ | --------------------------------- | ----- | ------- | ---------------------------------- | ------ |
| POST   | `/admin/invitations`              | admin | 201     | Invite a user of any role          | done   |
| GET    | `/admin/invitations`              | admin | 200     | List unaccepted invitations        | done   |
| POST   | `/admin/invitations/:id/resend`   | admin | 200     | New link, new expiry, same address | done   |
| POST   | `/admin/invitations/:id/revoke`   | admin | 200     | Revoke a pending invitation        | done   |
| GET    | `/admin/users`                    | admin | 200     | List users                         | done   |
| GET    | `/admin/users/:id`                | admin | 200     | Read one user                      | done   |
| PATCH  | `/admin/users/:id`                | admin | 200     | Change role, disable, re-enable    | done   |
| POST   | `/admin/users/:id/password-reset` | admin | 202     | Mail the user a reset link         | done   |

The five public endpoints already described in Bruno keep their exact shapes, so
`Register.bru`, `Login.bru`, `Refresh.bru`, `Me.bru` and `Logout.bru` can have
the `planned` tag dropped one at a time as each ships, and their existing
assertions should pass unchanged.

---

## 5. Request and response shapes

These belong in `../libs/shared/api-types/src/lib/auth.ts` so the Angular services
and the Express handlers cannot drift, per the structure rule in `../CLAUDE.md`.

```ts
export type UserRole = 'user' | 'admin';

export interface AuthenticatedUser {
  id: string;
  email: string;
  displayName: string | null;
  role: UserRole;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
}

export interface RegisterRequest {
  email: string;
  password: string;
  displayName?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

/** Returned by login, refresh and invitation acceptance. */
export interface AuthTokenResponse {
  accessToken: string;
  /** Seconds until the access token expires. Lets the client refresh early. */
  expiresIn: number;
  user: AuthenticatedUser;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  token: string;
  newPassword: string;
}

export interface InvitationPreview {
  email: string;
  role: UserRole;
  invitedBy: string | null;
  expiresAt: string;
}

export interface AcceptInvitationRequest {
  password: string;
  displayName?: string;
}

export interface CreateInvitationRequest {
  email: string;
  /** Optional; defaults to `user`, the column default. */
  role?: UserRole;
}
```

`AuthTokenResponse` adds `expiresIn` and `user` on top of the `accessToken` that
Bruno's post-response script reads. Both are additive, so the existing script
keeps working.

### Validation rules (Zod, in `../apps/api/src/auth/auth.schemas.ts`)

| Field         | Rule                                                                    |
| ------------- | ----------------------------------------------------------------------- |
| `email`       | `z.email()`, max 254, trimmed then **lower-cased before insert**        |
| `password`    | min 12, max 128. Length only, no composition rules, per NIST SP 800-63B |
| `displayName` | max 120, trimmed, optional                                              |

Password maximum matters: Argon2id has no 72-byte limit like bcrypt, but an
unbounded password is a cheap denial-of-service vector because hashing cost
scales with input.

Email is the sole login identifier. There was a `username` column and a
`users_username_key` index until migration 0008; both are gone, and everything
that named a user by username now names them by address.

The email chain trims, then validates, then lower-cases, in that order.
Validating before the trim rejects `"tm@monkeyandriver.com "` over a trailing
space nobody can see in the input box, which pasting from a contact card and
iOS autocomplete both produce. Lower-casing last means the `users_email_key`
index on `lower(email)` and the stored value agree, so a lookup never has to
guess at case.

`loginSchema` is deliberately looser: its `email` is any non-empty string,
trimmed and lower-cased but not validated as an address. Running the full
`z.email()` there would answer a typo with a 422 before the credentials were
ever checked, which tells an attacker their guess was not even worth a
password verification. A malformed address now fails as a plain 401 alongside
every other bad credential.

---

## 6. Flows

### Login

```
POST /api/auth/login  { email, password }
```

1. Zod-validate the body.
2. Rate limit check (section 7). If tripped, record the attempt and return 429.
3. `SELECT * FROM users WHERE lower(email) = $1`, which uses
   `users_email_key`. The schema has already lower-cased `$1`.
4. Verify the password with Argon2id. **If no user was found, verify against a
   fixed dummy hash anyway**, so a missing account and a wrong password take the
   same amount of time and account existence does not leak through response
   latency.
5. If `disabled_at IS NOT NULL`, fail with the same generic message as a wrong
   password. A disabled user learning that their account exists but is disabled
   is fine; leaking it to an attacker guessing addresses is not.
6. Record the attempt in `auth_login_attempt` (success or failure, with
   `failure_reason`, `ip_address`, `user_agent`).
7. On success, inside one transaction: `UPDATE users SET last_login_at = now()`,
   insert a `refresh_tokens` row, sign both tokens.
8. Set the `sc_rt` cookie, return `200 { accessToken, expiresIn, user }`.

Every failure returns the identical body:

```json
{
  "error": {
    "code": "UNAUTHENTICATED",
    "message": "Invalid email or password",
    "requestId": "..."
  }
}
```

### Refresh with rotation and reuse detection

```
POST /api/auth/refresh    (no body, cookie only)
```

1. Read the `sc_rt` cookie. Absent means 401.
2. `jwtVerify` against `JWT_REFRESH_SECRET`, asserting `iss` and `aud`. A bad
   signature means 401 with no database read.
3. Open a transaction. `SELECT ... FROM refresh_tokens WHERE token_hash = $1 FOR
UPDATE`. The row lock is what stops two concurrent refreshes from both
   succeeding and each thinking it owns the chain.
4. Not found means 401.
5. **`revoked_at IS NOT NULL` means reuse.** Someone is presenting a token that
   was already rotated away, which means either a stolen token or a replay.
   Revoke every non-revoked `refresh_tokens` row for that `user_id`, write an
   `audit_log` entry, log at warn level, and return 401. The legitimate user is
   forced to log in again, which is the correct outcome when a token has
   demonstrably leaked.
6. `expires_at <= now()` means 401.
7. Re-read the user. Disabled means revoke the chain and 401.
8. Insert the replacement row, then
   `UPDATE refresh_tokens SET revoked_at = now(), replaced_by_id = $new WHERE id = $old`.
9. Commit, set the new cookie, return a fresh access token.

This is exactly what the `refresh_tokens` docblock already specifies; the design
adds only the row lock and the disabled-user re-check.

### Logout

```
POST /api/auth/logout    (cookie, optional)
```

Revoke the row behind the cookie, clear the cookie with the same attributes it
was set with (browsers ignore a clear whose `path` or `domain` differ), return 204. Idempotent: a missing or already-revoked cookie still returns 204, because
a client trying to log out should never be told it failed.

No bearer token is required, deliberately. Logout is most needed exactly when
the access token has already expired, and refusing it then would strand the
client signed in. `SameSite=Lax` plus POST-only already covers the CSRF angle.

Optional body flag `{ "allDevices": true }` revokes every refresh token for the
user, which is the "sign out everywhere" affordance.

### Registration

```
POST /api/auth/register  { email, password, displayName? }
```

Always creates `role: 'user'`. A `role` field in the body is ignored, not
rejected: silently dropping it is safer than echoing back that the field is
recognised.

Conflict handling used to be an enumeration trade-off worth hedging: with two
unique columns, one vague message covered both and told an attacker nothing.
With email as the only identifier the hedge is gone. A `409 CONFLICT` saying
"That email address is already in use" confirms the address is registered.

That is accepted rather than solved. Any response that lets an honest visitor
know to go and log in instead tells an attacker the same thing, and the
alternative, a fake 201 followed by a "someone tried to register with your
address" email, needs a `Mailer` that does not exist yet. The per-IP
registration limiter (five per hour, section 7) is what makes harvesting
expensive in the meantime. Revisit this when email verification lands.

The unique index `users_email_key` is the enforcement point, so catch the
Postgres `23505` rather than pre-checking, which would race.

### Invitation

Admin creates:

```
POST /api/admin/invitations  { email, role? }
```

Generate 32 random bytes, hex-encode as the raw token, store only
`sha256(rawToken)` in `user_invitation.token_hash`, set `expires_at` from
`INVITATION_TTL` (7 days), email the raw token as a link. The admin never sees
or handles the invitee's eventual password, which is the point of the table's
docblock.

`role` is optional and defaults to `user`. Section 2 says role escalation
is never self-service, and it still is not: only an admin reaches this route.
What changed is that an admin can also use it to set up an ordinary reader who
should not have to register themselves, which is the same mechanism with a
different word in the body.

Inviting an address that already has an outstanding invitation expires the
earlier one in the same transaction. Otherwise an address invited as an admin
and then re-invited as a user would keep a working link to the admin role
sitting in its inbox.

`GET /api/admin/invitations` lists what has not been accepted: the newest
invitation per address, none for an address that has an account, each
`pending`, `expired` or `revoked`. Resend rewrites the same row with a new
token hash and a full `INVITATION_TTL`, which kills the earlier link and
clears a revocation; it refuses a row a newer invitation has replaced. Revoke
stamps `revoked_at` on a pending invitation and keeps the row. Revoke was
planned as a `DELETE`; it is a `POST` because nothing is deleted.

Invitee previews, then accepts:

```
GET  /api/auth/invitations/:token
POST /api/auth/invitations/:token/accept  { password, displayName? }
```

Accept runs in one transaction: insert the `users` row with the role from the
invitation, set `email_verified_at = now()` (arriving via a link sent to that
address proves control of it), set `accepted_at` and `accepted_user_id` on the
invitation, then issue tokens so the invitee lands logged in. A second accept
finds `accepted_at` already set and returns 409.

### Email verification as a gate

The access token carries `ver` beside `role`, and `requireVerified` in
`middleware/require-auth.ts` reads that claim. Everything private sits behind
it: the whole `/admin` router, the whole `/profile` router, and the two
municipality tabs that have no public counterpart.

Two endpoints deliberately stay outside it. `GET /auth/me` is how a client
learns it needs to verify, and `POST /auth/verify-email/resend` is the only way
out of that state; gating either one would strand the visitor in a loop.
`POST /auth/refresh` stays open for the same reason: it grants no private
access on its own, and an unconfirmed visitor still needs a session to sit on
the verify screen.

`optionalAuth` reads an unverified token as no token. The routes that use it
(`/publications`, `/municipalities/:code/stats`) have a public shape by
design, so an unconfirmed account sees what an anonymous visitor sees, which
is a better answer than a 403 a public page has nothing to do with.

The claim rather than a `users` read, on the same trade as `role`: no round
trip per request, at the cost of a token signed before confirmation still
saying so until it expires. Redeeming a link is followed by a refresh on the
client, and refresh re-reads the row, so in practice the window closes as soon
as the visitor comes back from their inbox. A caller who verifies in a
different browser keeps a stale token in the original one for at most
`JWT_ACCESS_TTL`.

`EMAIL_NOT_VERIFIED` is its own `ApiErrorCode` rather than a plain `FORBIDDEN`,
so a client can send the visitor to the verify screen instead of showing them a
dead end. It is a 403, not a 401: the credentials are good, and re-authenticating
is exactly the wrong thing to try.

### User management

```
GET   /api/admin/users        ?role=&status=&search=&page=&pageSize=
GET   /api/admin/users/:id
PATCH /api/admin/users/:id    { role?, disabled? }
```

Admin only. The list is the same `{ items, meta }` page shape as every other
list in the API, newest first, and the single read and the PATCH answer with a
row from the same projection, so a client needs one parser rather than three.

There is no DELETE, and there should not be one. `users.disabled_at` exists so
that an account can be stopped without taking the `audit_log`,
`auth_login_attempt` and `contact_enquiry` rows that reference it away with it.
`disabled: false` is how a suspension is undone.

Three rules the PATCH enforces, all of them in `admin/users.service.ts`:

**Nobody changes their own role or disables themselves.** 403, with a message
saying to ask another admin. This is also what makes an admin-less system
unreachable: every change leaves its author's admin account exactly as it was,
so there is no sequence of calls that ends with nobody able to sign in. No
separate "last admin" count is needed, and one would be a lie anyway the moment
two admins acted at the same time.

**Both changes revoke every refresh token the user holds.** `requireAuth`
reads the row on every request (section 3), so a demotion or a suspension
already applies to the access token in that browser on its next call. Cutting
the refresh chain is what makes the account sign in again rather than carry on
in a session that began under different terms.

**The row is locked for the length of the change.** Two admins acting on one
account otherwise write over each other and both log an `audit_log` row
claiming theirs was the change that stuck.

### Password reset

```
POST /api/auth/forgot-password  { email }   -> always 202
```

Always 202, whether or not the address exists, and always after roughly the same
elapsed time. This is the one endpoint where leaking existence is unambiguously
bad and there is no usability cost to hiding it.

```
POST /api/auth/reset-password  { token, newPassword }  -> 204
```

Look up `sha256(token)` in `password_reset_token`, check `used_at IS NULL` and
`expires_at > now()`. In one transaction: update `users.password_hash`, set
`used_at`, and **revoke every refresh token for that user**. A password reset
that leaves old sessions alive defeats its own purpose when the reset was
prompted by a compromise.

As built, in `src/auth/password-reset.service.ts`: the 202 is sent before the
lookup runs, which is how "roughly the same elapsed time" is met; redeeming
one link spends every other outstanding one for the account; a suspended
account is sent nothing and its links are refused; and an unverified address
is stamped verified, the link having proved it.

```
POST /api/admin/users/:id/password-reset  -> 202
```

The admin half, added after this section was written. It mails the same link
to the account holder, so the admin never holds a credential for somebody
else's account, and changes nothing until the link is used. Not held to the
per-account throttle; a suspended account is a 409.

`POST /auth/change-password` does the same revocation, but keeps the current
session alive by issuing a fresh token pair, so a user changing their password
in settings is not bounced to the login screen.

---

## 7. Rate limiting

`auth_login_attempt` exists specifically to back this.

Database-backed rather than in-memory, for two reasons: the attempt log is
contractually required anyway, and a database counter stays correct when the API
runs as more than one container, which an in-process counter does not.

**What gets stored in `email_attempted`.** The submitted address, verbatim,
including addresses that match no account. Now that login takes an email the
column name and its contents agree, which they did not while login took a
username; the important half is unchanged, that rows are written for misses
too. That is what keeps per-identifier throttling working in precisely the
case credential stuffing exercises.

The alternative, resolving the submission to a user first and storing that
user's email, cannot count failures against addresses that do not exist, which
leaves credential stuffing throttled by IP alone. That is the weaker option.

| Scope                             | Key               | Threshold   | Window | Response                           |
| --------------------------------- | ----------------- | ----------- | ------ | ---------------------------------- |
| Login per identifier              | `email_attempted` | 5 failures  | 15 min | 429 until the window clears        |
| Login per IP                      | `ip_address`      | 20 failures | 15 min | 429                                |
| `/auth/forgot-password` per email | `email_attempted` | 3           | 60 min | 202 anyway, silently skip the send |
| `/auth/register` per IP           | `ip_address`      | 5           | 60 min | 429                                |

Login and registration share the table but must not share counters: a burst of
sign-ins from an office IP should not block a new registration there, and a
successful registration must not read as a successful login to the
failures-since-last-success window below. Migration
`0004_login_attempt_kind.sql` adds a `kind` column (`login` or `register`) so
each limiter sees only its own rows. The register limiter counts attempts, not
successes, and runs before the Argon2 hash, since the hash is the expensive
part the limit exists to protect.

```sql
SELECT count(*) FROM auth_login_attempt
WHERE email_attempted = $1
  AND was_successful = false
  AND attempted_at > now() - interval '15 minutes';
```

Both queries hit an existing index: `idx_login_attempt_email` and
`idx_login_attempt_ip` are each `(key, attempted_at DESC)`, which matches an
equality on the key plus a range on the timestamp exactly.

A successful login clears the effective count, since the counter only looks at
failures since the last success.

`forgot-password` returns 202 even when throttled, because a 429 there would
reintroduce exactly the enumeration leak the 202 exists to prevent.

**This needs a new error class.** `RATE_LIMITED` is already in
`API_ERROR_CODES`, but `http-error.ts` has no matching class:

```ts
export class TooManyRequestsError extends HttpError {
  constructor(message = 'Too many attempts. Please try again later.', retryAfterSeconds?: number) {
    super(429, 'RATE_LIMITED', message);
    this.retryAfterSeconds = retryAfterSeconds;
  }
  readonly retryAfterSeconds?: number;
}
```

The handler should also set a `Retry-After` header, which means a small addition
to `error-handler.ts`.

**Retention.** The schema comment says purge after 90 days. That needs a
scheduled job, along with a companion sweep for `refresh_tokens` where
`expires_at < now() - interval '30 days'` and expired `password_reset_token` and
`user_invitation` rows. One nightly job covering all four.

---

## 8. Middleware

```
apps/api/src/middleware/require-auth.ts
```

All three exports ship from that one file: `requireAuth`, `requireRole` and
`optionalAuth`. An earlier draft of this document split `requireRole` into
its own `require-role.ts`; it was never created, because the three share the
same bearer-token parsing and splitting them meant exporting a helper for no
gain.

`requireAuth` reads the `Authorization: Bearer` header, verifies against
`JWT_ACCESS_SECRET` asserting `iss` and `aud`, and attaches
`req.auth = { userId, role }`. No database read. A missing or malformed header,
a bad signature and an expired token all produce `UnauthenticatedError`, but
expiry should carry a distinguishable message so the Angular interceptor knows
to attempt a silent refresh rather than redirecting to login.

`requireRole(...roles)` runs after `requireAuth` and throws `ForbiddenError`.
The roles are strictly nested, so a rank map reads better than repeating
lists at every call site. There were three when this was written, with
`analyst` in the middle; `0011_two_user_roles` folded it into `user`. The rank
comparison is kept rather than simplified to an equality check, so restoring a
middle tier is a line here:

```ts
const RANK: Record<UserRole, number> = { user: 0, admin: 1 };
export const requireRole =
  (min: UserRole): RequestHandler =>
  (req, _res, next) => {
    if (!req.auth) throw new UnauthenticatedError();
    if (RANK[req.auth.role] < RANK[min]) throw new ForbiddenError();
    next();
  };
```

`optionalAuth` attaches `req.auth` when a valid token is present and does
nothing otherwise. Public score pages need this: the same endpoint serves
anonymous visitors and signed-in users, and only the second group gets their
saved municipalities annotated.

### Role matrix

| Capability                                  | user | admin |
| ------------------------------------------- | ---- | ----- |
| Read published scores and content           | yes  | yes   |
| Manage own profile and password             | yes  | yes   |
| Create and edit scores, run dataset imports | no   | yes   |
| Publish or unpublish a reporting period     | no   | yes   |
| Manage users, invitations, system settings  | no   | yes   |
| Edit content pages, respond to enquiries    | no   | yes   |

The middle column was `analyst`, which held yes on the import, content and
enquiry rows. Those moved to `admin` rather than down to `user`.

---

## 9. Error responses

Every response uses the existing `ApiErrorBody`. No new codes are needed.

| Situation                                         | Status | Code                |
| ------------------------------------------------- | ------ | ------------------- |
| Body fails Zod validation                         | 422    | `VALIDATION_FAILED` |
| Wrong credentials, disabled account, unknown user | 401    | `UNAUTHENTICATED`   |
| Missing, malformed or expired access token        | 401    | `UNAUTHENTICATED`   |
| Missing, unknown, expired or reused refresh token | 401    | `UNAUTHENTICATED`   |
| Authenticated but insufficient role               | 403    | `FORBIDDEN`         |
| Email address already has an account              | 409    | `CONFLICT`          |
| Invitation already accepted                       | 409    | `CONFLICT`          |
| Invitation or reset token unknown or expired      | 400    | `BAD_REQUEST`       |
| Rate limit tripped                                | 429    | `RATE_LIMITED`      |

---

## 10. File layout

Follows the existing convention: routers in `routes/`, one per feature, with the
logic underneath in a feature folder.

```
apps/api/src/
  routes/
    auth.route.ts               POST /auth/*
    admin-invitations.route.ts  /admin/invitations
    admin-users.route.ts        /admin/users
    index.ts                    router.use('/auth', authRouter) etc
  auth/
    auth.service.ts             register, login, logout, me
    tokens.service.ts           sign, verify, rotate, revoke
    password.ts                 Argon2id hash and verify, dummy hash constant
    invitations.service.ts      create, preview, accept, revoke
    password-reset.service.ts   request and consume
    login-attempts.ts           record and rate-limit queries
    auth.schemas.ts             Zod schemas for every body
  middleware/
    require-auth.ts             requireAuth, requireRole, optionalAuth
```

`routes/index.ts` already anticipates this in a comment:
`router.use('/auth', authRouter);`.

---

## 11. Angular side

`../CLAUDE.md` says the auth interceptor goes after `apiInterceptor`, which already
sets `withCredentials`. The auth interceptor:

1. Attaches the in-memory access token as a bearer header.
2. On a 401 whose message signals expiry, calls `POST /auth/refresh` once,
   queues concurrent requests behind that single refresh (so ten parallel calls
   do not fire ten rotations and trigger reuse detection against each other),
   and retries.
3. On a refresh failure, clears the in-memory token and routes to login.

Point 2 is the one that bites in practice. Without request queueing, parallel
401s each rotate the token and all but one then present a revoked token, which
the reuse detection correctly treats as theft and logs the user out everywhere.

The token lives in a signal in an `AuthStore` service, never in `localStorage`.
On a full page reload the token is gone, so the app boots by calling
`/auth/refresh` once: if the cookie is still valid the session resumes silently,
otherwise the user is anonymous.

---

## 12. Testing

| Layer                                      | Coverage                                                                                                                                                                                      |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit                                       | Argon2 hash and verify round trip; token sign and verify; rank comparison in `requireRole`; rate-limit window arithmetic                                                                      |
| Integration (supertest, per `createApp()`) | Full login to refresh to logout cycle; reuse detection revoking the chain; expired access token rejected; role gate returning 403; enumeration parity between unknown user and wrong password |
| Bruno                                      | Drop the `planned` tag per endpoint as it ships; the existing httpOnly and SameSite assertions in `Login.bru` should pass unmodified                                                          |

The reuse-detection test is the one worth writing first, because it is the only
part of this design where a subtle bug is silent: rotation that fails to revoke
looks perfectly healthy until someone actually steals a token.

`test-setup.ts` already pins env vars, so the JWT secrets are available in tests
without touching the local `.env`.

---

## 13. New dependencies

```
@node-rs/argon2   password hashing
jose              JWT sign and verify
```

Both are runtime dependencies. No new devDependencies. `cookie-parser` and
`zod` are already installed.

Pin the current major at install time rather than trusting a number written
here. For reference, `jose` already resolves to 6.2.8 in `../package-lock.json` as
a dev-only transitive, so major 6 is current; `@node-rs/argon2` does not appear
in the lockfile at all and its major should be checked against npm before the
first commit.

---

## 14. Open items

1. **`users.updated_at` has no trigger. Closed.** Migration
   `0005_users_updated_at.sql` adds `set_updated_at` to `users`, which
   `0003_triggers.sql` had deliberately skipped pending this decision. The
   manual `updatedAt: new Date()` in `auth.service.ts` is gone with it, so
   nothing sets that column by hand any more. `refresh_tokens` stays excluded:
   its rows are written once and then only revoked, so it has no `updated_at`.
2. **Email delivery is unspecified. Partly closed.** The `Mailer` interface
   this called for now exists at `apps/api/src/mail/mailer.ts`, with a
   `LoggingMailer` that writes the message to the log in development and test
   and an `UnconfiguredMailer` that throws anywhere else rather than dropping
   mail silently. Email verification is wired through it end to end. A
   provider is still unchosen, and invitations and password reset still have
   no routes.
3. **`email_verified_at` gates the private area. Closed, in two goes.**
   Registration mints a row in `email_verification_token` (migration 0009, the
   fourth token table this anticipated) and mails a link; `POST
/auth/verify-email` redeems it and `POST /auth/verify-email/resend` sends
   another, capped at three an hour per user. On the web side `verifiedGuard`
   sits after `authGuard` on `/dashboard`, so a self-registered account reaches
   the verify screen rather than the dashboard until it confirms.

   That was first marked closed while the API itself still enforced nothing.
   `verifiedGuard` is a redirect inside the visitor's own browser, and
   registration answers with a working access token and refresh cookie, so
   anything calling the API directly reached every authenticated endpoint
   unconfirmed and could renew that session indefinitely through
   `POST /auth/refresh`. The gate is now in the API as well; see section 9.

   Redeeming is deliberately unauthenticated: the link is opened from a mail
   client, routinely a different browser with no session in it. The token is
   32 random bytes rather than a JWT, because it stands for one row and there
   is nothing to carry, and a token that travels through mail servers and
   proxy logs should not also be a readable statement about its owner.

4. **Access token staleness on role change** is bounded at 15 minutes by design
   (section 3). Worth confirming that is acceptable to the client rather than
   discovering it during UAT.
5. **`auth_login_attempt.email_attempted` holds email addresses. Closed.**
   Login took a username when this was written, which made the column name a
   lie. Migration `0008_users_email_login.sql` removed `users.username` and
   made email the sole identifier, so the column now holds what it says it
   does and the proposed rename to `identifier_attempted` is unnecessary.
6. **Cookie `SameSite` is assumed, not confirmed** (section 3). It depends on
   whether the API and web app end up on the same registrable domain, which is
   a deployment decision nobody has recorded yet.

---

## 15. Found during implementation

Two things this design did not anticipate, both now handled in the code and
both worth knowing before touching that code again.

**`jose` v6 is ESM only, and `../apps/api` builds to CommonJS.** A static import
fails to compile with TS1479. Switching the whole app to ESM output would
touch the Docker image and the migration asset path, so the module is loaded
through a memoised dynamic `import()` in `../apps/api/src/auth/jose.ts` instead.
esbuild leaves `import()` intact in CJS output and Node resolves it at
runtime, verified end to end.

**Throwing inside `db.transaction` rolls back reuse detection.** The first
implementation revoked the token chain, wrote the `audit_log` row, then threw
`UnauthenticatedError` to produce the 401. The throw triggered a ROLLBACK and
silently undid both writes, so a detected theft revoked nothing. Rotation now
returns a discriminated outcome and the caller throws after the transaction
commits. The integration test that caught this is
`detects reuse and revokes the whole chain`; a unit test with a mocked
database would not have.

A third, smaller one: Drizzle wraps driver errors in `DrizzleQueryError`, so a
Postgres error code is at `error.cause.code`, not `error.code`. Checking the
wrong level made duplicate registration return 500 instead of 409.
`isUniqueViolation` in `../apps/api/src/db/errors.ts` walks the cause chain.

A fourth, found while auditing the build against this document: the first
implementation shipped without the register limit, and its failure counter
ignored successes, so four old failures plus one new one could lock out a user
who had signed in correctly in between. Both are fixed; the fix needed the
`kind` column described in section 7, because with login and registration
sharing one table there was no honest way to count them separately.

## 16. Implementation order

1. `TooManyRequestsError` plus the `Retry-After` header in `error-handler.ts`.
2. `../libs/shared/api-types/src/lib/auth.ts` and its barrel export.
3. `password.ts` and `tokens.service.ts` with unit tests.
4. `requireAuth`, `requireRole`, `optionalAuth`.
5. `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/me`. Drop four
   `planned` tags.
6. `/auth/register` plus registration rate limiting. Drop the fifth tag.
7. `login-attempts.ts` and the login rate limits.
8. Invitations, admin and public halves.
9. Password reset and change.
10. The nightly purge job.

Steps 1 to 7 are done. Steps 8 to 10 (invitations, password reset,
change-password, the purge job) remain, and all three need a `Mailer`.

Steps 1 to 5 were the critical path: once they land, every other route in the
system can be protected, and the remaining auth work proceeds in parallel with
feature development rather than blocking it.
