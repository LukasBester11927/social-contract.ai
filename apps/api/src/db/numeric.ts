/**
 * Helpers for reading Postgres `numeric` columns.
 *
 * `node-postgres` hands `numeric` back as a string. Not a quirk to work
 * around: `numeric` is arbitrary precision and a double cannot hold every
 * value it can store, so the driver will not lose digits on your behalf.
 * Converting is left to the caller.
 *
 * Everything this schema stores in a `numeric` is a two-decimal score, a
 * four-decimal weight or a six-decimal coordinate. All of them sit
 * comfortably inside what a double represents exactly, so converting once at
 * the query boundary is safe, and it keeps every consumer from having to
 * remember. The alternative, letting the strings through, is worse than it
 * looks: `"7.50" >= band.minScore` compares character by character and
 * quietly gives the wrong answer.
 */

/**
 * Read a `numeric` column as a number, preserving null.
 */
export function toNumber(value: string | null): number | null {
  return value === null ? null : Number(value);
}

/**
 * Read an aggregate as a number rounded to two decimals.
 *
 * `avg()` returns full precision, so the mean of three scores comes back as
 * something like `6.6333333333333333`. The client renders that figure beside
 * stored scores that are two decimals by definition, and the mismatch shows.
 */
export function toRoundedNumber(value: string | null): number | null {
  return value === null ? null : Number(Number(value).toFixed(2));
}
