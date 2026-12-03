import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { PUBLICATION_CATEGORIES } from '@social-contracts/shared/api-types';
import { ComingSoon } from '../coming-soon/coming-soon';
import {
  publicationFilterFrom,
  publicationQueryParams,
} from '../../publications/publication-query';

/**
 * `/dashboard/publications` while the library has nothing in it.
 *
 * `DashboardPublications`, the real screen, is intact next door and is one
 * `loadComponent` line away in `app.routes.ts`: the endpoint it reads, the
 * filter in the URL and the download button all still work. What is missing
 * is documents, and a search box over an empty grid reads as a broken page
 * rather than an unfinished one.
 *
 * The categories are shown anyway, and can be picked, so a reader sees what
 * the library will cover before there is anything in it. The choice goes in
 * the URL as `?category=`, the parameter the real screen reads, so a link
 * shared from here opens on the same category once the swap is made. No
 * request is sent: there is nothing to list.
 *
 * Publication management keeps its real screen. An admin filing the first
 * report is how this placeholder goes away.
 */
@Component({
  selector: 'sc-publications-coming-soon',
  imports: [ComingSoon],
  templateUrl: './publications-coming-soon.html',
  styleUrls: ['../dashboard-screen.scss', './publications-coming-soon.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicationsComingSoon {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly categories = PUBLICATION_CATEGORIES;

  private readonly params = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  private readonly filter = computed(() => publicationFilterFrom(this.params()));

  protected readonly category = computed(() => this.filter().category);

  /**
   * The chosen category's name, or null. A code from an old link that is not
   * in the taxonomy reads as no choice rather than as an empty heading.
   */
  private readonly categoryName = computed(
    () => this.categories.find((item) => item.code === this.category())?.name ?? null,
  );

  protected readonly title = computed(() => {
    const name = this.categoryName();
    return name
      ? `${name} publications are coming soon...`
      : 'Publications are coming soon...';
  });

  protected readonly body = computed(() => {
    const name = this.categoryName();
    return name
      ? `Reports, briefs and datasets on ${name} will be published here.`
      : 'Reports, briefs and datasets from the Social Contract Index will be published here.';
  });

  /**
   * Clicking the current category clears it, as on the public category rail,
   * since there is no "All" entry to go back to.
   */
  protected select(code: string): void {
    const category = this.category() === code ? null : code;

    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: publicationQueryParams({ ...this.filter(), category, page: 1 }),
    });
  }
}
