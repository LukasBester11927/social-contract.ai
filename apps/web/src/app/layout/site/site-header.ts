import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { BrandMark } from '../brand/brand-mark';
import { FlagZa } from '../brand/flag-za';
import { PRIMARY_NAV } from '../nav-links';

/**
 * The public site's top bar: brand, primary navigation, country selector and
 * the account controls.
 *
 * The bar is opaque rather than translucent. The hero sits on a tinted canvas
 * and a see-through bar over it turns the wordmark to mud as the page scrolls.
 */
@Component({
  selector: 'sc-site-header',
  imports: [
    BrandMark,
    FlagZa,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    RouterLink,
    RouterLinkActive,
  ],
  templateUrl: './site-header.html',
  styleUrl: './site-header.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SiteHeader {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly navLinks = PRIMARY_NAV;

  protected readonly signedIn = this.auth.isAuthenticated;

  /**
   * What to call the account in the bar: the display name if there is one,
   * otherwise the part of the address before the `@`.
   *
   * Not the whole address. A long one pushes the navigation off a laptop
   * screen, and the local part is enough to answer the only question the bar
   * is being asked, which is "am I signed in, and as whom".
   */
  protected readonly accountLabel = computed(() => {
    const user = this.auth.user();

    if (!user) {
      return '';
    }

    return user.displayName?.trim() || user.email.split('@')[0];
  });

  constructor() {
    // The header is the reason the session is worked out on a public page at
    // all. `AuthService` deliberately does not restore at bootstrap, so
    // without this a signed-in visitor browsing the marketing site is shown
    // "Log in" until they reach a guarded route.
    //
    // Not awaited, and it must not be: the bar renders in its signed-out state
    // immediately and swaps when the answer arrives, rather than holding up
    // first paint for a round trip that most visitors do not need. The service
    // memoises the call, so this costs one request per page load and the later
    // guard reuses the answer.
    void this.auth.ensureRestored();
  }

  /**
   * Sign out and return to the public home page.
   *
   * Home rather than the login form: signing out is not usually the first half
   * of signing back in.
   *
   * The rejection is swallowed on purpose. `logout` clears the session locally
   * whatever the server said and only rejects when the request never arrived,
   * and someone who pressed Sign out and was left sitting on the dashboard
   * with an error is worse off than someone whose server-side token outlives
   * the click by its remaining few minutes.
   */
  protected async signOut(): Promise<void> {
    await this.auth.logout().catch(() => undefined);
    await this.router.navigateByUrl('/');
  }
  /**
   * Only South Africa is in scope, but the selector is in the design because
   * the data model is already country-scoped (`country` table, ZA seeded).
   * Until a second country exists the menu is a single checked item.
   */
  protected readonly countryCode = 'ZA';
}
