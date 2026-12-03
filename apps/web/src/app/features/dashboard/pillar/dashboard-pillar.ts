import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { InfoTip, StatTile } from '@social-contracts/shared/ui';
import { CurrentMunicipalityService } from '../../../core/current-municipality.service';
import { LookupsService } from '../../../core/lookups.service';
import { ScoreBars } from '../score-bars/score-bars';
import { NOT_STATED, formatShare, pillarMetricBars } from './pillar-metric-bars';

/**
 * One pillar of the index for the municipality on screen, laid out like its
 * sheet in the SCI workbook: the summary figures, a bar per metric, where each
 * reading came from, then the key takeaways and the right of reply.
 *
 * Every pillar tab is this component, told which pillar by the route's `data`
 * through `withComponentInputBinding`, because the eight sheets share one
 * layout. A tab that needs something its sheet alone has is the point to give
 * it a component of its own.
 *
 * Reads the pillar out of the same `stats()` the overview and the header use
 * rather than fetching it separately, so the pillar score here and the badge
 * on the overview cannot disagree.
 */
@Component({
  selector: 'sc-dashboard-pillar',
  imports: [InfoTip, ScoreBars, StatTile],
  templateUrl: './dashboard-pillar.html',
  styleUrl: './dashboard-pillar.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardPillar {
  private readonly current = inject(CurrentMunicipalityService);
  private readonly lookups = inject(LookupsService);

  /** `pillar.code`, such as `audit_outcomes`. Set by the route. */
  readonly pillarCode = input.required<string>();
  /**
   * The tab's own name, and the heading. Not the pillar's register name, which
   * differs for some pillars and would title the page something other than
   * the tab that was clicked.
   */
  readonly label = input.required<string>();

  protected readonly loading = this.current.statsLoading;
  protected readonly period = computed(() => this.current.stats().period);

  /**
   * Undefined when this municipality has no score for the pillar in the
   * current period, which is ordinary: a municipality need not be scored on
   * all eight pillars.
   */
  protected readonly pillar = computed(() =>
    this.current
      .stats()
      .pillars?.find((entry) => entry.pillar.code === this.pillarCode()),
  );

  protected readonly heading = this.label;

  /**
   * The pillar's definition, from the register rather than from `stats()`, so
   * the tooltip is there on a pillar this municipality was never scored on.
   */
  protected readonly definition = computed(
    () => this.lookups.pillarDefinitions().get(this.pillarCode()) ?? null,
  );

  protected readonly metrics = computed(() => this.pillar()?.metrics ?? []);

  protected readonly bars = computed(() =>
    pillarMetricBars(this.metrics(), this.lookups.scoreBands()),
  );

  /** The metrics that say where their reading came from, for the list under the bars. */
  protected readonly sourced = computed(() =>
    this.metrics().filter((metric) => metric.sourceReference || metric.scoreNote),
  );

  /**
   * The four summary tiles, drawn whether or not the pillar was scored.
   *
   * A pillar missing from the period gets the same four tiles reading
   * {@link NOT_STATED}, so every pillar tab has one shape and an unscored
   * pillar reads as unknown rather than as a different kind of page.
   */
  protected readonly summary = computed(() => {
    const pillar = this.pillar();
    const figure = (value: number | null | undefined) =>
      value === null || value === undefined ? null : String(Number(value.toFixed(2)));

    return [
      { label: 'Pillar Weight', value: formatShare(pillar?.weightApplied ?? null) },
      { label: 'Pillar Score /10', value: figure(pillar?.score) },
      {
        label: 'Weighted Contribution /100',
        value: figure(pillar?.weightedContribution),
      },
      {
        label: 'Data Completeness',
        value: formatShare(pillar?.dataCompleteness ?? null),
      },
    ].map((tile) => ({ label: tile.label, value: tile.value ?? NOT_STATED }));
  });

  protected readonly takeaways = computed(() => this.pillar()?.judgement || null);
  protected readonly rightOfReply = computed(() => this.pillar()?.keyUpdate || null);

  protected readonly notStated = NOT_STATED;
}
