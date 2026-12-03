import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { AuthTokenResponse } from '@social-contracts/shared/api-types';
import { vi } from 'vitest';
import { AuthService } from './auth.service';

const TOKENS: AuthTokenResponse = {
  accessToken: 'access-token',
  expiresIn: 900,
  user: {
    id: '11111111-1111-1111-1111-111111111111',
    email: 'tshilidzi@example.com',
    displayName: 'Tshilidzi',
    role: 'user',
    emailVerifiedAt: null,
    lastLoginAt: null,
    onboardingCompletedAt: null,
  },
};

describe('AuthService', () => {
  let auth: AuthService;
  let controller: HttpTestingController;

  /** Stands in for the router, so where a lost session is sent can be read. */
  const router = { url: '/dashboard', navigate: vi.fn() };

  beforeEach(() => {
    router.navigate.mockReset().mockResolvedValue(true);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: router },
      ],
    });

    auth = TestBed.inject(AuthService);
    controller = TestBed.inject(HttpTestingController);
  });

  afterEach(() => controller.verify());

  /**
   * Let the microtask queue drain.
   *
   * `confirmEmail` awaits its POST before calling `refresh`, so the refresh
   * request does not exist yet at the moment the first response is flushed.
   */
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('starts out not knowing, which is not the same as signed out', () => {
    expect(auth.status()).toBe('unknown');
    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.token()).toBeNull();
  });

  it('holds the token in memory and never in web storage', async () => {
    const signedIn = auth.login({ email: 'a@b.test', password: 'x' });
    controller.expectOne('/auth/login').flush(TOKENS);
    await signedIn;

    expect(auth.token()).toBe('access-token');
    expect(auth.user()?.email).toBe('tshilidzi@example.com');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('collapses concurrent refreshes into one request', async () => {
    // The point of the single-flight promise. Two rotations of the same
    // refresh token make the second look like a stolen one to the API, which
    // answers by revoking every session the user has.
    const first = auth.refresh();
    const second = auth.refresh();
    const third = auth.refresh();

    controller.expectOne('/auth/refresh').flush(TOKENS);

    expect(await Promise.all([first, second, third])).toEqual([true, true, true]);
    expect(auth.status()).toBe('authenticated');
  });

  it('refreshes again once the first one has settled', async () => {
    const first = auth.refresh();
    controller.expectOne('/auth/refresh').flush(TOKENS);
    await first;

    const second = auth.refresh();
    controller.expectOne('/auth/refresh').flush(TOKENS);
    await second;
  });

  it('treats a failed refresh as anonymous rather than an error', async () => {
    const attempt = auth.refresh();
    controller
      .expectOne('/auth/refresh')
      .flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(await attempt).toBe(false);
    expect(auth.status()).toBe('anonymous');
    expect(auth.token()).toBeNull();
  });

  it('only asks once whether a session can be restored', async () => {
    const first = auth.ensureRestored();
    controller
      .expectOne('/auth/refresh')
      .flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(await first).toBe(false);

    // No second request: the answer is remembered for the page load.
    expect(await auth.ensureRestored()).toBe(false);
  });

  it('stops claiming a session once a refresh is refused', async () => {
    // The memo is what the route guards read, and `adopt` set it to yes at
    // login. A refresh the API turns down has to take it back, or the signals
    // say anonymous while every guard still matches the private shell.
    const signedIn = auth.login({ email: 'a@b.test', password: 'x' });
    controller.expectOne('/auth/login').flush(TOKENS);
    await signedIn;
    expect(await auth.ensureRestored()).toBe(true);

    const rejected = auth.refresh();
    controller
      .expectOne('/auth/refresh')
      .flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(await rejected).toBe(false);

    // And answers from memory: another attempt would only be refused again.
    expect(await auth.ensureRestored()).toBe(false);
  });

  it('leaves a cold start without a cookie to the guards', async () => {
    // Nobody was signed in, so there is no page to move them off and no
    // reason to tell them a session ended.
    const restored = auth.ensureRestored();
    controller
      .expectOne('/auth/refresh')
      .flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(await restored).toBe(false);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('does nothing when asked to end a session that is already over', async () => {
    await auth.endSession('suspended');

    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('knows an unverified account from a verified one', async () => {
    const signedIn = auth.login({ email: 'a@b.test', password: 'x' });
    controller.expectOne('/auth/login').flush(TOKENS);
    await signedIn;

    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.isVerified()).toBe(false);
  });

  it('reports a signed-out visitor as unverified too', () => {
    // Which is why `verifiedGuard` checks the session before trusting this.
    expect(auth.isVerified()).toBe(false);
  });

  it('picks up the new verified stamp after confirming', async () => {
    const signedIn = auth.login({ email: 'a@b.test', password: 'x' });
    controller.expectOne('/auth/login').flush(TOKENS);
    await signedIn;
    expect(auth.isVerified()).toBe(false);

    const confirming = auth.confirmEmail('a-token');
    controller.expectOne('/auth/verify-email').flush({ verified: true });
    await tick();

    // The refresh is what re-reads the user, so the guards see the change.
    controller.expectOne('/auth/refresh').flush({
      ...TOKENS,
      user: { ...TOKENS.user, emailVerifiedAt: '2026-01-01T00:00:00.000Z' },
    });
    await confirming;

    expect(auth.isVerified()).toBe(true);
  });

  it('still reports success when the link was opened without a session', async () => {
    const confirming = auth.confirmEmail('a-token');
    controller.expectOne('/auth/verify-email').flush({ verified: true });
    await tick();
    controller
      .expectOne('/auth/refresh')
      .flush({}, { status: 401, statusText: 'Unauthorized' });

    // The verification happened; there is just no session here to update.
    await expect(confirming).resolves.toBeUndefined();
    expect(auth.status()).toBe('anonymous');
  });

  it('surfaces a throttled resend to the caller', async () => {
    const resending = auth.resendVerification();
    controller
      .expectOne('/auth/verify-email/resend')
      .flush({}, { status: 429, statusText: 'Too Many Requests' });

    await expect(resending).rejects.toMatchObject({ status: 429 });
  });

  it('previews an invitation without touching the session', async () => {
    const preview = auth.previewInvitation('a'.repeat(64));
    const request = controller.expectOne(`/auth/invitations/${'a'.repeat(64)}`);
    expect(request.request.method).toBe('GET');

    request.flush({
      email: 'nomsa@example.com',
      role: 'admin',
      invitedBy: 'Thandi Nkosi',
      expiresAt: '2026-01-08T00:00:00.000Z',
    });

    await expect(preview).resolves.toMatchObject({ email: 'nomsa@example.com' });
    // Reading an invitation is not signing in. Nobody has a password yet.
    expect(auth.status()).toBe('unknown');
    expect(auth.token()).toBeNull();
  });

  it('signs the invitee in once they accept', async () => {
    const accepting = auth.acceptInvitation('b'.repeat(64), {
      password: 'a-sufficiently-long-password',
      displayName: 'Nomsa',
    });

    controller.expectOne(`/auth/invitations/${'b'.repeat(64)}/accept`).flush({
      ...TOKENS,
      user: {
        ...TOKENS.user,
        displayName: 'Nomsa',
        role: 'user',
        emailVerifiedAt: '2026-01-01T00:00:00.000Z',
      },
    });

    await expect(accepting).resolves.toMatchObject({ displayName: 'Nomsa' });
    expect(auth.token()).toBe('access-token');
    // The emailed link already proved the address, so the invitee goes to
    // onboarding rather than back through verification.
    expect(auth.isVerified()).toBe(true);
    expect(auth.isOnboarded()).toBe(false);
  });

  it('counts an invited admin as past the profiling form', async () => {
    const accepting = auth.acceptInvitation('b'.repeat(64), {
      password: 'a-sufficiently-long-password',
    });

    controller.expectOne(`/auth/invitations/${'b'.repeat(64)}/accept`).flush({
      ...TOKENS,
      user: {
        ...TOKENS.user,
        role: 'admin',
        emailVerifiedAt: '2026-01-01T00:00:00.000Z',
        onboardingCompletedAt: null,
      },
    });

    await accepting;
    expect(auth.isOnboarded()).toBe(true);
  });

  it('leaves a dead invitation for the page to report', async () => {
    const accepting = auth.acceptInvitation('c'.repeat(64), {
      password: 'x'.repeat(12),
    });
    controller
      .expectOne(`/auth/invitations/${'c'.repeat(64)}/accept`)
      .flush({}, { status: 409, statusText: 'Conflict' });

    await expect(accepting).rejects.toMatchObject({ status: 409 });
    expect(auth.status()).toBe('unknown');
  });

  it('clears the session even when logout cannot reach the server', async () => {
    const signedIn = auth.login({ email: 'a@b.test', password: 'x' });
    controller.expectOne('/auth/login').flush(TOKENS);
    await signedIn;

    const out = auth.logout();
    controller.expectOne('/auth/logout').error(new ProgressEvent('network'));
    await expect(out).rejects.toBeDefined();

    expect(auth.token()).toBeNull();
    expect(auth.status()).toBe('anonymous');
  });
});
