import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { AuthTokenResponse } from '@social-contracts/shared/api-types';
import { vi } from 'vitest';
import { API_BASE_URL } from './api-base-url.token';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';

const TOKENS: AuthTokenResponse = {
  accessToken: 'fresh-token',
  expiresIn: 900,
  user: {
    id: '11111111-1111-1111-1111-111111111111',
    email: 'tshilidzi@example.com',
    displayName: null,
    role: 'user',
    emailVerifiedAt: null,
    lastLoginAt: null,
    onboardingCompletedAt: null,
  },
};

describe('authInterceptor', () => {
  let http: HttpClient;
  let controller: HttpTestingController;
  let auth: AuthService;

  /** Stands in for the router, so where a lost session is sent can be read. */
  const router = { url: '/dashboard/EC108', navigate: vi.fn() };

  beforeEach(() => {
    router.navigate.mockReset().mockResolvedValue(true);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: 'https://api.example.test/api' },
        { provide: Router, useValue: router },
      ],
    });

    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => controller.verify());

  /**
   * Let the microtask queue drain.
   *
   * The retry hangs off `from(auth.refresh())`, so the replayed request is
   * issued a microtask after the refresh response is flushed rather than
   * during the flush. Without this the expectation runs first and finds
   * nothing.
   */
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  /** Puts a live session in place without going through the interceptor. */
  async function signIn(): Promise<void> {
    const pending = auth.login({ email: 'a@b.test', password: 'x' });
    controller
      .expectOne('/auth/login')
      .flush({ ...TOKENS, accessToken: 'stale-token' });
    await pending;
  }

  it('sends no Authorization header when there is no session', () => {
    http.get('/municipalities').subscribe();

    expect(
      controller.expectOne('/municipalities').request.headers.has('Authorization'),
    ).toBe(false);
  });

  it('attaches the bearer token once there is one', async () => {
    await signIn();
    http.get('/municipalities').subscribe();

    expect(
      controller.expectOne('/municipalities').request.headers.get('Authorization'),
    ).toBe('Bearer stale-token');
  });

  it('attaches the token to an absolute URL under the API base', async () => {
    await signIn();
    const url = 'https://api.example.test/api/municipalities';
    http.get(url).subscribe();

    expect(controller.expectOne(url).request.headers.get('Authorization')).toBe(
      'Bearer stale-token',
    );
  });

  it('keeps the token off a signed storage URL', async () => {
    await signIn();
    const url = 'https://media.example.test/private/report.pdf?X-Amz-Signature=abc';
    http.get(url).subscribe();

    expect(controller.expectOne(url).request.headers.has('Authorization')).toBe(false);
  });

  it('refreshes on a 401 and replays with the new token', async () => {
    await signIn();

    const body = new Promise((resolve) =>
      http.get('/municipalities').subscribe(resolve),
    );

    controller
      .expectOne('/municipalities')
      .flush({}, { status: 401, statusText: 'Unauthorized' });
    controller.expectOne('/auth/refresh').flush(TOKENS);
    await tick();

    const replay = controller.expectOne('/municipalities');
    expect(replay.request.headers.get('Authorization')).toBe('Bearer fresh-token');

    replay.flush({ ok: true });
    expect(await body).toEqual({ ok: true });
  });

  it('gives up with the original 401 when the refresh also fails', async () => {
    await signIn();

    const failed = new Promise((resolve) =>
      http.get('/municipalities').subscribe({ error: resolve }),
    );

    controller
      .expectOne('/municipalities')
      .flush({}, { status: 401, statusText: 'Unauthorized' });
    controller
      .expectOne('/auth/refresh')
      .flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(((await failed) as { status: number }).status).toBe(401);
    expect(auth.status()).toBe('anonymous');

    // Off the page, which can only 401 from here, and back to it once the
    // visitor has signed in again.
    expect(router.navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { reason: 'expired', returnUrl: '/dashboard/EC108' },
    });
  });

  it('ends a suspended session without trying a refresh', async () => {
    await signIn();

    const failed = new Promise((resolve) =>
      http.get('/municipalities').subscribe({ error: resolve }),
    );

    controller.expectOne('/municipalities').flush(
      {
        error: {
          code: 'ACCOUNT_DISABLED',
          message: 'This account has been suspended',
          requestId: 'r1',
        },
      },
      { status: 401, statusText: 'Unauthorized' },
    );

    expect(((await failed) as { status: number }).status).toBe(401);
    expect(auth.status()).toBe('anonymous');

    // The refresh cookie is handed back to be cleared, not to be refreshed:
    // `controller.verify()` fails the test if `/auth/refresh` was asked.
    controller.expectOne('/auth/logout').flush(null, { status: 204, statusText: '' });

    expect(router.navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { reason: 'suspended' },
    });
  });

  it('navigates once however many requests the suspension refuses', async () => {
    await signIn();

    const disabled = {
      error: { code: 'ACCOUNT_DISABLED', message: 'Suspended', requestId: 'r1' },
    };

    http.get('/municipalities').subscribe({ error: () => undefined });
    http.get('/provinces').subscribe({ error: () => undefined });

    controller
      .expectOne('/municipalities')
      .flush(disabled, { status: 401, statusText: 'Unauthorized' });
    controller
      .expectOne('/provinces')
      .flush(disabled, { status: 401, statusText: 'Unauthorized' });
    controller.expectOne('/auth/logout').flush(null, { status: 204, statusText: '' });

    expect(router.navigate).toHaveBeenCalledTimes(1);
  });

  it('does not try to refresh a rejected login', async () => {
    const failed = new Promise((resolve) =>
      http.post('/auth/login', {}).subscribe({ error: resolve }),
    );

    controller
      .expectOne('/auth/login')
      .flush({}, { status: 401, statusText: 'Unauthorized' });

    // No refresh, and no replay: `controller.verify()` in afterEach is what
    // proves it. Retrying here would resend the wrong password.
    expect(((await failed) as { status: number }).status).toBe(401);
  });

  it('does not refresh a failed refresh, which would be a double rotation', async () => {
    const attempt = auth.refresh();

    controller
      .expectOne('/auth/refresh')
      .flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(await attempt).toBe(false);
  });

  it('leaves a non-401 failure alone', async () => {
    await signIn();

    const failed = new Promise((resolve) =>
      http.get('/municipalities').subscribe({ error: resolve }),
    );

    controller
      .expectOne('/municipalities')
      .flush({}, { status: 500, statusText: 'Server Error' });

    expect(((await failed) as { status: number }).status).toBe(500);
  });
});
