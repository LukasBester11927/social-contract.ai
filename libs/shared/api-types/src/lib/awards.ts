/**
 * The Awards page: categories, each with its winners for a period.
 *
 * Winners are stored, not worked out on read. Last year's award should not
 * change when this year's scores land, and the citation is written by a
 * person.
 */
export interface AwardWinner {
  placement: number;
  municipality: {
    code: string;
    name: string;
    slug: string;
    seatTown: string | null;
    type: {
      code: string;
      /** Local, District or Metro. */
      shortLabel: string;
    };
  };
  /**
   * The municipality's own province, not the one the award was given in.
   *
   * The two are the same for a provincial award. For a national one
   * `municipality_award.province_id` is null, and a winner card with no
   * province on it is missing the thing that places the municipality.
   */
  province: { abbreviation: string; name: string };
  citation: string | null;
  /**
   * Where to fetch the banner from, already resolved by the API. Null when the
   * award has no banner.
   *
   * A URL rather than the storage key it used to be. The bucket is private,
   * so no client can turn a key into something fetchable, and the API is the
   * only place that knows whether an object is served from the CDN or behind
   * a signature.
   */
  bannerUrl: string | null;
  /** The municipality's SCI for this period, when it has one. */
  score: number | null;
  /**
   * The band that score falls in, for the colour of the card's meter. Null
   * whenever `score` is, and also when a score was published before the
   * banding rules were applied to it.
   */
  band: {
    code: string;
    name: string;
    colourToken: string;
  } | null;
  /**
   * Where the winner sits in the national ranking. Shown on the card beside
   * the award itself, because "best in the Free State" reads differently at
   * 43rd nationally than at 4th. Null until a ranking has been computed.
   */
  nationalRank: number | null;
}

export interface AwardCategoryResult {
  code: string;
  name: string;
  description: string | null;
  /** `national`, `provincial` or `type`. Says what the award compares within. */
  scopeBasis: string;
  winners: AwardWinner[];
}

export interface AwardsResponse {
  period: { id: string; label: string } | null;
  categories: AwardCategoryResult[];
}
