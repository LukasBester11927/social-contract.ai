import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AboutSciService } from '../../../core/about-sci.service';
import { AuthService } from '../../../core/auth.service';
import type { SidebarNavChild } from '../sidebar-nav-data';

/**
 * The private area's nav rail: brand, primary links, the two collapsible
 * municipality groups, the admin group and the account footer.
 *
 * Rendered by `DashboardLayout` rather than by each page under it. The
 * collapsed state and the expanded groups would reset on every click between
 * the overview and User Management if the rail were re-created under the
 * outlet, and the legal pages render in the same column, so a signed-in
 * visitor reading the privacy policy must not lose the navigation either.
 *
 * The two nav lists are inputs because the shell already holds them, and
 * passing them down leaves this component free to change its own layout
 * without touching how either list is built. `AuthService` is injected
 * instead: who is signed in decides whether the System Administration group
 * renders at all, and the account footer signs them out, neither of which is
 * layout the caller should have to wire up.
 *
 * On a narrow screen `DashboardLayout` sets `drawer` and the same markup is
 * drawn as an off-canvas panel. It is always expanded there, whatever the
 * collapse toggle last said, because the drawer is opened to read the labels.
 * Closed, it is `inert` as well as off screen, or a keyboard user would tab
 * through two dozen links they cannot see before reaching the page.
 */
@Component({
  selector: 'sc-dashboard-sidebar',
  imports: [
    MatIconModule,
    MatMenuModule,
    MatTooltipModule,
    RouterLink,
    RouterLinkActive,
  ],
  templateUrl: './dashboard-sidebar.html',
  styleUrl: './dashboard-sidebar.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardSidebar {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly aboutSci = inject(AboutSciService);

  /** Two-way: the collapse button here also shrinks `DashboardLayout`'s own `.shell` layout. */
  readonly collapsed = model(false);

  /** Drawn as an off-canvas drawer rather than a rail beside the page. */
  readonly drawer = input(false);

  /** Whether the drawer is out. Ignored unless `drawer` is set. */
  readonly open = input(false);

  /** The drawer's close button was pressed. The layout owns the open state. */
  readonly closeRequested = output<void>();

  /**
   * The icon-only rail. Never in drawer mode, where the collapse toggle has
   * no button and the labels are the reason the drawer was opened.
   */
  protected readonly rail = computed(() => this.collapsed() && !this.drawer());

  /** Off screen, so it must also be out of the tab order and the a11y tree. */
  protected readonly hidden = computed(() => this.drawer() && !this.open());

  private readonly closeButton =
    viewChild<ElementRef<HTMLButtonElement>>('closeButton');

  readonly municipalDashboards = input.required<readonly SidebarNavChild[]>();
  readonly provincialDashboards = input.required<readonly SidebarNavChild[]>();

  protected readonly provincialExpanded = signal(true);
  protected readonly municipalExpanded = signal(true);

  /**
   * Collapsed on arrival, unlike the two dashboard groups above it.
   *
   * Administration is not what somebody opens the dashboard to do, and the
   * group only renders for an admin at all, so it starts out of the way
   * rather than pushing the rest of the navigation down the panel.
   */
  protected readonly systemAdminExpanded = signal(false);

  constructor() {
    const injector = inject(Injector);

    // Into the drawer as it opens, the way a dialog takes focus. After the
    // render, because until then the panel is still `inert` and refuses it.
    effect(() => {
      if (this.drawer() && this.open()) {
        afterNextRender(() => this.closeButton()?.nativeElement.focus(), { injector });
      }
    });
  }

  /** Initials for the account avatar, e.g. "Seed Consumer" to "SC". */
  protected readonly userInitials = computed(() => {
    const name = this.auth.user()?.displayName;
    if (!name) return '?';

    return name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('');
  });

  /**
   * What to call the signed-in account, for the account button's label.
   *
   * The display name is optional on `users`, and an invited account has none
   * until they type one in, so the address stands in rather than leaving the
   * button announced as "Account menu for ".
   */
  protected readonly accountLabel = computed(() => {
    const user = this.auth.user();
    return user?.displayName || user?.email || 'your account';
  });

  protected toggleCollapsed(): void {
    this.collapsed.update((value) => !value);
  }

  /** Opens the "About the SCI" dialog directly rather than threading it through as an output. */
  protected openAbout(): void {
    void this.aboutSci.open();
  }

  /**
   * Sign out and return to the public home page.
   *
   * The same handler as `SiteHeader.signOut`, for the same reasons: home
   * rather than the login form, because signing out is not usually the first
   * half of signing back in, and the rejection is swallowed because `logout`
   * clears the session locally whatever the server said. It only rejects when
   * the request never arrived, and leaving somebody who pressed Sign out
   * sitting on the dashboard with an error is worse than a server-side token
   * that outlives the click by its remaining few minutes.
   *
   * Not shared with `SiteHeader` as a helper. It is four lines, the two
   * components have no other reason to know about each other, and the thing
   * worth keeping in step is the behaviour rather than the code.
   */
  protected async signOut(): Promise<void> {
    await this.auth.logout().catch(() => undefined);
    await this.router.navigateByUrl('/');
  }
}
