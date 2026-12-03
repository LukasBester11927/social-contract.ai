import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Component, inject, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, RouterOutlet, provideRouter } from '@angular/router';
import type {
  AuthenticatedUser,
  MunicipalityCard,
} from '@social-contracts/shared/api-types';
import { AuthService } from './auth.service';
import { CurrentMunicipalityService } from './current-municipality.service';

/**
 * Stands in for `DashboardLayout`: a parent that injects the service while it
 * is itself being activated, which is the case that used to throw. Injecting
 * the service from the spec instead would construct it once the navigation
 * had finished and miss the bug entirely.
 */
@Component({
  selector: 'sc-test-shell',
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
class TestShell {
  readonly current = inject(CurrentMunicipalityService);
}

/** Stands in for `Dashboard`, which contributes nothing here but the `:code` segment. */
@Component({ selector: 'sc-test-page', template: '' })
class TestPage {}

@Component({
  selector: 'sc-test-root',
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
class TestRoot {}

/** One municipality, with only the fields anything here reads filled in. */
function card(code: string): MunicipalityCard {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    code,
    name: 'Kouga',
    slug: 'kouga',
    type: { code: 'local', shortLabel: 'Local' },
    province: { code: 'EC', abbreviation: 'EC', name: 'Eastern Cape' },
    seatTown: 'Jeffreys Bay',
    score: 6.4,
    band: null,
    classification: null,
    nationalRank: 25,
    provincialRank: 3,
    scoreChange: null,
    previousScore: null,
  };
}

/** A signed-in account, with only the field the service reads filled in. */
function account(id: string): AuthenticatedUser {
  return { id } as AuthenticatedUser;
}

const ROUTES = [
  {
    path: 'dashboard',
    component: TestShell,
    children: [
      { path: '', component: TestPage },
      { path: ':code', component: TestPage },
    ],
  },
];

describe('CurrentMunicipalityService', () => {
  let router: Router;
  let controller: HttpTestingController;
  let fixture: ComponentFixture<TestRoot>;
  let user: ReturnType<typeof signal<AuthenticatedUser | null>>;

  beforeEach(() => {
    // A stand-in rather than the real service, which would want a refresh
    // round trip before it had a user to hand out.
    user = signal<AuthenticatedUser | null>(account('user-a'));

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(ROUTES),
        { provide: AuthService, useValue: { user: user.asReadonly() } },
      ],
    });

    router = TestBed.inject(Router);
    controller = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(TestRoot);
    fixture.detectChanges();
  });

  afterEach(() => {
    // Nothing here asserts on either resource, and whether they have been
    // driven depends on how far change detection got, so their requests are
    // answered rather than verified. Changing the code cancels the stats
    // request in flight, and a cancelled one cannot be flushed.
    for (const request of controller.match(() => true)) {
      if (request.cancelled) continue;

      request.flush({
        items: [],
        meta: { page: 1, pageSize: 12, totalItems: 0, totalPages: 1 },
        period: null,
      });
    }
  });

  /** The service is only built when something injects it, which here is `TestShell`. */
  function service(): CurrentMunicipalityService {
    return TestBed.inject(CurrentMunicipalityService);
  }

  /**
   * The regression this file exists for. A child `ActivatedRoute` is handed
   * its `snapshot` only when that node activates, and activation runs top
   * down, so walking `router.routerState.root` from the shell's own
   * constructor reached a child whose `snapshot` was still undefined and
   * threw "Cannot read properties of undefined (reading 'params')".
   */
  it('reads the code from a child route while the parent is still activating', async () => {
    await router.navigateByUrl('/dashboard/EC108');
    fixture.detectChanges();

    expect(service().code()).toBe('EC108');
  });

  it('leaves the code undefined on a route that names none', async () => {
    await router.navigateByUrl('/dashboard');
    fixture.detectChanges();

    expect(service().code()).toBeUndefined();
  });

  /**
   * `/dashboard` is the picker, so no municipality is current there. The
   * service used to answer with the first one in the list, which meant a
   * stats request for a municipality nobody had chosen and its entry lit up
   * in the sidebar while the grid beside it was still asking which.
   */
  it('does not fall back to the first municipality on the picker', async () => {
    await router.navigateByUrl('/dashboard');
    fixture.detectChanges();

    controller.expectOne('/profile/municipalities').flush({
      items: [card('EC108')],
      meta: { page: 1, pageSize: 12, totalItems: 1, totalPages: 1 },
      period: null,
    });
    // `httpResource` settles its value in a microtask, so the signal is still
    // on its previous one immediately after the flush.
    await fixture.whenStable();

    expect(service().mine()).toHaveLength(1);
    expect(service().code()).toBeUndefined();
  });

  /**
   * An admin creating a municipality or importing a sheet changes what both
   * resources would answer, and neither asks again unless told to. Without
   * this the sidenav kept the old list until a full page reload.
   */
  it('asks again for the list and the stats on refresh', async () => {
    await router.navigateByUrl('/dashboard/EC108');
    fixture.detectChanges();

    controller.expectOne('/profile/municipalities').flush({
      items: [card('EC108')],
      meta: { page: 1, pageSize: 12, totalItems: 1, totalPages: 1 },
      period: null,
    });
    controller.expectOne('/municipalities/EC108/stats').flush({});
    await fixture.whenStable();

    service().refresh();
    TestBed.tick();

    controller.expectOne('/profile/municipalities').flush({
      items: [card('EC108'), card('CPT')],
      meta: { page: 1, pageSize: 12, totalItems: 2, totalPages: 1 },
      period: null,
    });
    controller.expectOne('/municipalities/EC108/stats').flush({});
    await fixture.whenStable();

    expect(service().mine()).toHaveLength(2);
  });

  /**
   * Both resources used to be keyed on the URL alone, which is the same for
   * every account, so signing out and back in as somebody else in one tab
   * left the sidenav on the last account's municipalities.
   */
  it('asks again when a different account signs in', async () => {
    await router.navigateByUrl('/dashboard/EC108');
    fixture.detectChanges();

    controller.expectOne('/profile/municipalities').flush({
      items: [card('EC108')],
      meta: { page: 1, pageSize: 12, totalItems: 1, totalPages: 1 },
      period: null,
    });
    controller.expectOne('/municipalities/EC108/stats').flush({});
    await fixture.whenStable();

    user.set(null);
    TestBed.tick();

    controller.expectNone('/profile/municipalities');
    // The stats do ask again, as the anonymous preview. Harmless, since
    // signing out leaves the private area anyway.
    controller.expectOne('/municipalities/EC108/stats').flush({});
    await fixture.whenStable();
    expect(service().mine()).toHaveLength(0);

    user.set(account('user-b'));
    TestBed.tick();

    controller.expectOne('/profile/municipalities').flush({
      items: [card('CPT')],
      meta: { page: 1, pageSize: 12, totalItems: 1, totalPages: 1 },
      period: null,
    });
    controller.expectOne('/municipalities/EC108/stats').flush({});
    await fixture.whenStable();

    expect(
      service()
        .mine()
        .map((item) => item.code),
    ).toEqual(['CPT']);
  });

  /**
   * A token refresh hands the service a new user object for the same
   * account, and that must not cost two requests.
   */
  it('does not ask again when the same account refreshes', async () => {
    await router.navigateByUrl('/dashboard/EC108');
    fixture.detectChanges();

    controller.expectOne('/profile/municipalities').flush({
      items: [card('EC108')],
      meta: { page: 1, pageSize: 12, totalItems: 1, totalPages: 1 },
      period: null,
    });
    controller.expectOne('/municipalities/EC108/stats').flush({});
    await fixture.whenStable();

    user.set(account('user-a'));
    TestBed.tick();

    controller.expectNone('/profile/municipalities');
    controller.expectNone('/municipalities/EC108/stats');
  });

  it('follows the code across a navigation', async () => {
    await router.navigateByUrl('/dashboard/EC108');
    fixture.detectChanges();
    expect(service().code()).toBe('EC108');

    await router.navigateByUrl('/dashboard/CPT');
    fixture.detectChanges();

    expect(service().code()).toBe('CPT');
  });
});
