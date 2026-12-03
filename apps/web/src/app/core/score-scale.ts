import type { ScoreBandLookup } from '@social-contracts/shared/api-types';

/**
 * The one place the 0-to-10 scale becomes the 0-to-100 scale.
 *
 * The database and the API both speak 0 to 10 (`chk_sci_score_range` and four
 * sibling constraints cap every score there). Multiplying by 10 for display is
 * a front-end concern, so it happens here and nowhere else: Swartland is
 * stored and returned as 6.80 and rendered as 68.
 */
export function toDisplayScore(score: number): number {
  return Math.round(score * 10);
}

/**
 * A band's bounds as a display range, e.g. "75 to 84".
 *
 * `maxScore` is floored rather than rounded. The stored upper bounds are 8.49,
 * 7.49 and 5.99, and rounding 8.49 up gives 85, which is the bottom of the
 * next band: the legend would then show two bands both starting at 85.
 */
export function bandDisplayRange(band: ScoreBandLookup): string {
  return `${toDisplayScore(band.minScore)} to ${Math.floor(band.maxScore * 10)}`;
}

/**
 * The `score_band.colour_token` values the theme defines a colour for.
 *
 * An allow-list rather than interpolating the token into a property name: an
 * unrecognised token would then resolve to an undefined custom property and
 * paint nothing, which is a colourless badge with no clue as to why.
 */
const BAND_COLOUR_TOKENS = new Set(['green-700', 'green-500', 'amber-500', 'red-500']);

/**
 * The CSS colour for a band, as a `var()` so the theme stays the only place
 * colours are chosen.
 *
 * @param colourToken `score_band.colour_token`, a name such as `amber-500`.
 * @returns The brand blue for a token the theme has no colour for, so a new
 *   band added by an analyst is drawn plainly rather than invisibly.
 */
export function bandColour(colourToken: string): string {
  return BAND_COLOUR_TOKENS.has(colourToken)
    ? `var(--sc-band-${colourToken})`
    : 'var(--sc-blue-600)';
}

/**
 * The band a score on the 0-to-10 scale falls in.
 *
 * Compares against `minScore` only, taking the highest band the score clears,
 * which is the rule the API's own banding uses. Checking `maxScore` too would
 * drop a score of 8.495 between `Strong` (to 8.49) and `Exceptional` (from
 * 8.50) and leave it with no band at all.
 *
 * @param bands In any order; `LookupsService.scoreBands` is empty until it loads.
 * @returns Undefined for a null score, and while `bands` is still empty.
 */
export function bandForScore(
  score: number | null,
  bands: readonly ScoreBandLookup[],
): ScoreBandLookup | undefined {
  if (score === null) return undefined;
  return [...bands]
    .sort((a, b) => b.minScore - a.minScore)
    .find((band) => score >= band.minScore);
}
