import type { UserRole } from '@social-contracts/shared/api-types';
import { eq } from 'drizzle-orm';
import { db } from '../db/client';
import { users } from '../db/schema/users';

/** What `requireAuth` needs to know about the caller, read fresh each time. */
export interface CurrentAccount {
  role: UserRole;
  emailVerifiedAt: Date | null;
  disabledAt: Date | null;
}

/**
 * The account behind a verified token, as it stands right now.
 *
 * Read on every authenticated request: the token proves who is calling, and
 * this row decides whether they still may and as what. This used to be
 * signature-only, trusting the `role` and `ver` claims until the token
 * expired, and that left a suspended account working for up to
 * `JWT_ACCESS_TTL` after the admin pressed Suspend, and a demoted admin on the
 * admin routes for as long. Revoking the refresh tokens only stopped the
 * session being renewed. A primary-key read per request is the price of the
 * change applying at once.
 *
 * Its own module, rather than a helper inside the middleware, so the route
 * specs that stub every service and sign tokens for users who are not in any
 * database can stub this too.
 *
 * @returns Undefined when the account no longer exists.
 */
export async function currentAccount(
  userId: string,
): Promise<CurrentAccount | undefined> {
  const [row] = await db
    .select({
      role: users.role,
      emailVerifiedAt: users.emailVerifiedAt,
      disabledAt: users.disabledAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  return row;
}
