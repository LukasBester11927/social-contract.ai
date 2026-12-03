import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import type { MunicipalityCard as Municipality } from '@social-contracts/shared/api-types';
import { ScoreMeter } from '@social-contracts/shared/ui';
import { bandColour, toDisplayScore } from '../../../core/score-scale';

/**
 * One municipality, as a card: its name, where it is and a meter carrying the
 * band colour. No rank badge: the site does not number municipalities
 * against each other.
 *
 * The same card fills the recently viewed rail, the nine province rails and
 * the filtered results grid, which is why it takes the whole
 * {@link Municipality} rather than a handful of strings. That shape is flat
 * and complete by design, so a new rail is a new list, not a new card.
 *
 * The API type of the same name is imported as `Municipality`, so the class
 * can be called what it is. The component is the card; the type is the data.
 */
@Component({
  selector: 'sc-municipality-card',
  imports: [MatIconModule, RouterLink, ScoreMeter],
  templateUrl: './municipality-card.html',
  styleUrl: './municipality-card.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MunicipalityCard {
  readonly municipality = input.required<Municipality>();

  /** Overrides the default `/explore/:slug` destination, for a caller linking somewhere else. */
  readonly linkPath = input<string | null>(null);

  /**
   * Where it is, for example "Malmesbury, WC".
   *
   * The province alone when the seat town is unknown, which the register
   * allows: `municipality.seat_town` is nullable.
   */
  protected readonly place = computed(() => {
    const municipality = this.municipality();
    return [municipality.seatTown, municipality.province.abbreviation]
      .filter(Boolean)
      .join(', ');
  });

  /**
   * The score on the 0 to 100 scale the design writes, or null when the
   * municipality has no published score yet.
   *
   * Formatted here rather than with a pipe in the template so that a score of
   * exactly zero stays visible: `@if` on the number itself would treat 0 as
   * nothing to show.
   */
  protected readonly scoreLabel = computed(() => {
    const score = this.municipality().score;
    return score === null ? null : `SCI ${toDisplayScore(score)}`;
  });

  /** Brand blue when the score has no band, per `bandColour`. */
  protected readonly meterColour = computed(() =>
    bandColour(this.municipality().band?.colourToken ?? ''),
  );

  protected readonly profilePath = computed(
    () => this.linkPath() ?? `/explore/${this.municipality().slug}`,
  );
}
