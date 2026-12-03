import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { ChartData, ChartOptions } from 'chart.js';
import {
  BaseChartDirective,
  provideCharts,
  withDefaultRegisterables,
} from 'ng2-charts';
import type {
  ScoreTrendPoint,
  TrendGranularity,
} from '@social-contracts/shared/api-types';
import { monthRange } from '../../../core/period-range';
import { toDisplayScore } from '../../../core/score-scale';

/** The SCI scale the chart is drawn against, not the range of the data. */
const AXIS_MAX = 100;
const AXIS_STEP = 20;

interface Series {
  readonly key: 'municipality' | 'province' | 'national';
  readonly label: string;
  /** The `--sc-series-*` custom property this line is drawn in. */
  readonly token: string;
}

/** One drawn line, with the colour in both the forms this component needs. */
interface TrendSeries extends Series {
  /** `var(--sc-series-1)`, for the legend dot, which CSS resolves itself. */
  readonly cssColour: string;
  /** The same colour resolved to a literal, for the canvas. */
  readonly canvasColour: string;
}

/**
 * Reads a `--sc-*` colour off `:root` and hands back something a canvas can
 * paint with.
 *
 * Chart.js sets `ctx.strokeStyle`, which takes a colour and not a CSS
 * declaration, so `var(--sc-series-1)` arrives as an invalid value and the
 * line keeps whatever colour was set before it. Every token this component
 * wants is declared on `:root` rather than on the host, so the read does not
 * depend on the component being in the document yet.
 *
 * @returns An empty string outside a browser, where `getComputedStyle` knows
 *   nothing about custom properties. Chart.js then falls back to its own
 *   defaults, which is the right end for jsdom and wrong for nothing else:
 *   the theme is light only and has no toggle, so one read per instance is
 *   the whole story.
 */
function tokenColour(token: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(token).trim();
}

/**
 * A period label as the lines of an axis tick, broken after the dash.
 *
 * `Jul 2024 - Jun 2025` is the widest label the chart draws, and on one line
 * five of them overlap at any width short of a desktop. Two lines each fit
 * beside each other on a phone. The tooltip and the hidden table keep the
 * label whole; only the tick is broken.
 *
 * @returns The label unchanged, as one line, when it has no range in it.
 */
function tickLines(label: string): string | string[] {
  const at = label.indexOf(' - ');
  return at === -1 ? label : [`${label.slice(0, at)} -`, label.slice(at + 3)];
}

/**
 * The SCI score of one municipality across the periods it has been scored
 * for, against its provincial and national averages.
 *
 * Years or months, as the API decided from the municipality's own dates and
 * says in `granularity`; this only names them. Every point is labelled by
 * the months it covers, so a financial year reads `Jul 2024 - Jun 2025` and
 * a two-month upload `Jun - Jul 2025`, rather than by a name only some
 * periods ever had.
 *
 * A Chart.js line chart rather than the hand-written `<polyline>` this used
 * to be. Three points and a straight line were within reach of a few maps
 * over a viewBox; a chart somebody reads a year off is not, and the
 * crosshair, the shared tooltip, the axis that redraws itself at every width
 * and the gap handling all came free with the library.
 *
 * Straight segments, no curve. A spline through five annual points invents
 * values between them, and the whole question this chart answers is what the
 * score was in a given year.
 *
 * Chart.js is registered here rather than in `app.config.ts` on purpose. The
 * provider is cheap but the import is not, and `app.config.ts` is in the
 * initial bundle: declaring it on the component keeps the library inside the
 * lazily loaded dashboard chunk, where the rest of this screen already is.
 */
@Component({
  selector: 'sc-score-trend-chart',
  imports: [BaseChartDirective],
  providers: [provideCharts(withDefaultRegisterables())],
  templateUrl: './score-trend-chart.html',
  styleUrl: './score-trend-chart.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScoreTrendChart {
  readonly points = input.required<readonly ScoreTrendPoint[]>();
  readonly granularity = input<TrendGranularity>('annual');
  /** Legend label for the `municipality` series, e.g. "Kouga". */
  readonly municipalityLabel = input('Municipality');
  /** Legend label for the `province` series, e.g. "EC Average". */
  readonly provinceLabel = input('Provincial Average');

  protected readonly series = computed<readonly TrendSeries[]>(() => {
    const definitions: Series[] = [
      {
        key: 'municipality',
        label: this.municipalityLabel(),
        token: '--sc-series-1',
      },
      { key: 'province', label: this.provinceLabel(), token: '--sc-series-2' },
      { key: 'national', label: 'National Average', token: '--sc-series-3' },
    ];

    return definitions.map((series) => ({
      ...series,
      cssColour: `var(${series.token})`,
      canvasColour: tokenColour(series.token),
    }));
  });

  protected readonly chartData = computed<ChartData<'line', (number | null)[], string>>(
    () => {
      const points = this.points();
      const surface = tokenColour('--sc-surface');

      return {
        labels: points.map((point) => this.pointLabel(point)),
        datasets: this.series().map((series) => ({
          label: series.label,
          data: points.map((point) => {
            const raw = point[series.key];
            return raw === null ? null : toDisplayScore(raw);
          }),
          borderColor: series.canvasColour,
          backgroundColor: series.canvasColour,
          borderWidth: 2,
          tension: 0,
          pointRadius: 4,
          pointHoverRadius: 6,
          pointBackgroundColor: series.canvasColour,
          // A ring in the card's own colour, so two series crossing at a
          // year read as two markers rather than one smudge.
          pointBorderColor: surface,
          pointBorderWidth: 2,
          // A scope with no score for a period leaves a hole in the middle of
          // an otherwise complete series. Bridging it keeps one line per
          // entity; breaking it would read as the entity having stopped.
          spanGaps: true,
        })),
      };
    },
  );

  /**
   * Fixed rather than fitted to the data, and that is the point: a 0-to-100
   * axis is what makes 62 look like 62. Auto-scaling five scores in the
   * sixties would fill the card with a dramatic climb worth four points.
   */
  protected readonly chartOptions: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    // The whole year under the cursor, not the one marker it is nearest.
    // Three series at a shared x are what somebody comes to this chart to
    // compare, and `intersect` off means they get it without having to land
    // on a four-pixel dot.
    interaction: { mode: 'index', intersect: false },
    plugins: {
      // Drawn in HTML beside the canvas instead, where it wears the app's own
      // type tokens rather than a font Chart.js measures for itself.
      legend: { display: false },
      tooltip: {
        backgroundColor: tokenColour('--sc-ink'),
        titleColor: tokenColour('--sc-on-accent'),
        bodyColor: tokenColour('--sc-on-accent'),
        padding: 10,
        cornerRadius: 8,
        usePointStyle: true,
        callbacks: {
          label: (item) => ` ${item.dataset.label}: ${item.formattedValue} / 100`,
        },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        border: { color: tokenColour('--sc-line') },
        ticks: {
          color: tokenColour('--sc-subtle'),
          font: { size: 11 },
          // Level, and thinned when they will not fit. Chart.js otherwise
          // turns them to 90 degrees before it drops any, and on a phone a
          // column of sideways `Jul 2024 - Jun 2025` took half the card's
          // height away from the lines.
          maxRotation: 0,
          autoSkip: true,
          autoSkipPadding: 12,
          callback(value) {
            return tickLines(this.getLabelForValue(Number(value)));
          },
        },
      },
      y: {
        min: 0,
        max: AXIS_MAX,
        grid: { color: tokenColour('--sc-line') },
        border: { display: false },
        ticks: {
          stepSize: AXIS_STEP,
          color: tokenColour('--sc-subtle'),
          font: { size: 11 },
        },
      },
    },
  };

  /** What the chart and the table call a period. */
  protected readonly unit = computed(() =>
    this.granularity() === 'monthly' ? 'month' : 'year',
  );

  protected pointLabel(point: ScoreTrendPoint): string {
    return monthRange(point.periodStart, point.periodEnd);
  }

  /** The score as the hidden table renders it, or why the cell is blank. */
  protected cellValue(point: ScoreTrendPoint, key: Series['key']): string {
    const raw = point[key];
    return raw === null ? 'Not scored' : String(toDisplayScore(raw));
  }
}
