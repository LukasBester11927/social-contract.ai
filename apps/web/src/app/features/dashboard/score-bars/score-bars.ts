import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { InfoTip } from '@social-contracts/shared/ui';
import { TruncatedTooltip } from './truncated-tooltip';

/** One row of {@link ScoreBars}. */
export interface ScoreBar {
  /** Unique within the list; the `@for` tracks by it. */
  key: string;
  label: string;
  /** On the 0 to 10 scale. Null draws the label with no bar, as unscored. */
  score: number | null;
  /** What is printed beside the bar, already in the caller's own scale. */
  display: string;
  colour: string;
  /**
   * What the row measures, shown from an info icon at the end of it. Absent
   * on a metric, which is explained on the evidence screen instead.
   */
  description?: string;
}

/**
 * A list of labelled bars, each as wide as its score, with the score beside it.
 *
 * Shared by the overview's pillar scores and every pillar tab's metrics, so a
 * 7 is the same length in both places. The caller formats `display` because
 * the two disagree on scale: the overview prints pillars out of 100, a pillar
 * tab prints metrics out of 10 the way the workbook does.
 */
@Component({
  selector: 'sc-score-bars',
  imports: [InfoTip, TruncatedTooltip],
  templateUrl: './score-bars.html',
  styleUrl: './score-bars.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScoreBars {
  readonly bars = input.required<readonly ScoreBar[]>();
  /** The list's accessible name. */
  readonly label = input.required<string>();

  /**
   * How much of the track a bar fills, as a percentage of the 0 to 10 scale.
   *
   * Clamped because the scale is the workbook's promise rather than a
   * constraint anywhere, and a bar wider than its track would push the score
   * out of the card.
   */
  protected barWidth(score: number): number {
    return Math.min(Math.max(score * 10, 0), 100);
  }
}
