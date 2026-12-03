import { Component } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, type Route } from '@angular/router';
import type { AuthTokenResponse, UserRole } from '@social-contracts/shared/api-types';
import { AuthService } from './core/auth.service';
import { isIndexable } from './core/seo';
import { appRoutes } from './app.routes';

const STAMP = '2026-01-01T00:00:00.000Z';

function tokens(
  emailVerifiedAt: string | null,
  onboardingCompletedAt: string | null,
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

@Component({
  selector: 'sc-stub',
  template: '<router-outlet />',
  standalone: true,
  imports: [],
})
class Stub {}

/**
 * The real table with every lazy component swapped for a marker.
 *
 * What is under test is the composition: the order of the two `''` parents,
 * the guards on them and which children each one owns. Loading the actual
 * screens would pull half the app into a routing test and fire their
 * requests, and it would not exercise anything this file is about.
 */
function stubbed(routes: readonly Route[]): Route[] {
  return routes.map(({ loadComponent, children, ...rest }) => ({
    ...rest,
    ...(loadComponent ? { component: Stub } : {}),
    ...(children ? { children: stubbed(children) } : {}),
  }));
}

describe('appRoutes', () => {
  let controller: HttpTestingController;
  let router: Router;

  /** Settle `ensureRestored` up front, so the guards answer without a request. */
  async function signIn(payload: AuthTokenResponse | null): Promise<void> {
    const auth = TestBed.inject(AuthService);
    const restored = auth.ensureRestored();
    const request = controller.expectOne('/auth/refresh');

    if (payload) {
      request.flush(payload);
    } else {
      request.flush({}, { status: 401, statusText: 'Unauthorized' });
    }

    await restored;
  }

  /** Navigate and report where the router actually came to rest. */
  async function land(url: string): Promise<string> {
    await router.navigateByUrl(url);
    return router.url;
  }

  /**
   * The config of the deepest route the last navigation activated.
   *
   * Two routes can answer one URL, `dashboard/publications` and
   * `dashboard/:code` among them, so `router.url` says nothing about which of
   * them did.
   */
  function leaf(): Route | null {
    let route = router.routerState.snapshot.root;
    while (route.firstChild) route = route.firstChild;
    return route.routeConfig;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(stubbed(appRoutes)),
      ],
    });

    controller = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => controller.verify());

  describe('for an account that has finished signing up', () => {
    beforeEach(() => signIn(tokens(STAMP, STAMP)));

    // The private shell's copy of a legal page is the same text as the public
    // one, and the public one is the copy to list.
    it.each(['/dashboard', '/privacy-policy'])(
      "keeps the private shell's %s out of search results",
      async (url) => {
        await router.navigateByUrl(url);
        expect(isIndexable(router.routerState.snapshot.root)).toBe(false);
      },
    );

    it.each(['/', '/explore', '/services', '/publications', '/contact'])(
      'redirects %s to the dashboard',
      async (url) => {
        expect(await land(url)).toBe('/dashboard');
      },
    );

    // The one public path the private shell serves its own version of, so a
    // link to Phase 2 from inside the portal does not bounce to the picker.
    it('serves Phase 2 inside the private shell', async () => {
      expect(await land('/phase-2')).toBe('/phase-2');

      const shell = router.routerState.snapshot.root.firstChild;
      expect(shell?.routeConfig?.children?.some((c) => c.path === 'dashboard')).toBe(
        true,
      );
    });

    it('redirects the login form to the dashboard', async () => {
      expect(await land('/login')).toBe('/dashboard');
    });

    // Unlike the login form. A reset link an admin sent may well be opened in
    // the browser the account is signed in to, and redirecting it to the
    // dashboard would leave the password unchanged with no way to change it.
    it('still serves the reset link', async () => {
      await router.navigateByUrl('/reset-password?token=abc');

      expect(leaf()?.title).toBe('Choose a new password | Social Contracts');
    });

    // The whole point of the parameter. `guestGuard` answers `/login` with a
    // flat redirect to `/dashboard`, so the auth shell has to come first and
    // `signedInGuard` has to read the query string.
    it('sends the login form on to the returnUrl it carries', async () => {
      expect(await land('/login?returnUrl=%2Fdashboard%2FEC108')).toBe(
        '/dashboard/EC108',
      );
    });

    it.each(['/terms-of-use', '/privacy-policy', '/cookies-policy'])(
      'serves %s rather than redirecting it',
      async (url) => {
        expect(await land(url)).toBe(url);
      },
    );

    it('serves the legal pages inside the private shell', async () => {
      await router.navigateByUrl('/privacy-policy');

      // The two shells are both `path: ''`, so the only thing separating them
      // in the matched tree is which guard let the page through.
      const shell = router.routerState.snapshot.root.firstChild;
      expect(shell?.routeConfig?.canMatch?.length).toBe(1);
      expect(shell?.routeConfig?.children?.some((c) => c.path === 'dashboard')).toBe(
        true,
      );
    });

    it('serves the dashboard', async () => {
      expect(await land('/dashboard')).toBe('/dashboard');
    });

    // The bare path is the picker rather than an overview of whichever
    // municipality happened to come back first. Both are stubbed here, so the
    // title is what tells them apart.
    it('serves the picker at the bare dashboard path', async () => {
      await router.navigateByUrl('/dashboard');

      expect(leaf()?.title).toBe('Choose a municipality | Social Contract');
    });

    // The sidenav links every municipality at this path, so it has to be a
    // child of the shell as well. As a sibling of it the shell matches on
    // `''`, finds no child for the second segment and backtracks, and the
    // public layout below answers the URL by redirecting it to `/dashboard`.
    it('serves a municipality by code', async () => {
      expect(await land('/dashboard/EC108')).toBe('/dashboard/EC108');
    });

    // `:code` is one segment and so is this, so the two compete. The literal
    // path is declared first and has to stay that way, or the reader's library
    // is fetched as a demarcation code called "publications". The URL alone
    // cannot tell the two apart, which is why this asserts on the route that
    // matched rather than on where the router came to rest.
    it('serves the reader library rather than reading it as a code', async () => {
      await router.navigateByUrl('/dashboard/publications');

      expect(leaf()?.path).toBe('publications');
    });

    // The sidebar's "Contact us", for the same reason as the library above.
    it('serves the contact form rather than reading it as a code', async () => {
      await router.navigateByUrl('/dashboard/contact');

      expect(leaf()?.path).toBe('contact');
    });

    // The leaf is the overview tab, the empty-path child of `:code`, so the
    // title is what says a code was read rather than a literal path.
    it('still reads a demarcation code as one', async () => {
      await router.navigateByUrl('/dashboard/EC108');

      expect(leaf()?.path).toBe('');
      expect(leaf()?.title).toBe('Dashboard | Social Contract');
    });

    it('serves each dashboard tab under the municipality it belongs to', async () => {
      expect(await land('/dashboard/EC108/audit-outcomes')).toBe(
        '/dashboard/EC108/audit-outcomes',
      );
      expect(leaf()?.title).toBe('Audit Outcomes | Social Contract');
      expect(leaf()?.data).toEqual({
        pillarCode: 'audit_outcomes',
        label: 'Audit Outcomes',
      });
    });

    it('sends an ordinary user away from the admin screens', async () => {
      expect(await land('/dashboard/admin/users')).toBe('/dashboard');
      expect(await land('/dashboard/admin/publications')).toBe('/dashboard');
      expect(await land('/dashboard/admin/municipalities')).toBe('/dashboard');
    });
  });

  describe('for an admin', () => {
    beforeEach(() => signIn(tokens(STAMP, STAMP, 'admin')));

    it.each([
      '/dashboard/admin/users',
      '/dashboard/admin/publications',
      '/dashboard/admin/municipalities',
    ])('serves %s', async (url) => {
      expect(await land(url)).toBe(url);
    });
  });

  describe('for an anonymous visitor', () => {
    beforeEach(() => signIn(null));

    it.each(['/', '/explore', '/terms-of-use', '/privacy-policy'])(
      'serves %s from the public site',
      async (url) => {
        expect(await land(url)).toBe(url);
      },
    );

    it('serves the legal pages inside the public shell', async () => {
      await router.navigateByUrl('/privacy-policy');

      const shell = router.routerState.snapshot.root.firstChild;
      expect(shell?.routeConfig?.children?.some((c) => c.path === 'explore')).toBe(
        true,
      );
    });

    // Three `''` parents can answer `/`, so the URL says nothing about which
    // one did, and the case above passes either way. The auth shell used to
    // claim it: an empty path matches a URL with nothing left in it whether
    // or not a child does, and the visitor got `AuthLayout` with an empty
    // outlet, a login screen with no form in it. Only the home page's own
    // route carries this title.
    it('serves the home page at the root rather than the empty auth shell', async () => {
      await router.navigateByUrl('/');

      expect(leaf()?.title).toBe(
        'Social Contract | Municipal governance intelligence for South Africa',
      );
    });

    it('serves the login form', async () => {
      expect(await land('/login?returnUrl=%2Fdashboard')).toBe(
        '/login?returnUrl=%2Fdashboard',
      );
    });

    it.each([
      ['/forgot-password', 'Forgot password | Social Contracts'],
      ['/reset-password?token=abc', 'Choose a new password | Social Contracts'],
    ])('serves %s from the auth shell', async (url, title) => {
      expect(await land(url)).toBe(url);
      expect(leaf()?.title).toBe(title);
    });

    it('sends the dashboard to the login form', async () => {
      expect(await land('/dashboard')).toBe('/login?returnUrl=%2Fdashboard');
    });

    it('sends a bookmarked municipality to the login form', async () => {
      expect(await land('/dashboard/EC108')).toBe(
        '/login?returnUrl=%2Fdashboard%2FEC108',
      );
    });

    // `indexable` is set once, on the public layout, so this is what proves
    // every page under it inherits it and nothing outside it does.
    it.each([
      '/',
      '/explore',
      '/explore/buffalo-city',
      '/services',
      '/contact',
      '/terms-of-use',
    ])('lets search engines list %s', async (url) => {
      await router.navigateByUrl(url);
      expect(isIndexable(router.routerState.snapshot.root)).toBe(true);
    });

    it.each(['/login', '/forgot-password', '/no-such-page'])(
      'keeps %s out of search results',
      async (url) => {
        await router.navigateByUrl(url);
        expect(isIndexable(router.routerState.snapshot.root)).toBe(false);
      },
    );
  });

  describe('for an account part-way through signing up', () => {
    it('sends an unverified account from the dashboard to the verify screen', async () => {
      await signIn(tokens(null, null));

      expect(await land('/dashboard')).toBe('/verify-email');
    });

    // Both of these have a working session and a valid token, so the login
    // form is a form for the account they are already signed into. Neither
    // shell claims `/login`, which is why the route carries its own gate.
    it('sends an unverified account from the login form to the verify screen', async () => {
      await signIn(tokens(null, null));

      expect(await land('/login?returnUrl=%2Fdashboard')).toBe('/verify-email');
    });

    it('sends a verified account from the login form to the onboarding form', async () => {
      await signIn(tokens(STAMP, null));

      expect(await land('/login')).toBe('/onboarding');
    });

    it('lets a verified account reach the onboarding form', async () => {
      await signIn(tokens(STAMP, null));

      // Neither shell claims this path: the private one declines the account,
      // and the public one has no such child. Both have to get out of the way
      // or the form is unreachable and the account is stuck.
      expect(await land('/onboarding')).toBe('/onboarding');
    });

    it('sends a verified account from the dashboard to the onboarding form', async () => {
      await signIn(tokens(STAMP, null));

      expect(await land('/dashboard')).toBe('/onboarding');
    });

    // The whole table rather than one guard: the shell has to claim the
    // admin and the public site has to send them back to it, or an exempt
    // admin is bounced between the two.
    it('lets a verified admin with no profile straight onto the dashboard', async () => {
      await signIn(tokens(STAMP, null, 'admin'));

      expect(await land('/login')).toBe('/dashboard');
      expect(await land('/')).toBe('/dashboard');
    });

    // Both `/dashboard` paths need a fall-through entry below the two shells,
    // or this one lands on `guestGuard` and is bounced to a dashboard the
    // shell has just declined instead of being told what it is missing.
    it('sends an unverified account from a municipality to the verify screen', async () => {
      await signIn(tokens(null, null));

      expect(await land('/dashboard/EC108')).toBe('/verify-email');
    });

    // Two segments deep, which is what the wildcard fall-through is for: a
    // `dashboard/:code` entry alone would not match this and the visitor
    // would get the not-found page instead of the step they are missing.
    it('sends an unverified account from an admin screen to the verify screen', async () => {
      await signIn(tokens(null, null));

      expect(await land('/dashboard/admin/users')).toBe('/verify-email');
    });
  });
});
