import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { StatTile } from '@social-contracts/shared/ui';
import { CurrentMunicipalityService } from '../../../core/current-municipality.service';
import { LookupsService } from '../../../core/lookups.service';
import { endMonth, monthRange, type MonthRange } from '../../../core/period-range';
import { bandColour, toDisplayScore } from '../../../core/score-scale';
import { inTabOrder } from '../dashboard-tabs';
import { ScoreBars, type ScoreBar } from '../score-bars/score-bars';
import { ScoreTrendChart } from '../score-trend-chart/score-trend-chart';
import { MonthPicker } from './month-picker';

/**
 * The dashboard's first tab, at the bare `/dashboard/:code`: growth
 * and report date, the SCI score with its trend and the pillar scores.
 *
 * Reads `GET /municipalities/:code/stats` through
 * {@link CurrentMunicipalityService}, the same resource the header above it
 * and the sidebar beside it read, so none of the three can disagree about the
 * score while a request is in flight. Every score-bearing field on the
 * response is nullable, a municipality can sit in the register for a period
 * with nothing published yet, so every read of `stats()` below either has a
 * fallback or the template branches on it explicitly.
 */
@Component({
  selector: 'sc-dashboard-overview',
  imports: [DatePipe, MatIconModule, MonthPicker, ScoreBars, ScoreTrendChart, StatTile],
  templateUrl: './dashboard-overview.html',
  styleUrl: './dashboard-overview.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardOverview {
  private readonly current = inject(CurrentMunicipalityService);
  private readonly lookups = inject(LookupsService);

  protected readonly stats = this.current.stats;

  /**
   * The first and last month the municipality has data in, which bound both
   * calendars: the month its first period starts and the month its last one
   * ends in.
   *
   * Built from `periods`, which the API lists whatever window is chosen, so
   * the bounds do not shrink to the window they are used to change. Null
   * before anything is uploaded, and the range bar is hidden then.
   */
  private readonly dataSpan = computed<MonthRange | null>(() => {
    const { periods } = this.stats();

    if (periods.length === 0) {
      return null;
    }

    const first = periods.reduce(
      (min, p) => (p.start < min ? p.start : min),
      periods[0].start,
    );
    const last = periods.reduce(
      (max, p) => (endMonth(p.end) > max ? endMonth(p.end) : max),
      endMonth(periods[0].end),
    );

    return { from: first.slice(0, 7), to: last };
  });

  protected readonly firstMonth = computed(() => this.dataSpan()?.from ?? '');
  protected readonly lastMonth = computed(() => this.dataSpan()?.to ?? '');

  /** What the two calendars show: the chosen window, or all of the data. */
  protected readonly range = computed<MonthRange>(
    () => this.current.selectedRange() ?? this.dataSpan() ?? { from: '', to: '' },
  );

  protected readonly isNarrowed = computed(
    () => this.current.selectedRange() !== undefined,
  );

  /** The period the page is reporting on, by its months, for the cards' pills. */
  protected readonly periodShown = computed(() => {
    const period = this.stats().period;
    return period ? monthRange(period.start, period.end) : null;
  });

  /**
   * Move the start of the window, dragging the end along if it would now
   * come first. Refusing the choice instead would leave a calendar showing a
   * month the page is not using.
   */
  protected chooseFrom(from: string): void {
    const { to } = this.range();

    this.current.selectedRange.set({ from, to: to < from ? from : to });
  }

  /** Move the end of the window, the mirror of {@link chooseFrom}. */
  protected chooseTo(to: string): void {
    const { from } = this.range();

    this.current.selectedRange.set({ from: from > to ? to : from, to });
  }

  protected resetRange(): void {
    this.current.selectedRange.set(undefined);
  }

  /**
   * "Monthly Growth" or "Annual Growth", following the comparison the API
   * made rather than the window: a window of a year or more with no year-old
   * data to compare against falls back to the previous period, and the label
   * has to say so or a month-on-month figure is read as a year's.
   */
  protected readonly growthTileLabel = computed(() =>
    this.stats().growth?.basis === 'monthly' ? 'Monthly Growth' : 'Annual Growth',
  );

  /** "month" or "year", for the score card's "from previous ..." line. */
  protected readonly growthUnit = computed(() =>
    this.stats().growth?.basis === 'monthly' ? 'month' : 'year',
  );

  /**
   * "+4%", "-2%" or a fallback for a municipality with too little history to
   * compare against.
   *
   * Read from `growth.changePercent` rather than worked out here from the two
   * scores, so the percentage and the "+0.7" on the score card are the same
   * movement read two ways.
   */
  protected readonly growthLabel = computed(() => {
    const percent = this.stats().growth?.changePercent ?? null;
    if (percent === null) return 'Not yet available';

    const rounded = Math.round(percent);
    if (rounded === 0) return 'No change';
    return `${rounded > 0 ? '+' : ''}${rounded}%`;
  });

  /** False while the register has this municipality but no published score for it. */
  protected readonly hasScore = computed(() => this.stats().score.value !== null);

  protected readonly scoreDisplay = this.current.displayScore;

  /**
   * "+0.7", "-1.2" or "no change". Null when there is nothing to compare
   * with, and the card then leaves the line out rather than claim no change
   * since a period that does not exist.
   *
   * One decimal place rather than {@link toDisplayScore}'s whole number: a
   * move of 0.07 (on the stored 0-to-10 scale) rounds to a
   * whole-point delta of 1, which overstates a change the headline score
   * itself renders as 68, unchanged from 67.3.
   */
  protected readonly scoreChangeLabel = computed(() => {
    const change = this.stats().growth?.change ?? null;
    if (change === null) return null;
    if (change === 0) return 'no change';
    const magnitude = Math.abs(change * 10).toFixed(1);
    return `${change > 0 ? '+' : '-'}${magnitude}`;
  });

  protected readonly scoreImproved = computed(
    () => (this.stats().growth?.change ?? 0) >= 0,
  );

  /**
   * The pillar scores as bars, printed out of 100 like the headline, named and
   * ordered like the tabs above them, each with its definition behind an info
   * icon.
   */
  protected readonly pillarBars = computed<ScoreBar[]>(() => {
    const definitions = this.lookups.pillarDefinitions();
    return inTabOrder(this.stats().pillars ?? []).map(({ entry, label }) => ({
      key: entry.pillar.id,
      label,
      score: entry.score,
      display: String(toDisplayScore(entry.score)),
      colour: bandColour(entry.band?.colourToken ?? ''),
      description: definitions.get(entry.pillar.code),
    }));
  });
}
