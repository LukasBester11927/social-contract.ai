import type { Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserRole } from '@social-contracts/shared/api-types';
import { signAccessToken } from '../auth/tokens.service';
import {
  AccountDisabledError,
  EmailNotVerifiedError,
  ForbiddenError,
  UnauthenticatedError,
} from '../errors/http-error';
import {
  optionalAuth,
  requireAuth,
  requireRole,
  requireVerified,
} from './require-auth';

/**
 * What the stubbed `currentAccount` answers: the row as it stands now.
 * `vi.mock` is hoisted above the imports, so the middleware gets the stub.
 */
const account = vi.hoisted(() => ({
  current: undefined as
    | { role: UserRole; emailVerifiedAt: Date | null; disabledAt: Date | null }
    | undefined,
}));
vi.mock('../auth/current-account', () => ({
  currentAccount: async () => account.current,
}));

function run(role: string | undefined, minimum: UserRole) {
  const req = (role ? { auth: { userId: 'u1', role, verified: true } } : {}) as Request;
  const next = vi.fn();
  requireRole(minimum)(req, {} as Response, next);
  return next.mock.calls[0]?.[0];
}

describe('requireRole', () => {
  it('admits a role that outranks the minimum', () => {
    expect(run('admin', 'user')).toBeUndefined();
  });

  it('admits an exact match', () => {
    expect(run('user', 'user')).toBeUndefined();
    expect(run('admin', 'admin')).toBeUndefined();
  });

  it('rejects a role below the minimum with 403, not 401', () => {
    const error = run('user', 'admin');
    expect(error).toBeInstanceOf(ForbiddenError);
    expect((error as ForbiddenError).status).toBe(403);
  });

  it('rejects an anonymous request with 401, not 403', () => {
    // The distinction matters to the client: 401 means "sign in", 403 means
    // "signing in again will not help".
    const error = run(undefined, 'user');
    expect(error).toBeInstanceOf(UnauthenticatedError);
    expect((error as UnauthenticatedError).status).toBe(401);
  });
});

function runVerified(auth: Record<string, unknown> | undefined) {
  const req = (auth ? { auth } : {}) as Request;
  const next = vi.fn();
  requireVerified(req, {} as Response, next);
  return next.mock.calls[0]?.[0];
}

describe('requireVerified', () => {
  it('admits a confirmed address', () => {
    expect(runVerified({ userId: 'u1', role: 'user', verified: true })).toBeUndefined();
  });

  it('rejects a signed-in caller whose address is unconfirmed', () => {
    // 403 rather than 401: the credentials are fine and signing in again
    // changes nothing. The code is what tells the client to go and verify.
    const error = runVerified({ userId: 'u1', role: 'user', verified: false });

    expect(error).toBeInstanceOf(EmailNotVerifiedError);
    expect((error as EmailNotVerifiedError).status).toBe(403);
    expect((error as EmailNotVerifiedError).code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('will not admit a role that outranks its way past verification', () => {
    // An admin who has never confirmed their address is still unconfirmed.
    const error = runVerified({ userId: 'u1', role: 'admin', verified: false });

    expect(error).toBeInstanceOf(EmailNotVerifiedError);
  });

  it('rejects an anonymous request with 401', () => {
    const error = runVerified(undefined);

    expect(error).toBeInstanceOf(UnauthenticatedError);
  });
});

/**
 * A token signed from one picture of the account, checked against whatever
 * `account.current` says the row holds now. The two differing is the point:
 * the token goes stale, the row does not.
 */
async function tokenFor(
  claims: { role: UserRole; emailVerifiedAt: Date | null } = {
    role: 'user',
    emailVerifiedAt: new Date(),
  },
): Promise<string> {
  return signAccessToken({ id: '11111111-1111-1111-1111-111111111111', ...claims });
}

const ACTIVE = { role: 'user' as const, emailVerifiedAt: new Date(), disabledAt: null };

beforeEach(() => {
  account.current = ACTIVE;
});

describe('requireAuth', () => {
  async function run(token: string) {
    const req = { get: () => `Bearer ${token}` } as unknown as Request;
    const next = vi.fn();
    await requireAuth(req, {} as Response, next);

    return { auth: req.auth, error: next.mock.calls[0]?.[0] };
  }

  it('admits an active account', async () => {
    const { auth, error } = await run(await tokenFor());

    expect(error).toBeUndefined();
    expect(auth).toMatchObject({ role: 'user', verified: true });
  });

  it('refuses a suspended account whose token has not expired', async () => {
    account.current = { ...ACTIVE, disabledAt: new Date() };

    const { auth, error } = await run(await tokenFor());

    expect(error).toBeInstanceOf(AccountDisabledError);
    expect((error as AccountDisabledError).status).toBe(401);
    expect(auth).toBeUndefined();
  });

  it('refuses a token for an account that no longer exists', async () => {
    account.current = undefined;

    const { error } = await run(await tokenFor());

    expect(error).toBeInstanceOf(UnauthenticatedError);
  });

  it('believes the row over the role the token was signed with', async () => {
    // An admin demoted since the token was signed is a user from now on.
    const { auth } = await run(
      await tokenFor({ role: 'admin', emailVerifiedAt: new Date() }),
    );

    expect(auth?.role).toBe('user');
  });

  it('counts an address confirmed since the token was signed', async () => {
    const { auth } = await run(await tokenFor({ role: 'user', emailVerifiedAt: null }));

    expect(auth?.verified).toBe(true);
  });
});

describe('optionalAuth', () => {
  async function run() {
    const token = await tokenFor();
    const req = { get: () => `Bearer ${token}` } as unknown as Request;
    const next = vi.fn();
    await optionalAuth(req, {} as Response, next);

    return { auth: req.auth, error: next.mock.calls[0]?.[0] };
  }

  it('attaches a confirmed caller, so they get the signed-in view', async () => {
    expect((await run()).auth).toMatchObject({ verified: true });
  });

  it('treats an unconfirmed caller as anonymous rather than erroring', async () => {
    // These routes have a public shape by design. Serving it is a better
    // answer than a 403 the page has nothing to do with, and it keeps an
    // unconfirmed account from seeing the private half.
    account.current = { ...ACTIVE, emailVerifiedAt: null };

    const { auth, error } = await run();

    expect(auth).toBeUndefined();
    expect(error).toBeUndefined();
  });

  it('treats a suspended caller as anonymous too', async () => {
    account.current = { ...ACTIVE, disabledAt: new Date() };

    const { auth, error } = await run();

    expect(auth).toBeUndefined();
    expect(error).toBeUndefined();
  });
});
