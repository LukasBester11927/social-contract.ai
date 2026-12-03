/** A score's movement since the previous period, as a public page labels it. */
export interface ScoreMovement {
  /** "+4.2%", "-1.0%" or "No change". */
  readonly label: string;
  readonly icon: 'trending_up' | 'trending_down' | 'trending_flat';
  /** Null for no change, which is neither colour. */
  readonly up: boolean | null;
}

/**
 * The movement for `StatsScore.changePercent`.
 *
 * @returns Null when there is no previous score to compare with, which the
 *   API also sends for a previous score of 0.
 */
export function scoreMovement(changePercent: number | null): ScoreMovement | null {
  if (changePercent === null) return null;
  if (changePercent === 0)
    return { label: 'No change', icon: 'trending_flat', up: null };

  return {
    label: `${changePercent > 0 ? '+' : '-'}${Math.abs(changePercent).toFixed(1)}%`,
    icon: changePercent > 0 ? 'trending_up' : 'trending_down',
    up: changePercent > 0,
  };
}
