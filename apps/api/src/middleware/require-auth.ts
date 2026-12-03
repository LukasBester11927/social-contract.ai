import type { UserRole } from '@social-contracts/shared/api-types';
import type { RequestHandler } from 'express';
import { currentAccount } from '../auth/current-account';
import { verifyAccessToken } from '../auth/tokens.service';
import {
  AccountDisabledError,
  EmailNotVerifiedError,
  ForbiddenError,
  UnauthenticatedError,
} from '../errors/http-error';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Set by `requireAuth` and `optionalAuth`. Absent when anonymous. */
      auth?: { userId: string; role: UserRole; verified: boolean };
    }
  }
}

/**
 * Pull a bearer token out of an Authorization header.
 *
 * @param header The raw header value, or undefined when the request has none.
 * @returns The token, or undefined for a missing header, a scheme other than
 *   Bearer, or a Bearer with nothing after it.
 */
function bearerToken(header: string | undefined): string | undefined {
  if (!header) {
    return undefined;
  }

  const [scheme, value] = header.split(' ');

  return scheme?.toLowerCase() === 'bearer' && value ? value : undefined;
}

/**
 * Require a valid access token for an account that is still active.
 *
 * `req.auth.role` and `req.auth.verified` come from the `users` row, not from
 * the token's claims, so a suspension, a role change or a confirmed address
 * takes effect on the next request. See `currentAccount` for why.
 *
 * This says who the caller is, not what they may do. Pair it with
 * `requireVerified` on anything private: an account is signed in from the
 * moment it registers, long before anybody has proved they own the address.
 *
 * Passes `UnauthenticatedError` for a missing, bad or expired token and for an
 * account that no longer exists, and `AccountDisabledError` for a suspended
 * one.
 */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  const token = bearerToken(req.get('authorization'));

  if (!token) {
    next(new UnauthenticatedError());
    return;
  }

  try {
    const claims = await verifyAccessToken(token);
    const account = await currentAccount(claims.sub);

    if (!account) {
      next(new UnauthenticatedError());
      return;
    }

    if (account.disabledAt !== null) {
      next(new AccountDisabledError());
      return;
    }

    req.auth = {
      userId: claims.sub,
      role: account.role,
      verified: account.emailVerifiedAt !== null,
    };
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Attach `req.auth` when a valid token is present, and carry on when it is
 * not. Public endpoints that show extra detail to signed-in visitors use this
 * so one route can serve both audiences.
 *
 * An unverified account counts as no token here, rather than as a caller who
 * is merely refused the extras, and so does a suspended one. These routes have
 * a public shape by design, so either sees the same page an anonymous visitor
 * does, which is the answer that needs no error handling at the other end.
 *
 * Reads the row as `requireAuth` does. A database failure is passed on rather
 * than swallowed with a bad token: quietly serving the anonymous page would
 * hide an outage behind what looks like a signed-out visitor.
 */
export const optionalAuth: RequestHandler = async (req, _res, next) => {
  const token = bearerToken(req.get('authorization'));

  if (!token) {
    next();
    return;
  }

  let userId: string;

  try {
    userId = (await verifyAccessToken(token)).sub;
  } catch {
    // A bad token on an optional route is the same as no token.
    next();
    return;
  }

  try {
    const account = await currentAccount(userId);

    if (account && account.disabledAt === null && account.emailVerifiedAt !== null) {
      req.auth = { userId, role: account.role, verified: true };
    }

    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Require a confirmed email address.
 *
 * Registration issues a working token before anybody has clicked anything, so
 * without this every authenticated endpoint is reachable by an address nobody
 * has proved they own, and `POST /auth/refresh` renews that session
 * indefinitely. The web app's `verifiedGuard` is a redirect in the visitor's
 * own browser and stops nothing that talks to the API directly.
 *
 * Reads `req.auth.verified`, which `requireAuth` took from the `users` row,
 * so a confirmed address passes on the very next request. The client still
 * refreshes after `POST /auth/verify-email`, for its own copy of the user.
 *
 * Mount after `requireAuth`, which is what populates `req.auth`. Two things
 * must stay outside it: `GET /auth/me`, which is how a client learns it needs
 * to verify, and `POST /auth/verify-email/resend`, which is the way out.
 */
export const requireVerified: RequestHandler = (req, _res, next) => {
  if (!req.auth) {
    next(new UnauthenticatedError());
    return;
  }

  if (!req.auth.verified) {
    next(new EmailNotVerifiedError());
    return;
  }

  next();
};

/**
 * The privilege order the roles nest in. Higher rank includes every
 * capability below it.
 */
const RANK: Record<UserRole, number> = {
  user: 0,
  admin: 1,
};

/**
 * Gate a route by minimum role.
 *
 * The roles are strictly nested, so compare rank rather than repeating role
 * lists at every call site. Mount after `requireAuth`, which is what
 * populates `req.auth`.
 *
 * There are only two roles, so every call today passes `'admin'` and this
 * reads like an `isAdmin` check. It is kept as a rank comparison because a
 * third role in the middle, which is what `analyst` was, then costs one line
 * here instead of a rewrite of every call site.
 *
 * @param minimum The least-privileged role allowed through.
 * @returns Middleware that passes `UnauthenticatedError` to `next` when no
 *   verified token is present, `ForbiddenError` when the role is too low,
 *   and otherwise continues.
 */
export function requireRole(minimum: UserRole): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) {
      next(new UnauthenticatedError());
      return;
    }

    if (RANK[req.auth.role] < RANK[minimum]) {
      next(new ForbiddenError());
      return;
    }

    next();
  };
}
