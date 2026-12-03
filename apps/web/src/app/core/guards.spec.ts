import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, UrlTree, provideRouter } from '@angular/router';
import type { AuthTokenResponse, UserRole } from '@social-contracts/shared/api-types';
import { adminGuard } from './admin.guard';
import { authGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { guestGuard } from './guest.guard';
import { onboardedGuard } from './onboarded.guard';
import { privateShellGuard } from './private-shell.guard';
import { signedInGuard } from './signed-in.guard';
import { verifiedGuard } from './verified.guard';

const STAMP = '2026-01-01T00:00:00.000Z';

function tokens(
  emailVerifiedAt: string | null,
  onboardingCompletedAt: string | null = null,
  role: UserRole = 'user',
): AuthTokenResponse {
  return {
    accessToken: 'access-token',
    expiresIn: 900,
    user: {
      id: '11111111-1111-1111-1111-111111111111',
      email: 'tshilidzi@example.com',
      displayName: null,
      role,
      emailVerifiedAt,
      lastLoginAt: null,
      onboardingCompletedAt,
    },
  };
}

describe('auth guards', () => {
  let controller: HttpTestingController;
  let auth: AuthService;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });

    controller = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
  });

  afterEach(() => controller.verify());

  /** Run a guard inside an injection context, as the router would. */
  function run(guard: typeof authGuard, path = 'dashboard') {
    return TestBed.runInInjectionContext(
      () =>
        guard({}, [{ path, parameters: {}, parameterMap: {} as never }]) as Promise<
          boolean | UrlTree
        >,
    );
  }

  describe('authGuard', () => {
    it('lets a restored session through', async () => {
      const decision = run(authGuard);
      controller.expectOne('/auth/refresh').flush(tokens(null));

      expect(await decision).toBe(true);
    });

    it('redirects to the login form carrying the path that was asked for', async () => {
      const decision = run(authGuard, 'dashboard');
      controller
        .expectOne('/auth/refresh')
        .flush({}, { status: 401, statusText: 'Unauthorized' });

      const result = await decision;
      expect(result).toBeInstanceOf(UrlTree);
      expect(router.serializeUrl(result as UrlTree)).toBe(
        '/login?returnUrl=%2Fdashboard',
      );
    });
  });

  describe('verifiedGuard', () => {
    it('lets a verified account through', async () => {
      const decision = run(verifiedGuard);
      controller.expectOne('/auth/refresh').flush(tokens(STAMP));

      expect(await decision).toBe(true);
    });

    it('sends an unverified account to the verify screen', async () => {
      const decision = run(verifiedGuard);
      controller.expectOne('/auth/refresh').flush(tokens(null));

      const result = await decision;
      expect(result).toBeInstanceOf(UrlTree);
      expect(router.serializeUrl(result as UrlTree)).toBe('/verify-email');
    });

    it('defers to authGuard for a signed-out visitor rather than redirecting', async () => {
      // Both guards sit on /dashboard. If this one also redirected, a
      // signed-out visitor would bounce between the login form and the verify
      // screen instead of landing on one of them.
      const decision = run(verifiedGuard);
      controller
        .expectOne('/auth/refresh')
        .flush({}, { status: 401, statusText: 'Unauthorized' });

      expect(await decision).toBe(true);
      expect(auth.isVerified()).toBe(false);
    });
  });

  describe('onboardedGuard', () => {
    it('lets a completed profile through', async () => {
      const decision = run(onboardedGuard);
      controller.expectOne('/auth/refresh').flush(tokens(STAMP, STAMP));

      expect(await decision).toBe(true);
    });

    it('sends a verified account with no profile to the form', async () => {
      const decision = run(onboardedGuard);
      controller.expectOne('/auth/refresh').flush(tokens(STAMP, null));

      const result = await decision;
      expect(result).toBeInstanceOf(UrlTree);
      expect(router.serializeUrl(result as UrlTree)).toBe('/onboarding');
    });

    it('lets a verified admin with no profile through', async () => {
      const decision = run(onboardedGuard);
      controller.expectOne('/auth/refresh').flush(tokens(STAMP, null, 'admin'));

      expect(await decision).toBe(true);
    });

    it('defers to verifiedGuard for an unverified account', async () => {
      // Both sit on /dashboard. If this one redirected too, an unverified
      // account would be pulled towards /onboarding while verifiedGuard pulled
      // it towards /verify-email.
      const decision = run(onboardedGuard);
      controller.expectOne('/auth/refresh').flush(tokens(null, null));

      expect(await decision).toBe(true);
    });

    it('defers to authGuard for a signed-out visitor', async () => {
      const decision = run(onboardedGuard);
      controller
        .expectOne('/auth/refresh')
        .flush({}, { status: 401, statusText: 'Unauthorized' });

      expect(await decision).toBe(true);
      expect(auth.isOnboarded()).toBe(false);
    });
  });

  describe('privateShellGuard', () => {
    it('claims the shell for an account that has finished signing up', async () => {
      const decision = run(privateShellGuard);
      controller.expectOne('/auth/refresh').flush(tokens(STAMP, STAMP));

      expect(await decision).toBe(true);
    });

    it('claims the shell for a verified admin with no profile', async () => {
      const decision = run(privateShellGuard);
      controller.expectOne('/auth/refresh').flush(tokens(STAMP, null, 'admin'));

      expect(await decision).toBe(true);
    });

    it.each([
      ['unverified', tokens(null, null)],
      ['verified but not onboarded', tokens(STAMP, null)],
    ])('declines without redirecting for an %s account', async (_label, payload) => {
      // A UrlTree here would send the account to the dashboard this guard has
      // just refused it. Declining leaves the router free to carry on to
      // /verify-email or /onboarding further down the table.
      const decision = run(privateShellGuard);
      controller.expectOne('/auth/refresh').flush(payload);

      expect(await decision).toBe(false);
    });

    it('declines for a signed-out visitor', async () => {
      const decision = run(privateShellGuard);
      controller
        .expectOne('/auth/refresh')
        .flush({}, { status: 401, statusText: 'Unauthorized' });

      expect(await decision).toBe(false);
    });

    it('declines once a live session is refused a new access token', async () => {
      // How an admin loses a session in practice: another admin edits their
      // role, which revokes every refresh token they hold, and the next 401
      // the interceptor tries to recover from is refused. The sidebar's admin
      // group goes the moment `user()` empties, so the shell has to go with
      // it rather than leave them on a dashboard that only 401s.
      const signedIn = auth.login({ email: 'a@b.test', password: 'x' });
      controller.expectOne('/auth/login').flush(tokens(STAMP, STAMP, 'admin'));
      await signedIn;

      const rejected = auth.refresh();
      controller
        .expectOne('/auth/refresh')
        .flush({}, { status: 401, statusText: 'Unauthorized' });
      expect(await rejected).toBe(false);

      // No second refresh: the memo carries the answer the API just gave.
      expect(await run(privateShellGuard)).toBe(false);
      expect(auth.isAdmin()).toBe(false);
    });
  });

  describe('guestGuard', () => {
    it('sends a finished account to the dashboard', async () => {
      const decision = run(guestGuard, 'explore');
      controller.expectOne('/auth/refresh').flush(tokens(STAMP, STAMP));

      const result = await decision;
      expect(result).toBeInstanceOf(UrlTree);
      expect(router.serializeUrl(result as UrlTree)).toBe('/dashboard');
    });

    it('lets an anonymous visitor see the public site', async () => {
      const decision = run(guestGuard, 'explore');
      controller
        .expectOne('/auth/refresh')
        .flush({}, { status: 401, statusText: 'Unauthorized' });

      expect(await decision).toBe(true);
    });

    it.each([
      ['unverified', tokens(null, null)],
      ['verified but not onboarded', tokens(STAMP, null)],
    ])('leaves an %s account alone', async (_label, payload) => {
      // The mirror of privateShellGuard, and it has to stay that way. If this
      // guard redirected on the strength of a session alone, an account the
      // shell had declined would be sent to /dashboard, bounce off the shell,
      // land back here and be sent to /dashboard again.
      const decision = run(guestGuard, 'explore');
      controller.expectOne('/auth/refresh').flush(payload);

      expect(await decision).toBe(true);
    });
  });

  describe('signedInGuard', () => {
    it('lets an anonymous visitor see the form', async () => {
      const decision = run(signedInGuard, 'login');
      controller
        .expectOne('/auth/refresh')
        .flush({}, { status: 401, statusText: 'Unauthorized' });

      expect(await decision).toBe(true);
    });

    it.each([
      ['finished', tokens(STAMP, STAMP)],
      ['unverified', tokens(null, null)],
      ['verified but not onboarded', tokens(STAMP, null)],
    ])('turns an %s account away', async (_label, payload) => {
      // A session is the whole test, unlike guestGuard beside it. The two
      // half-finished accounts hold a valid token, so the form they were
      // being shown was a form for the account they were signed into; where
      // each of them belongs is decided by the guards on /dashboard.
      const decision = run(signedInGuard, 'login');
      controller.expectOne('/auth/refresh').flush(payload);

      const result = await decision;
      expect(result).toBeInstanceOf(UrlTree);
      expect(router.serializeUrl(result as UrlTree)).toBe('/dashboard');
    });
  });

  describe('adminGuard', () => {
    it('lets an admin through', async () => {
      const decision = run(adminGuard, 'dashboard/admin/users');
      controller.expectOne('/auth/refresh').flush(tokens(STAMP, STAMP, 'admin'));

      expect(await decision).toBe(true);
    });

    it('sends an ordinary user to the dashboard', async () => {
      const decision = run(adminGuard, 'dashboard/admin/users');
      controller.expectOne('/auth/refresh').flush(tokens(STAMP, STAMP, 'user'));

      const result = await decision;
      expect(result).toBeInstanceOf(UrlTree);
      expect(router.serializeUrl(result as UrlTree)).toBe('/dashboard');
    });

    it('defers to authGuard for a signed-out visitor', async () => {
      // Sits under the same three guards. If this one redirected too, a
      // signed-out visitor would be pulled to /dashboard while authGuard
      // pulled them to the login form.
      const decision = run(adminGuard, 'dashboard/admin/users');
      controller
        .expectOne('/auth/refresh')
        .flush({}, { status: 401, statusText: 'Unauthorized' });

      expect(await decision).toBe(true);
      expect(auth.isAdmin()).toBe(false);
    });
  });
});
