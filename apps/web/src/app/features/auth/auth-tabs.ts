import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

/**
 * The Sign up / Log in segmented control.
 *
 * Nothing renders this at the moment. Self-service registration is switched
 * off, so `/register` is commented out of `app.routes.ts` and the login screen
 * dropped the control rather than show a Sign up tab leading to the not-found
 * page. Kept, with `Register`, for the day it comes back.
 *
 * Two links rather than a toggle over one form. Sign-in and registration are
 * separate routes with separate titles and separate fields, so making them
 * separate documents costs nothing and means the browser's back button, a
 * bookmark and a deep link from the header all land where they say they will.
 *
 * `routerLinkActive` decides which half is lit, so the control cannot disagree
 * with the URL: there is no second piece of state to keep in step.
 */
@Component({
  selector: 'sc-auth-tabs',
  imports: [RouterLink, RouterLinkActive],
  template: `
    <nav class="tabs" aria-label="Sign up or log in">
      <a
        class="tabs__tab"
        routerLink="/register"
        routerLinkActive="tabs__tab--current"
        #signUp="routerLinkActive"
        [attr.aria-current]="signUp.isActive ? 'page' : null"
        >Sign up</a
      >
      <a
        class="tabs__tab"
        routerLink="/login"
        routerLinkActive="tabs__tab--current"
        #logIn="routerLinkActive"
        [attr.aria-current]="logIn.isActive ? 'page' : null"
        >Log in</a
      >
    </nav>
  `,
  styles: `
    .tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.25rem;
      padding: 0.3125rem;
      border-radius: 0.875rem;
      background: var(--sc-surface-muted);
    }

    .tabs__tab {
      display: grid;
      place-items: center;
      min-height: 2.5rem;
      padding: 0 1rem;
      border-radius: 0.625rem;
      color: var(--sc-body);
      font: var(--mat-sys-label-large);
      font-weight: 500;
      text-decoration: none;

      &:hover {
        color: var(--sc-ink);
      }

      &:focus-visible {
        outline: 2px solid var(--sc-blue-600);
        outline-offset: 1px;
      }
    }

    // The lit half is a raised white chip, which is the only thing separating
    // it from its neighbour: both sit on the same grey trough. A tight shadow
    // rather than the card token, whose 40px blur smears well past a control
    // this small and reads as a stain under the strip.
    .tabs__tab--current {
      background: var(--sc-surface);
      color: var(--sc-ink);
      box-shadow:
        0 1px 2px rgb(14 23 42 / 8%),
        0 2px 6px rgb(14 23 42 / 6%);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthTabs {}
