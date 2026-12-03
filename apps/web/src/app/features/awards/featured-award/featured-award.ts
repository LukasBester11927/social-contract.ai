import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import type { AwardWinner } from '@social-contracts/shared/api-types';
import { ArcField } from '@social-contracts/shared/ui';
import { accessCta } from '../../../core/access-cta';

/**
 * The overall award, on a full-width blue plate.
 *
 * Separate from {@link AwardCard} rather than a variant of it. The two share
 * a look but not a job: this one is the page's climax and carries the two
 * actions, while a card is one of nine in a grid and carries a link. Folding
 * them together would mean a component with a `featured` flag switching off
 * half its own template.
 */
@Component({
  selector: 'sc-featured-award',
  imports: [ArcField, MatIconModule, RouterLink],
  templateUrl: './featured-award.html',
  styleUrl: './featured-award.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FeaturedAward {
  readonly winner = input.required<AwardWinner>();
  /** The period label, for example `2025`. Blank before the first import. */
  readonly period = input('');

  protected readonly watermark = computed(() => this.winner().province.abbreviation);

  /** The recipient's full dashboard is behind the portal. See `accessCta`. */
  protected readonly access = accessCta('Open in the portal', 'Log in to access');

  protected readonly heading = computed(() =>
    this.period() ? `${this.period()} Overall Award` : 'Overall Award',
  );

  /**
   * The single line under the name: type, score and place.
   *
   * Assembled here rather than in the template because the score can be
   * missing, and a template that joined them would leave a stray separator
   * behind. The separators themselves are drawn by the stylesheet.
   */
  protected readonly facts = computed(() => {
    const winner = this.winner();
    const place = [winner.municipality.seatTown, winner.province.abbreviation]
      .filter(Boolean)
      .join(', ');

    return [
      winner.municipality.type.shortLabel,
      winner.score === null ? null : `SCI ${winner.score.toFixed(2)}`,
      place || null,
    ].filter((fact): fact is string => fact !== null);
  });

  protected readonly profilePath = computed(
    () => `/explore/${this.winner().municipality.slug}`,
  );
}
