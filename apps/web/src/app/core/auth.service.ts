import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type {
  AcceptInvitationRequest,
  AuthTokenResponse,
  AuthenticatedUser,
  ForgotPasswordRequest,
  InvitationPreview,
  LoginRequest,
  RegisterRequest,
  UserRole,
} from '@social-contracts/shared/api-types';
import { firstValueFrom } from 'rxjs';

/**
 * Where the session stands.
 *
 * `unknown` means nobody has asked yet. It is not the same as `anonymous`:
 * a visitor arriving with a valid refresh cookie is signed in and does not
 * know it until `restore` has run, and a guard that treats the two alike
 * bounces them to the login screen on every hard refresh.
 */
export type SessionStatus = 'unknown' | 'authenticated' | 'anonymous';

/**
 * Why the app ended a session the visitor did not end themselves, carried to
 * the login screen as `?reason=` so it can say so.
 *
 * `suspended` is the API's `ACCOUNT_DISABLED`. `expired` is everything else
 * that makes a refresh fail mid-session: the 30 days ran out, another tab
 * signed out, or an admin's change revoked the refresh tokens.
 */
export type SessionEndReason = 'suspended' | 'expired';

/**
 * Name of the cross-tab lock held while refreshing. Same-origin and
 * process-wide, so every tab of this app contends for the same one.
 */
const REFRESH_LOCK = 'sc-auth-refresh';

/**
 * The session: the access token, who it belongs to, and the four calls that
 * change it.
 *
 * The access token lives in a signal and nowhere else. Not `localStorage`, not
 * `sessionStorage`: both are readable by any script running on this origin, so
 * a single injected script walks off with a bearer token that stays valid for
 * its full fifteen minutes, on every tab, after the page that leaked it is
 * gone. Holding it in memory costs a refresh call per tab load, which is what
 * `restore` is, and buys a token that cannot outlive the document. The refresh
 * token is never here at all: it is in an HttpOnly cookie the browser attaches
 * to `/api/auth` and JavaScript cannot read.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  private readonly accessToken = signal<string | null>(null);
  private readonly currentUser = signal<AuthenticatedUser | null>(null);
  private readonly sessionStatus = signal<SessionStatus>('unknown');

  /**
   * The in-flight refresh, shared by every caller until it settles.
   *
   * This is not an optimisation, it is a correctness requirement. Refresh
   * rotates: the presented token is revoked and a successor issued. The API
   * treats a second presentation of an already-revoked token as theft and
   * revokes the user's entire chain (`rotateRefreshToken` in
   * `apps/api/src/auth/tokens.service.ts`). So three requests that all 401 at
   * once and all call refresh would sign the user out of everything. They wait
   * on one promise instead.
   *
   * This covers one tab. The cross-tab half is `REFRESH_LOCK`; see
   * `withRefreshLock`.
   */
  private pendingRefresh: Promise<boolean> | null = null;

  /**
   * What the guards have been told about this page load, memoised so a second
   * activation is free.
   *
   * Only three things write it, and between them they are the session: `adopt`
   * on the way in, `clear` on the way out, and `ensureRestored` for the first
   * guard that asks. It has to move with the signals or the two disagree, and
   * the guards read this one.
   */
  private restored: Promise<boolean> | null = null;

  readonly user = this.currentUser.asReadonly();
  readonly status = this.sessionStatus.asReadonly();
  readonly isAuthenticated = computed(() => this.sessionStatus() === 'authenticated');

  /**
   * Whether the signed-in account has confirmed its address.
   *
   * False for a signed-out visitor too, so a caller must not read this as
   * "signed in but unverified" without checking `isAuthenticated` as well.
   * `verifiedGuard` runs after `authGuard` for exactly that reason.
   */
  readonly isVerified = computed(() => this.currentUser()?.emailVerifiedAt != null);

  /**
   * Whether the account is past the profiling form: it has filled it in, or
   * it is an admin, who is never asked to.
   *
   * The form surveys the people the dashboards are for, and an admin is there
   * to run the site. Without the exemption the bootstrap admin's first visit
   * to a freshly created deployment was a questionnaire. The rule is here
   * rather than in `onboardedGuard` because `privateShellGuard` and
   * `guestGuard` read this too, and they have to stay exact inverses: exempt
   * an admin in one guard only and the shell declines them while the public
   * site sends them back to it.
   *
   * Read off the session payload rather than fetched, so the guards decide
   * without a round trip. Same caveat as `isVerified`: false for a signed-out
   * visitor too. A demoted admin with no profile is asked for one at the next
   * navigation after their session picks up the new role.
   */
  readonly isOnboarded = computed(() => {
    const user = this.currentUser();

    return user?.onboardingCompletedAt != null || user?.role === 'admin';
  });

  /**
   * The signed-in account's role, or null for a signed-out visitor.
   *
   * Read off the session payload, so it is only as fresh as the access token:
   * an admin who demotes someone keeps seeing the old role in that person's
   * browser until their next refresh. The API is the authority on every call
   * that matters, and `PATCH /admin/users/:id` revokes their refresh tokens
   * precisely so the gap is short.
   */
  readonly role = computed<UserRole | null>(() => this.currentUser()?.role ?? null);

  /**
   * Whether the signed-in account is an admin.
   *
   * For showing and hiding admin affordances, nothing more. Every `/admin`
   * endpoint checks the role server side from the `role` claim, so hiding a
   * link here removes a dead end rather than a permission. False for a
   * signed-out visitor, same caveat as `isVerified`.
   */
  readonly isAdmin = computed(() => this.role() === 'admin');

  /** The bearer token, for the auth interceptor. Null when signed out. */
  token(): string | null {
    return this.accessToken();
  }

  /**
   * Work out whether the visitor already has a session, once per page load.
   *
   * Called by the route guard rather than at bootstrap. Blocking startup on a
   * network round trip would delay first paint on the marketing pages, which
   * every anonymous visitor sees and none of which care who is asking. The
   * cost is paid by the first private route instead.
   *
   * @returns True when a session was recovered or was already live.
   */
  ensureRestored(): Promise<boolean> {
    this.restored ??= this.refresh();
    return this.restored;
  }

  /**
   * Exchange the refresh cookie for a new access token.
   *
   * @returns True on success. A failure is not an error to report: an
   *   anonymous visitor has no cookie, and a 401 here is the ordinary answer.
   *   The session is cleared either way.
   */
  refresh(): Promise<boolean> {
    this.pendingRefresh ??= this.withRefreshLock(() => this.requestRefresh()).finally(
      () => {
        this.pendingRefresh = null;
      },
    );

    return this.pendingRefresh;
  }

  /**
   * Serialise refreshes across every tab on this origin.
   *
   * The in-tab promise above is not enough. Each tab has its own heap, so each
   * holds its own access token and each refreshes for itself; two tabs
   * restoring at the same moment present the same cookie, and the second one
   * is reuse as far as the API is concerned. It revokes the whole chain, which
   * signs the user out of both tabs, including the one whose refresh had just
   * succeeded.
   *
   * Holding the lock around the request rather than merely around the decision
   * is what fixes it: by the time the second tab runs, the first has already
   * had its `Set-Cookie` applied, so the second rotates the successor
   * legitimately instead of replaying its predecessor.
   *
   * @param work The refresh request to run exclusively.
   * @returns Whatever `work` returned. Falls straight through where Web Locks
   *   are unavailable, which is the test DOM and any insecure context; there
   *   the in-tab promise is the only guard, as it was before.
   */
  private withRefreshLock<T>(work: () => Promise<T>): Promise<T> {
    if (typeof navigator === 'undefined' || !navigator.locks) {
      return work();
    }

    return navigator.locks.request(REFRESH_LOCK, work);
  }

  private async requestRefresh(): Promise<boolean> {
    try {
      this.adopt(
        await firstValueFrom(this.http.post<AuthTokenResponse>('/auth/refresh', {})),
      );
      return true;
    } catch {
      // A session that was live has just been refused, so the visitor is
      // moved off a page that can only 401 from here on. One that was never
      // live is a cold start without a cookie, which the guards handle.
      if (this.sessionStatus() === 'authenticated') {
        void this.endSession('expired');
      } else {
        this.clear();
      }

      return false;
    }
  }

  /**
   * End a session the API has refused, and take the visitor to the login
   * screen with the reason.
   *
   * Clearing alone used to be the whole of it, which left the page in place:
   * the guards only run on navigation, so a suspended visitor kept the screen
   * they were on, every request on it failing, until they clicked somewhere.
   * The clear happens before the first `await`, so a caller sees the session
   * gone the moment this returns.
   *
   * Does nothing once the session is already over. Every request in flight
   * when the account was suspended comes back refused, and only the first
   * should navigate.
   *
   * A suspended visitor's refresh cookie is also handed to `POST /auth/logout`,
   * which clears it. The API has revoked it already, and presenting a revoked
   * cookie to `/auth/refresh` on the next visit looks like token theft to the
   * reuse check. An expired session is not, because the refresh that just
   * failed is what found the cookie dead.
   */
  async endSession(reason: SessionEndReason): Promise<void> {
    if (this.sessionStatus() !== 'authenticated') {
      return;
    }

    const returnUrl = this.router.url;
    this.clear();

    if (reason === 'suspended') {
      firstValueFrom(this.http.post('/auth/logout', { allDevices: false })).catch(
        () => undefined,
      );
    }

    // No way back for a suspended account, so no `returnUrl` to offer it.
    // A failed navigation is let go: the session is already cleared, and the
    // guards send the visitor to sign in on whatever they click next.
    await this.router
      .navigate(['/login'], {
        queryParams: reason === 'expired' ? { reason, returnUrl } : { reason },
      })
      .catch(() => undefined);
  }

  /**
   * Sign in.
   *
   * @param credentials `rememberMe` false asks the API for a session cookie
   *   that dies with the browser, rather than the default 30 day one.
   * @throws HttpErrorResponse 401 on bad credentials, 429 once an address or
   *   an IP has five failures inside the window. Both carry an `ApiErrorBody`
   *   whose message is safe to show.
   */
  async login(credentials: LoginRequest): Promise<AuthenticatedUser> {
    const body = await firstValueFrom(
      this.http.post<AuthTokenResponse>('/auth/login', credentials),
    );

    this.adopt(body);
    return body.user;
  }

  /**
   * Create a `user` account and sign in with it.
   *
   * @throws HttpErrorResponse 409 when the address already has an account,
   *   422 when the password is under twelve characters, 429 on the per-IP
   *   registration limit.
   */
  async register(details: RegisterRequest): Promise<AuthenticatedUser> {
    const body = await firstValueFrom(
      this.http.post<AuthTokenResponse>('/auth/register', details),
    );

    this.adopt(body);
    return body.user;
  }

  /**
   * Read an invitation without spending it, so the page behind the link can
   * say who is being invited before asking for a password.
   *
   * Deliberately not part of the session: nobody is signed in when this runs.
   *
   * @param token The opaque token from the emailed link.
   * @throws HttpErrorResponse 400 when the link is unknown or expired, 409
   *   when it has already been accepted, 422 when the token is malformed.
   *   All three carry a message the page can show as it stands.
   */
  async previewInvitation(token: string): Promise<InvitationPreview> {
    return firstValueFrom(
      this.http.get<InvitationPreview>(`/auth/invitations/${token}`),
    );
  }

  /**
   * Redeem an invitation: set a password and take ownership of the account.
   *
   * Adopts the response exactly as register does, so the invitee lands signed
   * in. Their address is already verified, the link having proved it, and they
   * have no profile yet, so the screen after this is onboarding.
   *
   * @param token The opaque token from the emailed link.
   * @throws HttpErrorResponse 400 for a dead link, 409 for one already used
   *   or an address that gained an account in the meantime, 422 for a password
   *   under twelve characters.
   */
  async acceptInvitation(
    token: string,
    details: AcceptInvitationRequest,
  ): Promise<AuthenticatedUser> {
    const body = await firstValueFrom(
      this.http.post<AuthTokenResponse>(`/auth/invitations/${token}/accept`, details),
    );

    this.adopt(body);
    return body.user;
  }

  /**
   * Sign out, locally whatever the server says.
   *
   * The API's logout is idempotent and returns 204 even for a cookie it has
   * never seen, so the only way this rejects is a dropped connection. Clearing
   * regardless is the right call: someone who clicked sign out and saw nothing
   * happen is worse off than someone whose token was already dead. `clear`
   * expires the `ensureRestored` memo along with the token, so the next
   * private route sends them to the login form.
   */
  async logout(allDevices = false): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/auth/logout', { allDevices }));
    } finally {
      this.clear();
    }
  }

  /**
   * Ask for a password reset link to be mailed to `email`.
   *
   * Resolves the same way whether or not the address has an account: the API
   * answers 202 to everything, so the page has to word its confirmation as
   * "if", and nothing here can do better.
   *
   * @throws HttpErrorResponse 422 for something that is not an address, or
   *   400 `CAPTCHA_FAILED` for a token that did not pass. Neither depends on
   *   whether the address has an account.
   */
  async forgotPassword(request: ForgotPasswordRequest): Promise<void> {
    await firstValueFrom(this.http.post('/auth/forgot-password', request));
  }

  /**
   * Redeem a reset link and set a new password.
   *
   * The API revokes every session the account had and signs nobody in, so
   * this signs the browser out as well. Not as tidiness: the refresh cookie
   * this browser holds is now revoked, and the next `refresh` that presented
   * it would look like a stolen token to the reuse check, which answers by
   * revoking every session again and logging a theft that never happened.
   * Logout is silent for a revoked cookie and clears it.
   *
   * @param token The opaque token from the emailed link.
   * @throws HttpErrorResponse 400 when the link is unknown, spent or expired,
   *   422 for a malformed token or a password under twelve characters.
   */
  async resetPassword(token: string, newPassword: string): Promise<void> {
    await firstValueFrom(
      this.http.post('/auth/reset-password', { token, newPassword }),
    );

    // The password is already changed by now, so a failed logout must not
    // turn this into an error the visitor reads as "try again".
    await this.logout().catch(() => undefined);
  }

  /**
   * Ask for another verification email.
   *
   * @throws HttpErrorResponse 429 once three have been requested inside the
   *   hour. Anything else the API swallows: a provider failure is not the
   *   visitor's problem and there is nothing useful for them to do about it.
   */
  async resendVerification(): Promise<void> {
    await firstValueFrom(this.http.post('/auth/verify-email/resend', {}));
  }

  /**
   * Redeem a verification link.
   *
   * Refreshes afterwards so `user()` carries the new `emailVerifiedAt` and the
   * guards stop turning the visitor away. The refresh is allowed to fail
   * without failing the whole call: the link is routinely opened in a mail
   * client, which is a browser with no session in it, and the verification
   * itself has already succeeded by then.
   *
   * @param token The opaque token from the link.
   * @throws HttpErrorResponse 400 when the link is unknown, spent or expired.
   */
  async confirmEmail(token: string): Promise<void> {
    await firstValueFrom(this.http.post('/auth/verify-email', { token }));

    this.restored = null;
    await this.refresh();
  }

  private adopt(body: AuthTokenResponse): void {
    this.accessToken.set(body.accessToken);
    this.currentUser.set(body.user);
    this.sessionStatus.set('authenticated');
    this.restored = Promise.resolve(true);
  }

  /**
   * Drop the session, memo included.
   *
   * Expiring `restored` here is the whole point of this being one method.
   * `adopt` leaves the memo holding a resolved true, and a session that has
   * already started ends in here: a 401 the interceptor tried to refresh and
   * the API refused. An admin whose role another admin edits gets exactly
   * that, because `PATCH /admin/users/:id` revokes every refresh token they
   * hold. While this line was missing, the signals said anonymous and the
   * memo still said yes, so the sidebar's admin group disappeared and every
   * guard carried on matching the private shell around it: a dashboard that
   * only 401s, with no way out of it.
   *
   * A resolved false rather than null, so the next guard answers from memory
   * instead of spending another doomed refresh on a cookie the API has just
   * turned down. Signing in again replaces it, `adopt` writing the memo too,
   * and a reload starts from `unknown` as it always did.
   */
  private clear(): void {
    this.accessToken.set(null);
    this.currentUser.set(null);
    this.sessionStatus.set('anonymous');
    this.restored = Promise.resolve(false);
  }
}
