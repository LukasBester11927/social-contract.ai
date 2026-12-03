import { DatePipe, DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { LookupsService } from '../../../../core/lookups.service';
import { MunicipalitiesService } from '../../../../core/municipalities.service';
import { bandColour, toDisplayScore } from '../../../../core/score-scale';
import { pillarTeaserRows } from '../../pillar-teaser';
import { scoreMovement } from '../../score-movement';
import { ScoreRing } from '../../../dashboard/score-ring/score-ring';
import { PreviewFrame } from '../preview-frame/preview-frame';
import { settledValue } from '../../../../core/resource-value';

/**
 * A real municipality's scorecard, as an anonymous visitor is allowed to see
 * it, with the paid sections shown locked underneath.
 *
 * Reads the same `/municipalities/:code/stats` the dashboard overview does.
 * Explore is only reached without a finished account, so the answer is the
 * `preview` shape: header, score, band, movement and the first few pillar
 * scores, with every other paid field null. That is exactly what a showroom
 * wants to show, and it is the API rather than this component deciding where
 * the line is. The pillars it did not send are drawn locked; should a
 * response ever come back `full`, none are, so nothing here can advertise a
 * gate that is not there.
 *
 * The visitor steps through the register in name order. Unscored
 * municipalities are skipped, because a scorecard with nothing on it
 * demonstrates nothing.
 */
@Component({
  selector: 'sc-scorecard-preview',
  imports: [DatePipe, DecimalPipe, MatIconModule, PreviewFrame, ScoreRing],
  templateUrl: './scorecard-preview.html',
  styleUrl: './scorecard-preview.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScorecardPreview {
  private readonly municipalities = inject(MunicipalitiesService);
  private readonly lookups = inject(LookupsService);

  private readonly showcase = this.municipalities.showcase();

  protected readonly candidates = computed(() =>
    (settledValue(this.showcase, undefined)?.items ?? []).filter(
      (item) => item.score !== null,
    ),
  );

  protected readonly index = signal(0);

  private readonly code = computed(() => this.candidates()[this.index()]?.code);

  private readonly resource = this.municipalities.stats(this.code);
  protected readonly stats = computed(() =>
    settledValue(this.resource, MunicipalitiesService.emptyStats),
  );
  protected readonly isLoading = this.resource.isLoading;

  protected readonly hasSubject = computed(() => this.code() !== undefined);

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

  /** "+4.2%" against the previous period, or null with nothing to compare. */
  protected readonly movement = computed(() =>
    scoreMovement(this.stats().score.changePercent),
  );

  /** Every pillar of the index, the ones the response scored first. */
  protected readonly pillarRows = computed(() =>
    pillarTeaserRows(this.stats().pillars, this.lookups.pillars()),
  );

  protected readonly lockedCount = computed(
    () => this.pillarRows().filter((row) => row.locked).length,
  );

  /** Wraps at both ends, so the buttons never have to disable. */
  protected step(by: number): void {
    const count = this.candidates().length;
    if (count === 0) return;
    this.index.update((i) => (i + by + count) % count);
  }
}
