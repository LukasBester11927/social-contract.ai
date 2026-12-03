import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AboutSciService } from '../../core/about-sci.service';
import { BrandMark } from '../brand/brand-mark';
import { FOOTER_COLUMNS, LEGAL_LINKS } from '../nav-links';

/**
 * The client portal band and the site footer, which appear on every public
 * page and so live in the layout rather than on the home page.
 */
@Component({
  selector: 'sc-site-footer',
  imports: [BrandMark, RouterLink],
  templateUrl: './site-footer.html',
  styleUrl: './site-footer.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SiteFooter {
  private readonly aboutSci = inject(AboutSciService);

  protected readonly columns = FOOTER_COLUMNS;
  protected readonly legalLinks = LEGAL_LINKS;
  protected readonly currentYear = new Date().getFullYear();

  /** The same walkthrough the dashboard sidebar's "About" opens. */
  protected openAboutSci(): void {
    void this.aboutSci.open();
  }
}
