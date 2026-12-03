import { ChangeDetectionStrategy, Component } from '@angular/core';

interface Stat {
  readonly value: string;
  readonly label: string;
}

/**
 * Coverage figures, as copy rather than as live counts.
 *
 * Both numbers are derivable from `GET /api/provinces/stats`, which returns a
 * `municipalityCount` per province, but reading them here would put a loading
 * state and an error path into a marketing strip for two figures that move
 * once a demarcation cycle. Wire them up when the number is wrong, not before.
 *
 * `value` is a string because half the row is a word: the design gives
 * "AI-Driven" and "Monthly" the same weight and size as the two counts.
 */
const STATS: readonly Stat[] = [
  {
    value: '1000s',
    label: 'Trained AI Agents',
  },
  {
    value: '10000s',
    label: 'Pages of Public Data',
  },
  {
    value: '80',
    label: 'Core Governance Metrics Tracked',
  },
];

/** The four coverage figures that close the page. */
@Component({
  selector: 'sc-stats-strip',
  templateUrl: './stats-strip.html',
  styleUrl: './stats-strip.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatsStrip {
  protected readonly stats = STATS;
}
