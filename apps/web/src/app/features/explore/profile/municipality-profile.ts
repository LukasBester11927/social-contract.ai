import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { InfoTip } from '@social-contracts/shared/ui';
import { accessCta } from '../../../core/access-cta';
import { LookupsService } from '../../../core/lookups.service';
import { MunicipalitiesService } from '../../../core/municipalities.service';
import { RecentlyViewedStore } from '../../../core/recently-viewed';
import { Seo } from '../../../core/seo';
import { settledValue } from '../../../core/resource-value';
import { bandColour, toDisplayScore } from '../../../core/score-scale';
import { ScoreRing } from '../../dashboard/score-ring/score-ring';
import { pillarTeaserRows } from '../pillar-teaser';
import { PurchasePlate } from '../purchase-plate/purchase-plate';
import { scoreMovement } from '../score-movement';
import { PortalSections } from './portal-sections';

/**
 * One municipality's public profile, at `/explore/:slug`: the header, the
 * headline score and a few pillar scores, with the rest of the index locked.
 *
 * Every card on Explore and the awards pages links here. The page shows what
 * `GET /municipalities/by-slug/:slug/stats` sends, which is always the
 * preview shape, so where the line falls between free and paid is the API's
 * decision. The pillars it did not send are still listed by name, locked,
 * because the names are public and seeing them is what makes the sign-in
 * worth something.
 *
 * Only an anonymous visitor or a half-finished account reaches this route:
 * `guestGuard` sends a signed-in client to the dashboard. The button below
 * the pillars goes through `accessCta` anyway, so it cannot promise a portal
 * the visitor already has.
 */
@Component({
  selector: 'sc-municipality-profile',
  imports: [
    DatePipe,
    DecimalPipe,
    InfoTip,
    MatIconModule,
    PortalSections,
    PurchasePlate,
    RouterLink,
    ScoreRing,
  ],
  templateUrl: './municipality-profile.html',
  styleUrl: './municipality-profile.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MunicipalityProfile {
  private readonly municipalities = inject(MunicipalitiesService);
  private readonly lookups = inject(LookupsService);
  private readonly recentlyViewed = inject(RecentlyViewedStore);
  private readonly seo = inject(Seo);

  /** The `:slug` segment, bound by `withComponentInputBinding`. */
  readonly slug = input.required<string>();

  private readonly resource = this.municipalities.profile(this.slug);

  protected readonly stats = computed(() =>
    settledValue(this.resource, MunicipalitiesService.emptyStats),
  );
  protected readonly isLoading = this.resource.isLoading;
  protected readonly isLoaded = computed(() => this.stats().header.code !== '');

  /**
   * Null while loading or loaded, otherwise which failure to explain. A 404
   * is a slug nobody publishes, which deserves a way back to the register
   * rather than an apology for a fault.
   */
  protected readonly failure = computed(() => {
    if (this.resource.status() !== 'error') return null;
    const error = this.resource.error();
    return error instanceof HttpErrorResponse && error.status === 404
      ? 'not-found'
      : 'failed';
  });

  protected readonly displayScore = computed(() => {
    const value = this.stats().score.value;
    return value === null ? null : toDisplayScore(value);
  });

  protected readonly colour = computed(() =>
    bandColour(this.stats().score.band?.colourToken ?? ''),
  );

  protected readonly place = computed(() =>
    [this.stats().header.seatTown, this.stats().header.province.name]
      .filter(Boolean)
      .join(', '),
  );

  protected readonly movement = computed(() =>
    scoreMovement(this.stats().score.changePercent),
  );

  protected readonly pillarRows = computed(() =>
    pillarTeaserRows(this.stats().pillars, this.lookups.pillars()),
  );
  protected readonly shownCount = computed(
    () => this.pillarRows().filter((row) => !row.locked).length,
  );
  protected readonly lockedCount = computed(
    () => this.pillarRows().length - this.shownCount(),
  );

  protected readonly access = accessCta(
    'Open in the portal',
    'Log in to see everything',
  );

  constructor() {
    // Recorded once the municipality is known rather than from the slug, since
    // the rail is keyed by code and a slug that 404s is not something to show
    // there. `untracked`, because `record` reads the store's own signal before
    // writing a new array to it: tracked, that read makes the effect depend on
    // its own write, and it re-runs until the tab hangs.
    effect(() => {
      const { code, name } = this.stats().header;
      if (!code) return;

      untracked(() => this.recentlyViewed.record(code));
      this.seo.update({
        title: `${name} | Social Contract`,
        description: profileDescription(name, this.place()),
      });
    });

    // The CDN answers an unknown slug with the app and a 200, so this is the
    // only way to tell a crawler the page is not there.
    effect(() => {
      if (this.failure() === 'not-found') this.seo.excludeFromIndex();
    });
  }
}

/**
 * The search snippet for one municipality, naming where it is so two places
 * with similar names are told apart in a list of results.
 */
export function profileDescription(name: string, place: string): string {
  const where = place ? ` (${place})` : '';
  return `${name}${where}: Social Contract Index score and governance profile.`;
}
