import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, linkedSignal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRouteSnapshot, NavigationEnd, Router } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import { apiErrorMessage } from './api-error';
import { AuthService } from './auth.service';
import { MunicipalitiesService } from './municipalities.service';
import type { MonthRange } from './period-range';
import { toDisplayScore } from './score-scale';
import { settledValue } from './resource-value';

/**
 * The `:code` segment of the URL a navigation has landed on, or undefined
 * when no route in the tree names one.
 *
 * Walks down rather than reading the deepest route only, because the segment
 * sits on whichever route declared it and the shell's other children
 * (`publications`, `admin/users`) declare none.
 *
 * Takes the snapshot tree rather than `router.routerState.root`, and this is
 * not a matter of taste. A child `ActivatedRoute` gets its `snapshot` when
 * that node itself activates, and activation runs top down, so a parent's
 * constructor sees a child whose `snapshot` is still undefined: reading
 * `route.firstChild.snapshot.params` from `DashboardLayout` threw. The
 * snapshot tree is built whole and committed on `BeforeActivateRoutes`,
 * before any component in it is constructed, so every node here has params.
 */
function routeCode(root: ActivatedRouteSnapshot): string | undefined {
  for (
    let route: ActivatedRouteSnapshot | null = root;
    route;
    route = route.firstChild
  ) {
    const code = route.params['code'];
    if (code) return code;
  }

  return undefined;
}

/**
 * The municipality the dashboard is currently about, and the set the caller
 * is allowed to ask for.
 *
 * A single root resource, the way `ProvincesService` is, because two parts of
 * the dashboard want the same two responses: the overview page draws the
 * whole of the stats, and the shell's sidebar needs the list for its
 * "Municipal Dashboards" group and the name and score of the one on screen.
 * Held here rather than on either of them, since a resource per component
 * would mean two requests for one municipality on every load of the overview.
 *
 * {@link mine} is the sidebar's list and only the sidebar's. The `/dashboard`
 * picker used to read it too and now asks for its own page: a nav rail wants
 * every municipality at once, a grid of cards wants twelve at a time, and one
 * response cannot be both.
 *
 * Which municipality that is comes off the URL, and the set to choose from is
 * whatever `GET /profile/municipalities` answers rather than a hardcoded
 * list. That set is now per account: an admin assigns municipalities from the
 * user directory and an account sees those and no others, so the rail, the
 * picker and the page behind them shorten together without any of them
 * knowing the rule.
 */
@Injectable({ providedIn: 'root' })
export class CurrentMunicipalityService {
  private readonly municipalities = inject(MunicipalitiesService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);

  /**
   * The id alone rather than `user()`, because every token refresh sets a new
   * user object for the same account, and keying the resources on that would
   * refetch both on every refresh. A computed string only changes when the
   * account does.
   */
  private readonly userId = computed(() => this.auth.user()?.id);

  private readonly mineResource = this.municipalities.mine(this.userId);

  /**
   * Every municipality the caller may open, in name order, for the sidebar's
   * "Municipal Dashboards" group. Empty until the first response lands.
   *
   * Unpaged and alphabetical, both because it is navigation: the rail is not
   * something anybody pages through, and an order that reshuffles itself every
   * time a period is published is an order nobody can learn.
   */
  readonly mine = computed(
    () => settledValue(this.mineResource, undefined)?.items ?? [],
  );

  /**
   * Read off the URL rather than pushed here by whichever component is
   * routed, so the sidebar knows which entry to mark active without the page
   * beside it having to tell it, and so the first stats request is already
   * for the right municipality. Pushing it from `Dashboard` would leave this
   * on the fallback below for the first change detection after a bookmark to
   * `/dashboard/:code` was opened, which is one wasted request every time.
   */
  private readonly routeCode = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => routeCode(this.router.routerState.snapshot.root)),
      startWith(routeCode(this.router.routerState.snapshot.root)),
    ),
    { requireSync: true },
  );

  /**
   * The URL's own code, and nothing else: undefined on `/dashboard` and on
   * every other screen in the private area, which
   * {@link MunicipalitiesService.stats} treats as "no request yet" rather
   * than asking the API for `/municipalities//stats`.
   *
   * It used to fall back to the first municipality in {@link mine}, from
   * when `/dashboard` was an overview that had to be about something. It is
   * the picker now, so a fallback would fetch the stats of a municipality
   * nobody has chosen and light its entry up in the sidebar while the grid
   * beside it is still asking which one.
   */
  readonly code = this.routeCode;

  /**
   * The months the dashboard's range picker has chosen, or undefined for the
   * API's own choice, the newest period the municipality has data in.
   *
   * Linked to {@link code} so that opening another municipality starts over
   * on its newest period. Carrying the choice across would ask the next
   * municipality for dates it may have nothing in, and a page reporting on
   * them would look like a municipality that has never been scored.
   *
   * One selection for the whole dashboard, held here beside the resource it
   * feeds, so the header ring, the sidebar's score and every tab all report
   * on the period the selector shows.
   */
  readonly selectedRange = linkedSignal<string | undefined, MonthRange | undefined>({
    source: this.routeCode,
    computation: () => undefined,
  });

  private readonly resource = this.municipalities.stats(
    this.code,
    this.selectedRange,
    this.userId,
  );

  /**
   * Never undefined, and never a throw: the empty response until the first
   * one lands, and again while the last one failed. A 403 for a municipality
   * the account may not open is exactly that failure, and reading `value()`
   * there threw in the header and the sidebar instead of letting
   * {@link errorMessage} explain it.
   */
  readonly stats = computed(() =>
    settledValue(this.resource, MunicipalitiesService.emptyStats),
  );

  /** True while the stats for {@link code} are on their way, which `stats()` alone cannot tell apart from an empty response. */
  readonly statsLoading = this.resource.isLoading;

  /**
   * Why the stats could not be read, or null while they could.
   *
   * Worth having now that access is per account. The URL carries a
   * demarcation code and nothing stops somebody editing it, so the API
   * answers 403 for a municipality that is not theirs; without this the page
   * would sit on its empty default forever, which reads as a municipality
   * with nothing published rather than as one they may not open.
   *
   * The message is the API's own. `assertMunicipalityAccess` writes it, and
   * it names the code and says to ask an administrator, which is more use
   * than anything this layer could invent.
   */
  readonly errorMessage = computed(() => {
    const error = this.resource.error();

    return error
      ? apiErrorMessage(error, 'This dashboard could not be loaded. Please try again.')
      : null;
  });

  /**
   * True when the municipality in the URL is one this account may not open,
   * as opposed to any other failure.
   *
   * Separated because the two want different words on screen: a 403 is
   * answered by asking an administrator for access, and everything else by
   * trying again.
   */
  readonly isForbidden = computed(() => {
    const error = this.resource.error();

    return error instanceof HttpErrorResponse && error.status === 403;
  });

  /**
   * Fetch the sidebar's list and the open municipality's stats again.
   *
   * Both are root resources and ask once, when their inputs change, so
   * nothing an admin writes reaches them on its own: a municipality created
   * on the admin screen stayed out of the sidenav, and a re-import left the
   * old scores in the header, until somebody reloaded the page. Every screen
   * that changes a municipality, its readings or who may open it calls this
   * after the write lands.
   */
  refresh(): void {
    this.mineResource.reload();
    this.resource.reload();
  }

  /** The headline score on the 0-to-100 scale, or null when nothing is published. */
  readonly displayScore = computed(() => {
    const value = this.stats().score.value;
    return value === null ? null : toDisplayScore(value);
  });
}
