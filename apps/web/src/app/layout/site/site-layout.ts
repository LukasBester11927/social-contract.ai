import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SiteFooter } from './site-footer';
import { SiteHeader } from './site-header';

/**
 * Chrome for the public marketing site: header, routed page, footer.
 *
 * The authenticated dashboard gets its own layout (sidenav, municipality
 * switcher) rather than reusing this one, which is why the two live under
 * separate top-level routes.
 */
@Component({
  selector: 'sc-site-layout',
  imports: [RouterOutlet, SiteFooter, SiteHeader],
  templateUrl: './site-layout.html',
  styleUrl: './site-layout.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SiteLayout {}
