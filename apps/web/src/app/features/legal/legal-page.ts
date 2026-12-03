import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { Location } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import type { ContentPageResponse } from '@social-contracts/shared/api-types';
import { apiErrorMessage } from '../../core/api-error';
import { legalBody } from './legal-body';
import { settledValue } from '../../core/resource-value';

/**
 * Terms, privacy and cookies: a title, an opening paragraph, then prose under
 * headings.
 *
 * One component for all three. They differ only in their copy, which lives in
 * `content_page` and is edited without a deploy; three components would be the
 * same file three times, kept in step by hand.
 *
 * The slug arrives from the route through `withComponentInputBinding`, so the
 * routes stay declarative and nothing here reads `ActivatedRoute`.
 */
@Component({
  selector: 'sc-legal-page',
  imports: [DatePipe, MatIconModule],
  templateUrl: './legal-page.html',
  styleUrl: './legal-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LegalPage {
  private readonly location = inject(Location);
  private readonly router = inject(Router);

  /** A `content_page.slug`, bound from the route's `data`. */
  readonly slug = input.required<string>();

  private readonly resource = httpResource<ContentPageResponse>(
    () => `/content/pages/${this.slug()}`,
  );

  protected readonly isLoading = this.resource.isLoading;
  protected readonly title = computed(
    () => settledValue(this.resource, undefined)?.title ?? '',
  );

  /**
   * When the copy was last changed.
   *
   * `updatedAt`, not `publishedAt`: a correction to a clause that is already
   * live moves the first and leaves the second where it was, and the line
   * says "last updated".
   */
  protected readonly updatedAt = computed(
    () => settledValue(this.resource, undefined)?.updatedAt ?? null,
  );

  protected readonly body = computed(() =>
    legalBody(settledValue(this.resource, undefined)?.body),
  );

  protected readonly hasContent = computed(() => {
    const body = this.body();
    return body.intro.length > 0 || body.sections.length > 0;
  });

  protected readonly errorMessage = computed(() => {
    const error = this.resource.error();

    return error
      ? apiErrorMessage(error, 'This page could not be loaded. Please try again.')
      : null;
  });

  /**
   * Back to wherever the visitor came from, or home.
   *
   * `Location.back()` alone would walk out of the site for someone who opened
   * the link directly, which is common for a legal page: it is the kind of
   * thing people reach from an email or a search result. The check is whether
   * this app has navigated before.
   */
  protected goBack(): void {
    if (this.router.lastSuccessfulNavigation()?.previousNavigation) {
      this.location.back();
    } else {
      void this.router.navigate(['/']);
    }
  }
}
