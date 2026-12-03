import type {
  AuthTokenResponse,
  InvitationPreview,
} from '@social-contracts/shared/api-types';
import { Router } from 'express';
import {
  acceptInvitationSchema,
  forgotPasswordSchema,
  invitationTokenSchema,
  loginSchema,
  logoutSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '../auth/auth.schemas';
import * as authService from '../auth/auth.service';
import {
  confirmEmail,
  resendVerificationLink,
} from '../auth/email-verification.service';
import {
  clearRefreshCookie,
  readRefreshCookie,
  setRefreshCookie,
} from '../auth/cookie';
import { acceptInvitation, previewInvitation } from '../auth/invitation.service';
import { requestPasswordReset, resetPassword } from '../auth/password-reset.service';
import {
  revokeRefreshToken,
  rotateRefreshToken,
  type RequestContext,
} from '../auth/tokens.service';
import { HttpError, UnauthenticatedError } from '../errors/http-error';
import { requireAllowedOrigin } from '../middleware/require-allowed-origin';
import { requireAuth } from '../middleware/require-auth';
import { requireCaptcha } from '../middleware/require-captcha';

/**
 * Collect the request metadata the services record: the client IP and the
 * user agent. `req.ip` respects the `trust proxy` setting in `app.ts`, so
 * behind the load balancer this is the original client address, not the
 * balancer's.
 *
 * @param req The incoming request; typed structurally so tests can pass a stub.
 * @returns The context object every service call threads through.
 */
function context(req: {
  ip?: string;
  get(name: string): string | undefined;
}): RequestContext {
  return { ip: req.ip, userAgent: req.get('user-agent') };
}

/**
 * Express 5 forwards rejected async handlers to the error middleware on its
 * own, so nothing here needs try/catch.
 */
export const authRouter: Router = Router();

// On the whole router rather than the four routes the refresh cookie reaches
// (login, refresh, logout, accepting an invitation), so a route added here
// later is covered without anybody having to remember.
authRouter.use(requireAllowedOrigin);

// Self-service registration is switched off. An account now starts either
// with an admin's invitation (`POST /admin/invitations`, redeemed below) or
// not at all, so nothing should be able to create one by posting an address
// and a password.
//
// Commented out rather than deleted: `authService.register` and everything
// under it are untouched and still covered by their own tests, and this block
// plus the `/register` route in `apps/web/src/app/app.routes.ts` are the two
// lines that put the door back. Restoring one without the other gives a form
// with no endpoint, or an endpoint with no form.
//
// authRouter.post('/register', async (req, res) => {
//   const input = registerSchema.parse(req.body);
//   const result = await authService.register(input, context(req));
//
//   setRefreshCookie(res, result.refresh.raw);
//
//   // After the account exists, and never allowed to undo it. A provider
//   // outage must not turn a successful registration into a 500 the visitor
//   // reads as "try again", because trying again hits the 409 for an address
//   // that now has an account. They get the verify screen and its Resend
//   // button instead.
//   try {
//     await sendVerificationLink(result.user, context(req));
//   } catch (error) {
//     req.log.error({ err: error, userId: result.user.id }, 'Verification mail failed');
//   }
//
//   const body: AuthTokenResponse = {
//     accessToken: result.accessToken,
//     expiresIn: result.expiresIn,
//     user: result.user,
//   };
//
//   res.status(201).json(body);
// });

/**
 * Redeem a verification link. Deliberately unauthenticated: the link is
 * opened from a mail client, which is routinely a different browser from the
 * one that registered, with no session in it.
 */
authRouter.post('/verify-email', async (req, res) => {
  const { token } = verifyEmailSchema.parse(req.body);

  await confirmEmail(token);

  res.status(200).json({ verified: true });
});

/**
 * Ask for another link.
 *
 * Always 202, including for an address that is already verified. The caller is
 * authenticated so this leaks nothing about other people, but answering
 * differently would still turn the button into a state oracle for anyone
 * holding a stolen access token.
 */
authRouter.post('/verify-email/resend', requireAuth, async (req, res) => {
  if (!req.auth) {
    throw new UnauthenticatedError();
  }

  try {
    await resendVerificationLink(req.auth.userId, context(req));
  } catch (error) {
    // Anything thrown deliberately is meant for the caller, the rate limit
    // above all. A provider failure is ours to deal with, not theirs.
    if (error instanceof HttpError) {
      throw error;
    }

    req.log.error({ err: error, userId: req.auth.userId }, 'Verification mail failed');
  }

  res.status(202).send();
});

/**
 * Show what an invitation is for before asking the visitor to commit to it.
 *
 * Unauthenticated, like the verification link and for the same reason: the
 * link is opened out of a mail client by somebody who has no account yet.
 */
authRouter.get('/invitations/:token', async (req, res) => {
  const { token } = invitationTokenSchema.parse(req.params);
  const body: InvitationPreview = await previewInvitation(token);

  res.set('Cache-Control', 'no-store');
  res.status(200).json(body);
});

/**
 * Redeem an invitation: the invitee sets their password and the account comes
 * into being.
 *
 * Answers exactly as register does, cookie included, so the invitee lands
 * signed in and goes straight to the onboarding form rather than being handed
 * back to the login screen holding a password they typed ten seconds ago.
 */
authRouter.post('/invitations/:token/accept', async (req, res) => {
  const { token } = invitationTokenSchema.parse(req.params);
  const input = acceptInvitationSchema.parse(req.body);
  const result = await acceptInvitation(token, input, context(req));

  setRefreshCookie(res, result.refresh.raw);

  const body: AuthTokenResponse = {
    accessToken: result.accessToken,
    expiresIn: result.expiresIn,
    user: result.user,
  };

  res.status(201).json(body);
});

/**
 * The "Forgot password" form: `{ email }` in, 202 out, always.
 *
 * The answer goes before the work does. Whether the address has an account
 * decides whether a row is written and a message relayed, and both take long
 * enough to time from outside; replying first means every caller waits the
 * same length of time, which is as much as an anonymous caller is owed. The
 * cost is that a failed send can only be logged, and that is the right place
 * for it anyway: telling the caller would tell them the address exists.
 *
 * `requireCaptcha` runs first, because the form is open to anybody and every
 * pass through it can put a message in somebody's inbox. A failed captcha is
 * a 400 rather than the usual 202, which gives nothing away: it is decided
 * before the address is looked at.
 */
authRouter.post('/forgot-password', requireCaptcha, async (req, res) => {
  const { email } = forgotPasswordSchema.parse(req.body);

  res.status(202).send();

  try {
    await requestPasswordReset(email, context(req));
  } catch (error) {
    req.log.error({ err: error }, 'Password reset request failed');
  }
});

/**
 * Redeem a reset link: `{ token, newPassword }` in, 204 out.
 *
 * Unauthenticated, like the other links: it is opened out of a mail client,
 * often in a browser with no session, and somebody who has forgotten their
 * password has no way to make one. It signs nobody in, and every session the
 * account had is revoked, so the web app sends the visitor to the login form.
 */
authRouter.post('/reset-password', async (req, res) => {
  const { token, newPassword } = resetPasswordSchema.parse(req.body);

  await resetPassword(token, newPassword, context(req));

  res.status(204).send();
});

authRouter.post('/login', async (req, res) => {
  const input = loginSchema.parse(req.body);
  const result = await authService.login(input, context(req));

  setRefreshCookie(res, result.refresh.raw, input.rememberMe);

  const body: AuthTokenResponse = {
    accessToken: result.accessToken,
    expiresIn: result.expiresIn,
    user: result.user,
  };

  res.status(200).json(body);
});

authRouter.post('/refresh', async (req, res) => {
  const raw = readRefreshCookie(req.cookies);

  if (!raw) {
    throw new UnauthenticatedError('Missing refresh token');
  }

  const result = await rotateRefreshToken(raw, context(req));
  const user = await authService.findAuthenticatedUser(result.user.id);

  // `result.persistent` came out of the presented token's `per` claim, so a
  // visitor who cleared "Stay logged in" keeps a session cookie across every
  // rotation rather than being silently upgraded to a 30-day one.
  setRefreshCookie(res, result.refresh.raw, result.persistent);

  const body: AuthTokenResponse = {
    accessToken: result.accessToken,
    expiresIn: result.expiresIn,
    user,
  };

  res.status(200).json(body);
});

/**
 * Idempotent by design: an absent or already-revoked cookie still returns 204.
 * A client trying to log out should never be told that it failed.
 */
authRouter.post('/logout', async (req, res) => {
  const { allDevices } = logoutSchema.parse(req.body ?? {});

  await revokeRefreshToken(readRefreshCookie(req.cookies), { allDevices });
  clearRefreshCookie(res);

  res.status(204).send();
});

authRouter.get('/me', requireAuth, async (req, res) => {
  // requireAuth guarantees req.auth, but the type stays optional for the
  // routes that use optionalAuth.
  if (!req.auth) {
    throw new UnauthenticatedError();
  }

  res.status(200).json(await authService.findAuthenticatedUser(req.auth.userId));
});
