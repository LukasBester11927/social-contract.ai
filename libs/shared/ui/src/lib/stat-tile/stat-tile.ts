import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export type StatTrend = 'up' | 'down' | 'flat';

/**
 * A single headline number with an optional period-over-period delta. The
 * building block for the municipality dashboards.
 */
@Component({
  selector: 'sc-stat-tile',
  templateUrl: './stat-tile.html',
  styleUrl: './stat-tile.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'group' },
})
export class StatTile {
  readonly label = input.required<string>();
  readonly value = input.required<string>();
  /** Small print under the value, e.g. "2024/25 financial year". */
  readonly caption = input<string>();
  /** Period-over-period change, as a fraction (0.042 renders as "+4.2%"). */
  readonly delta = input<number | undefined>(undefined);
  /**
   * Whether a rise is good. Cost-per-household rising is bad; households with
   * water rising is good. Drives the delta colour, not the arrow direction.
   */
  readonly higherIsBetter = input(true);

  protected readonly trend = computed<StatTrend>(() => {
    const delta = this.delta();
    if (delta === undefined || delta === 0) return 'flat';
    return delta > 0 ? 'up' : 'down';
  });

  protected readonly isFavourable = computed(() => {
    const trend = this.trend();
    if (trend === 'flat') return undefined;
    return (trend === 'up') === this.higherIsBetter();
  });

  protected readonly deltaLabel = computed(() => {
    const delta = this.delta();
    if (delta === undefined) return undefined;
    const formatted = Math.abs(delta * 100).toFixed(1);
    if (delta === 0) return 'no change';
    return `${delta > 0 ? '+' : '-'}${formatted}%`;
  });
}
