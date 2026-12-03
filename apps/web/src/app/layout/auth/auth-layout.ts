import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AuthShowcase } from '../../features/auth/showcase/auth-showcase';
import { BrandMark } from '../brand/brand-mark';

/**
 * Chrome for the sign-in and registration screens: the form on the left, the
 * product showcase on the right.
 *
 * Its own layout rather than a page inside `SiteLayout`. The design gives
 * these two screens the full viewport with no site header and no footer
 * navigation, and a visitor part-way through signing in has one job; a nav bar
 * offering them eight other destinations works against it.
 *
 * The showcase collapses away under 60rem rather than stacking above the form.
 * On a phone it would push the email box a screen and a half down the page to
 * make room for decoration.
 */
@Component({
  selector: 'sc-auth-layout',
  imports: [AuthShowcase, BrandMark, RouterOutlet],
  templateUrl: './auth-layout.html',
  styleUrl: './auth-layout.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthLayout {
  protected readonly year = new Date().getFullYear();
}
