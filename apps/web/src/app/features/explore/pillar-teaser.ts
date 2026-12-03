import type { PillarLookup, PillarScore } from '@social-contracts/shared/api-types';
import { bandColour, toDisplayScore } from '../../core/score-scale';

/** One pillar as a public page lists it: scored, or named with its bar locked. */
export interface PillarTeaserRow {
  readonly code: string;
  readonly name: string;
  /** The register's definition, for the info tooltip. Null until the lookups load. */
  readonly description: string | null;
  /** Out of 100. Null on a locked row. */
  readonly score: number | null;
  /** Bar width in per cent. On a locked row it is decoration, not data. */
  readonly width: number;
  readonly colour: string;
  readonly locked: boolean;
}

/**
 * Widths for the locked bars, in per cent.
 *
 * They sit under a blur beside a lock and only need to look like a column of
 * different scores. Fixed rather than random so the rows do not reshuffle on
 * every change detection pass.
 */
const LOCKED_WIDTHS = [72, 58, 84, 63, 47, 78, 55, 69, 61, 74];

/**
 * The pillars a public page lists: the ones the response scored, then every
 * other pillar of the index by name, locked.
 *
 * The API decides how many pillars an anonymous visitor sees and sends only
 * those, so this never hides a score it was given. The locked names come from
 * the lookups, which makes them the index's real pillars rather than
 * placeholder copy, and that is what tells a visitor what signing in opens.
 *
 * @param shown The response's `pillars`. Null or empty locks every row.
 * @param catalogue `LookupsService.pillars`, empty until it loads. While it
 *   is, only the scored rows come back, and they come back with no
 *   description.
 * @returns Scored rows first, in the response's order, then locked rows in
 *   the catalogue's order. Empty when there is nothing of either.
 */
export function pillarTeaserRows(
  shown: readonly PillarScore[] | null,
  catalogue: readonly PillarLookup[],
): PillarTeaserRow[] {
  const definitions = new Map(
    catalogue.map((pillar) => [pillar.code, pillar.description]),
  );

  const scored = (shown ?? []).map((entry): PillarTeaserRow => ({
    code: entry.pillar.code,
    name: entry.pillar.name,
    description: definitions.get(entry.pillar.code) ?? null,
    score: toDisplayScore(entry.score),
    width: toDisplayScore(entry.score),
    colour: bandColour(entry.band?.colourToken ?? ''),
    locked: false,
  }));
  const seen = new Set(scored.map((row) => row.code));

  const locked = catalogue
    .filter((pillar) => !seen.has(pillar.code))
    .map((pillar, i): PillarTeaserRow => ({
      code: pillar.code,
      name: pillar.name,
      description: pillar.description,
      score: null,
      width: LOCKED_WIDTHS[i % LOCKED_WIDTHS.length],
      colour: 'var(--sc-blue-300)',
      locked: true,
    }));

  return [...scored, ...locked];
}
