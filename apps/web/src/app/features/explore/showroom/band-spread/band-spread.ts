import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { LookupsService } from '../../../../core/lookups.service';
import { MunicipalitiesService } from '../../../../core/municipalities.service';
import { ProvincesService } from '../../../../core/provinces.service';
import { bandColour, bandDisplayRange } from '../../../../core/score-scale';
import { PreviewFrame } from '../preview-frame/preview-frame';
import { shares } from '../showroom-data';
import { settledValue } from '../../../../core/resource-value';

/**
 * How the scored municipalities divide across the score bands, each by its
 * own newest score.
 *
 * A distribution rather than a list: it says how the country is doing without
 * naming who is at the top or the bottom of it. The rows used to open Explore
 * filtered to their band; they are plain rows now that Explore has no score
 * filter, since a list of one band's municipalities is a league table by
 * another name.
 */
@Component({
  selector: 'sc-band-spread',
  imports: [DecimalPipe, PreviewFrame],
  templateUrl: './band-spread.html',
  styleUrl: './band-spread.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BandSpread {
  private readonly lookups = inject(LookupsService);
  private readonly municipalities = inject(MunicipalitiesService);
  private readonly provinces = inject(ProvincesService);

  /** Strongest band first, which is how the bar reads left to right. */
  private readonly bands = computed(() =>
    [...this.lookups.scoreBands()].sort((a, b) => b.minScore - a.minScore),
  );

  private readonly codes = computed(() => this.bands().map((band) => band.code));
  private readonly counts = this.municipalities.bandCounts(this.codes);

  protected readonly hasFailed = computed(() => this.counts.status() === 'error');

  protected readonly rows = computed(() => {
    // `hasFailed` reports a failure; this only has to not throw over it.
    const counts = settledValue(this.counts, []);
    if (counts.length !== this.bands().length) return [];

    const percentages = shares(counts);

    return this.bands().map((band, i) => ({
      code: band.code,
      name: band.name,
      range: bandDisplayRange(band),
      colour: bandColour(band.colourToken),
      count: counts[i],
      share: percentages[i],
    }));
  });

  protected readonly total = computed(() =>
    this.rows().reduce((sum, row) => sum + row.count, 0),
  );
}
