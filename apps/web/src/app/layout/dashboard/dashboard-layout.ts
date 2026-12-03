import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { CurrentMunicipalityService } from '../../core/current-municipality.service';
import { DRAWER_NAV_QUERY, mediaQuery } from '../../core/media-query';
import { ProvincesService } from '../../core/provinces.service';
import { toDisplayScore } from '../../core/score-scale';
import { DashboardFooter } from './dashboard-footer';
import { DashboardSidebar } from './dashboard-sidebar/dashboard-sidebar';
import type { SidebarNavChild } from './sidebar-nav-data';

/**
 * Chrome for the private area: the sidenav, the routed page, the footer.
 *
 * The dashboard used to own the sidenav itself. It moved here when the legal
 * pages were brought inside the private area, because a signed-in visitor
 * reading the privacy policy must not be dropped back onto the marketing
 * header, and the alternative was the same three hundred lines of nav in two
 * components. It earns its keep twice over now that the dashboard is several
 * screens: the collapsed state and the expanded nav groups survive a click
 * from the overview to User Management because the rail is above the outlet
 * rather than inside it.
 *
 * Its route is the `''` parent above `/dashboard` and the legal paths, gated
 * on `privateShellGuard`, which declines rather than redirects so the public
 * layout below it can answer for everybody else.
 *
 * The nav list is built here and handed down to `DashboardSidebar`, which
 * fetches nothing. It comes from `CurrentMunicipalityService` rather than
 * from a resource of this component's own, so the score beside a
 * municipality in the rail is the same number the page inside the outlet is
 * showing for it.
 *
 * Below {@link DRAWER_NAV_QUERY} the sidenav leaves the row and becomes a
 * drawer behind the top bar's menu button. It used to shrink to its icon
 * rail instead, which on a phone was a quarter of the screen spent on five
 * icons and hid every municipality link along with the labels. The drawer is
 * the whole sidenav, expanded, so nothing is missing from it.
 */
@Component({
  selector: 'sc-dashboard-layout',
  imports: [DashboardFooter, DashboardSidebar, MatIconModule, RouterLink, RouterOutlet],
  templateUrl: './dashboard-layout.html',
  styleUrl: './dashboard-layout.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'closeNav(true)' },
})
export class DashboardLayout {
  private readonly current = inject(CurrentMunicipalityService);
  private readonly provinces = inject(ProvincesService);

  /** Two-way with `DashboardSidebar`, which owns the button that flips it. */
  protected readonly sidebarCollapsed = signal(false);

  /** True on a screen too narrow for the sidenav, which is then a drawer. */
  protected readonly drawer = mediaQuery(DRAWER_NAV_QUERY);

  /** Whether the drawer is out. Meaningless, and kept false, at full width. */
  protected readonly navOpen = signal(false);

  private readonly menuButton = viewChild<ElementRef<HTMLButtonElement>>('menuButton');

  constructor() {
    // Every link in the drawer is somewhere to go, so arriving is the end of
    // its job. Left open it would sit over the page that was just asked for.
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.navOpen.set(false));

    // Turning a tablet sideways can leave the drawer open at a width with no
    // menu button to close it, and the backdrop would cover the page.
    effect(() => {
      if (!this.drawer()) {
        this.navOpen.set(false);
      }
    });
  }

  protected openNav(): void {
    this.navOpen.set(true);
  }

  /**
   * Put the drawer away.
   *
   * @param restoreFocus True when the drawer is dismissed rather than left
   *   through a link: focus goes back to the menu button, or it would be left
   *   on a link inside a drawer that is now off screen and inert.
   */
  protected closeNav(restoreFocus = false): void {
    if (!this.navOpen()) {
      return;
    }

    this.navOpen.set(false);
    if (restoreFocus) {
      this.menuButton()?.nativeElement.focus();
    }
  }

  /**
   * The nine provinces from `GET /provinces/stats`, as the sidebar's
   * "Provincial Dashboards" group. Every one links to the same
   * `/provincial-dashboard` placeholder for now: there is no per-province
   * dashboard page yet, only the summary this list already shows.
   *
   * Sorted by name here rather than trusted to arrive that way. The endpoint
   * sends the client's `display_order`, which is not alphabetical, and every
   * dashboard list in the private area is.
   */
  protected readonly provincialDashboards = computed<readonly SidebarNavChild[]>(() =>
    [...this.provinces.provinces()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((province) => ({
        label: province.name,
        score: province.score === null ? null : toDisplayScore(province.score),
        path: '/provincial-dashboard',
      })),
  );

  /**
   * The sidenav's "Municipal Dashboards" group: every municipality the caller
   * may open, each a real link to `/dashboard/:code`. That is the whole
   * register now that access is universal, so this group grows with the
   * ingestion and will want a search of its own once it does.
   *
   * Whole and alphabetical, deliberately, where the `/dashboard` picker beside
   * it is paged. A rail is navigation: paging it would hide most of it behind
   * a control a nav list has nowhere to put. That is why the two stopped
   * sharing one response, see {@link CurrentMunicipalityService}.
   *
   * Empty only while the register is, which the picker explains rather than
   * this list showing a heading over nothing.
   */
  protected readonly municipalDashboards = computed<readonly SidebarNavChild[]>(() =>
    this.current.mine().map((card) => ({
      label: card.name,
      score: card.score === null ? null : toDisplayScore(card.score),
      path: `/dashboard/${card.code}`,
      active: card.code === this.current.code(),
    })),
  );
}
