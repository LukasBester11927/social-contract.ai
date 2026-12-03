import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ProvincesService } from '../../../../core/provinces.service';
import { toDisplayScore } from '../../../../core/score-scale';
import { PreviewFrame } from '../preview-frame/preview-frame';

/**
 * Every province's assessed SCI beside the mean of its municipalities' scores.
 *
 * Both, because `ProvinceStats` is explicit that they answer different
 * questions: a province with two strong metros and a dozen weak locals has an
 * assessed score and a mean that sit far apart, and that gap is the most
 * interesting thing the provincial view has to say.
 *
 * In the client's `display_order`, as the endpoint sends them, and never
 * sorted by either figure: sorted, this would be the provincial ranking the
 * site took down. Each name opens Explore filtered to that province, which is
 * what the nine province rails used to be for.
 */
@Component({
  selector: 'sc-province-context',
  imports: [PreviewFrame, RouterLink],
  templateUrl: './province-context.html',
  styleUrl: './province-context.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProvinceContext {
  private readonly provinces = inject(ProvincesService);

  protected readonly rows = computed(() =>
    this.provinces.provinces().map((province) => ({
      abbreviation: province.abbreviation,
      name: province.name,
      assessed: province.score === null ? null : toDisplayScore(province.score),
      average:
        province.averageMunicipalScore === null
          ? null
          : toDisplayScore(province.averageMunicipalScore),
      scored: province.scoredMunicipalityCount,
      total: province.municipalityCount,
    })),
  );
}
