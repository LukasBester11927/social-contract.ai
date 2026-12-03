/**
 * A map pin. Everything the Explore map needs to draw a marker and colour it,
 * with nothing extra: this comes back as one array covering every
 * municipality that has coordinates, so each field costs about 250 times what
 * it looks like.
 */
export interface MunicipalityPin {
  code: string;
  name: string;
  slug: string;
  latitude: number;
  longitude: number;
  provinceAbbreviation: string;
  typeShortLabel: string;
  /** Null when unscored for the selected period. The pin still renders, greyed. */
  score: number | null;
  band: { code: string; colourToken: string } | null;
}

export interface MunicipalityGeoResponse {
  period: { id: string; label: string } | null;
  pins: MunicipalityPin[];
}
