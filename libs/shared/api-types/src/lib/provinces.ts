/**
 * One province, as both Provincial Reports and the Awards page need it.
 *
 * The two screens read different fields of the same row: Provincial Reports
 * uses the rank, the count and the average, while the "Top municipality per
 * province" award card uses `topMunicipality`. One endpoint covers both:
 * same nine rows, same GROUP BY.
 */
export interface TopMunicipality {
  code: string;
  name: string;
  slug: string;
  score: number;
  band: { code: string; name: string; colourToken: string } | null;
}

export interface ProvinceStats {
  id: string;
  code: string;
  abbreviation: string;
  name: string;
  slug: string;

  /** Published municipalities in this province, scored or not. */
  municipalityCount: number;
  /** How many of those have a published score for this period. */
  scoredMunicipalityCount: number;

  /**
   * The province's own SCI, from its `provincial` index_scope row. This is
   * the client's provincial assessment, not a mean of its municipalities.
   */
  score: number | null;
  band: { code: string; name: string; colourToken: string } | null;
  /** Position among the nine provinces by `score`. Null when unscored. */
  rank: number | null;

  /**
   * The unweighted mean of this province's municipal scores. Deliberately
   * separate from `score`: a province with two strong metros and twelve weak
   * local municipalities has a very different mean than assessed score, and
   * the design shows both.
   */
  averageMunicipalScore: number | null;

  topMunicipality: TopMunicipality | null;
}

export interface ProvinceStatsResponse {
  period: { id: string; label: string } | null;
  provinces: ProvinceStats[];
}
