import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import type { AwardWinner } from '@social-contracts/shared/api-types';
import { ArcField, ScoreMeter } from '@social-contracts/shared/ui';
import { bandColour } from '../../../core/score-scale';

/**
 * One award recipient, as a card: a blue banner carrying the province's
 * letters, the trophy, and the municipality's score underneath.
 *
 * The score is drawn on its own 0 to 10 scale here, not the 0 to 100 the
 * dashboards use. That is the design's choice rather than an oversight: the
 * card is a single result that reads as a mark out of ten.
 */
@Component({
  selector: 'sc-award-card',
  imports: [ArcField, MatIconModule, RouterLink, ScoreMeter],
  templateUrl: './award-card.html',
  styleUrl: './award-card.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AwardCard {
  readonly winner = input.required<AwardWinner>();

  /** The province's letters, drawn large across the banner. */
  protected readonly watermark = computed(() => this.winner().province.abbreviation);

  /**
   * Where the winner sits, for example "Butterworth, EC".
   *
   * The province alone when the seat town is unknown, which the register
   * allows: `municipality.seat_town` is nullable.
   */
  protected readonly place = computed(() => {
    const winner = this.winner();
    return [winner.municipality.seatTown, winner.province.abbreviation]
      .filter(Boolean)
      .join(', ');
  });

  /**
   * The score as it is written on the card, or null when there is none.
   *
   * Formatted here rather than with `DecimalPipe` in the template so that the
   * one case that matters, a score of exactly zero, stays visible: `@if` on
   * the number itself would treat 0 as nothing to show.
   */
  protected readonly scoreLabel = computed(() => {
    const score = this.winner().score;
    return score === null ? null : `SCI ${score.toFixed(2)}`;
  });

  /** Brand blue when the score has no band, per `bandColour`. */
  protected readonly meterColour = computed(() =>
    bandColour(this.winner().band?.colourToken ?? ''),
  );

  protected readonly profilePath = computed(
    () => `/explore/${this.winner().municipality.slug}`,
  );
}
