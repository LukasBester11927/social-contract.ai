import { Route } from '@angular/router';
import { adminGuard } from './core/admin.guard';
import { authGuard } from './core/auth.guard';
import { authShellGuard } from './core/auth-shell.guard';
import { guestGuard } from './core/guest.guard';
import { onboardedGuard } from './core/onboarded.guard';
import { privateShellGuard } from './core/private-shell.guard';
import type { SeoRouteData } from './core/seo';
import { signedInGuard } from './core/signed-in.guard';
import { verifiedGuard } from './core/verified.guard';
import { DASHBOARD_TABS } from './features/dashboard/dashboard-tabs';

/**
 * The three legal pages, as children of whichever layout claimed the URL.
 *
 * They are the only pages that live in both the public site and the private
 * area, so the definition is shared rather than typed out twice. `data`
 * feeds `slug` through `withComponentInputBinding`, so the route says which
 * page it is and the component stays unaware of the router.
 */
const legalRoutes: Route[] = [
  {
    path: 'terms-of-use',
    title: 'Terms & Conditions | Social Contract',
    data: {
      slug: 'terms-of-use',
      description: 'The terms on which Social Contract and its data may be used.',
    },
    loadComponent: () => import('./features/legal/legal-page').then((m) => m.LegalPage),
  },
  {
    path: 'privacy-policy',
    title: 'Privacy Policy | Social Contract',
    data: {
      slug: 'privacy-policy',
      description:
        'What personal information Social Contract collects, and how it is used and protected.',
    },
    loadComponent: () => import('./features/legal/legal-page').then((m) => m.LegalPage),
  },
  {
    path: 'cookies-policy',
    title: 'Cookies Policy | Social Contract',
    data: {
      slug: 'cookies-policy',
      description: 'The cookies Social Contract sets, and what each one is for.',
    },
    loadComponent: () => import('./features/legal/legal-page').then((m) => m.LegalPage),
  },
];

/**
 * Three layouts: the authenticated dashboard area, the public marketing site,
 * and the full-screen auth screens.
 *
 * The private shell comes first and the public site second, and the order is
 * the whole mechanism. `privateShellGuard` claims `''` for an account that
 * has finished signing up, so `/dashboard` and the legal pages render inside
 * the sidenav; every other path falls through its children, the router
 * backtracks, and `guestGuard` on the public layout sends the visitor to the
 * dashboard rather than showing them the marketing site they have already
 * signed up for. Reverse the two and `guestGuard` answers `/dashboard`
 * itself, redirecting it to itself.
 *
 * The auth shell sits between them for a smaller reason: `guestGuard` would
 * otherwise answer `/login` as well, and it redirects to the dashboard flat.
 * `signedInGuard` on the login route sends the visitor to the `returnUrl`
 * they arrived with instead. It claims only `login`, `invitations/:token`,
 * `forgot-password` and `reset-password`, none of which the site serves, so
 * nothing else moves.
 *
 * Every gate is `canMatch` rather than `canActivate`: a failed `canMatch`
 * makes the router treat the route as if it were not there, so neither the
 * dashboard bundle nor the marketing one is fetched for somebody who is
 * about to be sent elsewhere. See `authGuard`.
 */
export const appRoutes: Route[] = [
  {
    path: '',
    // Declines rather than redirects, so an account part-way through signing
    // up carries on down this table to the routes that handle it.
    canMatch: [privateShellGuard],
    loadComponent: () =>
      import('./layout/dashboard/dashboard-layout').then((m) => m.DashboardLayout),
    children: [
      // The shell is an empty path, so without this the bare `/` matches it
      // with nothing to put in the outlet and the visitor gets a sidenav
      // beside a blank page. `guestGuard` never sees that URL, because the
      // shell above has already claimed it.
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      // The pages that sit beside the sidenav, grouped under a componentless
      // parent rather than spelled out one by one. The grouping is what lets
      // `:code` come last: it matches a single segment, so a flat table would
      // read `/dashboard/publications` as a demarcation code. No guard here,
      // because `privateShellGuard` above has already asked the same three
      // questions of the same account.
      {
        path: 'dashboard',
        children: [
          // The picker, not a municipality. Every dashboard is reached by
          // naming one, so an account with the whole register in front of it
          // and an account facing an empty one both land on a screen that
          // says so rather than on an overview guessing what it is about.
          {
            path: '',
            title: 'Choose a municipality | Social Contract',
            loadComponent: () =>
              import('./features/dashboard/select/dashboard-select').then(
                (m) => m.DashboardSelect,
              ),
          },
          // No guard of its own. The shell's gate is exactly what the library
          // needs: `GET /publications/:slug/file` is `requireAuth` plus
          // `requireVerified`, and anybody through those is entitled to at
          // least the free reports.
          //
          // Pointed at the placeholder until there are documents to list.
          // `DashboardPublications` is intact beside it and swapping this one
          // line back brings the library, its filter and its downloads with
          // it; the public `/publications` route below is the other half of
          // the same switch and the two move together.
          {
            path: 'publications',
            title: 'Publications | Social Contract',
            loadComponent: () =>
              import('./features/dashboard/publications/publications-coming-soon').then(
                (m) => m.PublicationsComingSoon,
              ),
          },
          // The sidebar's "Contact us". Its own page rather than a link to the
          // public `/contact`, which `guestGuard` turns a signed-in visitor
          // away from. Like `publications`, a literal path that has to stay
          // above `:code`.
          {
            path: 'contact',
            title: 'Contact us | Social Contracts',
            loadComponent: () =>
              import('./features/dashboard/contact/dashboard-contact').then(
                (m) => m.DashboardContact,
              ),
          },
          // `adminGuard` on top of the shell's gate, so an ordinary user who
          // follows a link here is sent back to the dashboard rather than
          // shown a screen whose every request would 403.
          {
            path: 'admin/users',
            title: 'User Management | Social Contract',
            canMatch: [adminGuard],
            loadComponent: () =>
              import('./features/admin/users/user-management').then(
                (m) => m.UserManagement,
              ),
          },
          // Admin, beside the user directory. The whole register is here,
          // the unpublished rows included, so this is narrower than the
          // dashboards below it: the API answers 403 to anybody else.
          {
            path: 'admin/municipalities',
            title: 'Municipality Management | Social Contract',
            canMatch: [adminGuard],
            loadComponent: () =>
              import('./features/admin/municipalities/municipality-management').then(
                (m) => m.MunicipalityManagement,
              ),
          },
          // Admin, like the user directory beside it. This route used to be
          // reachable by the analyst role and was narrowed by `adminGuard`
          // anyway, to match the admin-gated System Administration group it
          // sits in; the API agrees now that there are two roles.
          {
            path: 'admin/publications',
            title: 'Publication Management | Social Contract',
            canMatch: [adminGuard],
            loadComponent: () =>
              import('./features/admin/publications/publication-management').then(
                (m) => m.PublicationManagement,
              ),
          },
          // Last, so the literal paths above are matched as themselves rather
          // than as demarcation codes. Which municipality the overview draws
          // is `CurrentMunicipalityService`'s reading of this segment, not an
          // input of its own, because the sidenav has to agree with the page
          // about the answer. Its tabs are its children, one per entry in
          // `DASHBOARD_TABS`, with the overview at the empty path.
          {
            path: ':code',
            title: 'Dashboard | Social Contract',
            loadComponent: () =>
              import('./features/dashboard/dashboard').then((m) => m.Dashboard),
            children: DASHBOARD_TABS.map((tab) => ({
              path: tab.path,
              title: `${tab.label} | Social Contract`,
              loadComponent: tab.loadComponent,
              // Bound to `DashboardPillar`'s inputs by `withComponentInputBinding`.
              data: tab.pillarCode
                ? { pillarCode: tab.pillarCode, label: tab.label }
                : undefined,
            })),
          },
        ],
      },
      // Phase 2 for a signed-in account. The public site serves the same
      // path, but `guestGuard` turns this visitor away from it, so without
      // this a link to it from inside the portal bounced to the dashboard.
      // No guard of its own, same as `dashboard` above it:
      // `privateShellGuard` on the shell has already asked the same three
      // questions.
      {
        path: 'phase-2',
        title: 'AI Governance Lab | Social Contract',
        loadComponent: () =>
          import('./features/phase-2/phase-2-coming-soon').then(
            (m) => m.PhaseTwoComingSoon,
          ),
      },
      // What the dashboard sidebar's own "National Dashboard" link points at.
      {
        path: 'national-dashboard',
        title: 'National Dashboard | Social Contract',
        loadComponent: () =>
          import('./features/national-dashboard/national-dashboard').then(
            (m) => m.NationalDashboard,
          ),
      },
      // What every province in the sidebar's "Provincial Dashboards" group
      // points at, all nine to the same placeholder for now.
      {
        path: 'provincial-dashboard',
        title: 'Provincial Dashboard | Social Contract',
        loadComponent: () =>
          import('./features/provincial-dashboard/provincial-dashboard').then(
            (m) => m.ProvincialDashboard,
          ),
      },
      ...legalRoutes,
    ],
  },
  // Their own shell: no site header, no footer navigation. See `AuthLayout`.
  // Above the public site rather than below it, so `/login` is answered
  // here rather than by `guestGuard`, which redirects to the dashboard
  // flat and would drop the `returnUrl` a visitor was sent to the form
  // with. It claims no path the site also serves, so the pages below are
  // reached exactly as before.
  //
  // Except the root, which an empty path matches whether or not a child
  // does. `authShellGuard` is what hands `/` back to the table, and without
  // it an anonymous visitor to the site's own front door got this layout
  // with an empty outlet in it: the showcase panel, and a login form with no
  // fields.
  {
    path: '',
    canMatch: [authShellGuard],
    loadComponent: () => import('./layout/auth/auth-layout').then((m) => m.AuthLayout),
    children: [
      // Gated, unlike the rest of this shell. Neither of the two `''`
      // parents covers this path: the private one has no `login` child, and
      // `guestGuard` below only turns away an account that has finished
      // signing up, so an unverified one was shown a form for the account it
      // was already signed into.
      {
        path: 'login',
        title: 'Log in | Social Contract',
        canMatch: [signedInGuard],
        loadComponent: () => import('./features/auth/login').then((m) => m.Login),
      },
      // Self-service registration is switched off: an account starts with an
      // admin's invitation, below. The route is commented out rather than
      // deleted because the screen and `AuthService.register` are both intact
      // and this line is all that stands between them and the site. Putting
      // it back means restoring `POST /auth/register` in
      // `apps/api/src/routes/auth.route.ts` as well; without that the form
      // has nothing to call.
      // {
      //   path: 'register',
      //   title: 'Create an account | Social Contract',
      //   loadComponent: () => import('./features/auth/register').then((m) => m.Register),
      // },
      // Where an admin's invitation link lands. No guard: the link is opened
      // from a mail client with no session in it, and the token in the path is
      // the credential. It shares this layout because it is a registration
      // form in everything but name.
      {
        path: 'invitations/:token',
        title: 'Set up your account | Social Contract',
        loadComponent: () =>
          import('./features/auth/accept-invitation').then((m) => m.AcceptInvitation),
      },
      // The two halves of a password reset, both unguarded. The first is for
      // somebody who cannot sign in, and the second is opened from a mail
      // client, often with no session in the browser. `ResetPassword` also
      // serves the link an admin sends from the user directory.
      {
        path: 'forgot-password',
        title: 'Forgot password | Social Contracts',
        loadComponent: () =>
          import('./features/auth/forgot-password').then((m) => m.ForgotPassword),
      },
      {
        path: 'reset-password',
        title: 'Choose a new password | Social Contracts',
        loadComponent: () =>
          import('./features/auth/reset-password').then((m) => m.ResetPassword),
      },
    ],
  },
  {
    path: '',
    // Only reached once the shell above has declined, so this sees either an
    // anonymous visitor or a half-finished account. The first gets the site;
    // the second is left alone here and redirected by the guards on the
    // route it was actually heading for.
    canMatch: [guestGuard],
    loadComponent: () => import('./layout/site/site-layout').then((m) => m.SiteLayout),
    // The one place search engines are let in. Everything outside this layout
    // is marked noindex by `SeoTitleStrategy`, the legal pages included when a
    // signed-in visitor reads them inside the private shell, since the copy
    // here is the one to list.
    data: { indexable: true } satisfies SeoRouteData,
    children: [
      {
        path: '',
        title: 'Social Contract | Municipal governance intelligence for South Africa',
        loadComponent: () => import('./features/home/home').then((m) => m.Home),
      },
      // Explore carries its filters in the query string rather than in path
      // segments, so one route covers both the browsing rails and the
      // filtered results.
      {
        path: 'explore',
        title: 'Explore municipalities | Social Contract',
        data: {
          description:
            'Search and compare South African municipalities by Social Contract Index score, province and type.',
        } satisfies SeoRouteData,
        loadComponent: () =>
          import('./features/explore/explore').then((m) => m.Explore),
      },
      // A municipality's public profile, which every Explore and awards card
      // links to. The title is replaced with the municipality's name once it
      // loads. A fixed segment such as a future `explore/map` has to be
      // registered above this, or it is looked up as a slug and 404s.
      {
        path: 'explore/:slug',
        title: 'Municipality | Social Contract',
        loadComponent: () =>
          import('./features/explore/profile/municipality-profile').then(
            (m) => m.MunicipalityProfile,
          ),
      },
      {
        path: 'phase-2',
        title: 'AI Governance Lab | Social Contract',
        loadComponent: () =>
          import('./features/phase-2/phase-2').then((m) => m.PhaseTwo),
      },
      {
        path: 'services',
        title: 'Services | Social Contract',
        data: {
          description:
            'Predictive intelligence, specialised AI agents and integrated data platforms that strengthen executive decision-making in government.',
        } satisfies SeoRouteData,
        loadComponent: () =>
          import('./features/services/services').then((m) => m.Services),
      },
      // The placeholder, not `Publications`, until the library has something
      // in it. See the `dashboard/publications` route above: both reading
      // surfaces are switched together, or a visitor who signs in finds the
      // library the marketing site had just told them was coming.
      {
        path: 'publications',
        title: 'Publications | Social Contract',
        loadComponent: () =>
          import('./features/publications/publications-coming-soon').then(
            (m) => m.PublicationsComingSoon,
          ),
      },
      {
        path: 'contact',
        title: 'Contact | Social Contract',
        data: {
          description:
            'Get in touch with the Social Contract team about the index, our data or working with us.',
        } satisfies SeoRouteData,
        loadComponent: () =>
          import('./features/contact/contact').then((m) => m.Contact),
      },
      ...legalRoutes,
    ],
  },
  // The verification screens carry no layout at all: the design is a bare
  // page, and there is nothing to navigate to from either of them.
  {
    path: 'verify-email',
    // `full`, so this does not also swallow `verify-email/confirm` and leave
    // the router to backtrack out of it.
    pathMatch: 'full',
    title: 'Verify your email | Social Contract',
    canMatch: [authGuard],
    loadComponent: () =>
      import('./features/auth/verify-email').then((m) => m.VerifyEmail),
  },
  // Its own route rather than a child, so the guard above never runs for a
  // link opened in a mail client with no session in it.
  {
    path: 'verify-email/confirm',
    title: 'Confirming your email | Social Contract',
    loadComponent: () =>
      import('./features/auth/confirm-email').then((m) => m.ConfirmEmail),
  },
  // Verified but not yet profiled. No `onboardedGuard` here, obviously: this
  // is where that guard sends people.
  {
    path: 'onboarding',
    title: 'Tell us about yourself | Social Contract',
    canMatch: [authGuard, verifiedGuard],
    loadComponent: () => import('./features/auth/onboarding').then((m) => m.Onboarding),
  },
  // Where anything under `/dashboard` lands when the private shell above
  // declined it, which means the account is missing one of the three steps.
  // Nothing ever renders here: each guard defers to the ones before it, so the
  // first of session, confirmed address and completed profile that is missing
  // is the one that redirects, and if all three were present the shell would
  // have matched. The wildcard child is what makes this cover
  // `/dashboard/EC108` and `/dashboard/admin/users` as well as the bare path;
  // without it those fall past here to the public layout above and are bounced
  // by `guestGuard` instead of being told what is missing.
  {
    path: 'dashboard',
    title: 'Choose a municipality | Social Contract',
    // Order matters, and each guard defers to the ones before it: is there a
    // session, is the address confirmed, has the profiling form been filled
    // in. Any of them may redirect, and only the first one that wants to does.
    canMatch: [authGuard, verifiedGuard, onboardedGuard],
    children: [
      {
        path: '**',
        loadComponent: () =>
          import('./features/dashboard/dashboard').then((m) => m.Dashboard),
      },
    ],
  },
  {
    path: '**',
    title: 'Page not found | Social Contract',
    loadComponent: () =>
      import('./features/not-found/not-found').then((m) => m.NotFound),
  },
];
