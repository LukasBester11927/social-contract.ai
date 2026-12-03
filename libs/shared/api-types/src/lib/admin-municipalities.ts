import type { MetricImportResponse } from './metric-import';
import type { Page } from './pagination';

/**
 * The register as its administrators see it.
 *
 * Wider than {@link MunicipalityCard}, which is what the public list and the
 * dashboards render: this adds the unpublished rows, the contact and
 * geography columns nobody has been shown yet, and the two counts the delete
 * guard is written against. Nothing here is gated, because everything that
 * can reach it is already an admin.
 *
 * `indexScopeSlug` is the row's `index_scope`, which is what every score,
 * reading and action plan actually hangs off. It is nullable because the
 * column allows it: a municipality seeded before the scope loop, or one whose
 * scope was removed by hand, is a state the type has to be able to describe,
 * and it is exactly the state that makes a spreadsheet upload fail.
 */
export interface AdminMunicipalityRecord {
  id: string;
  /** `demarcation_code`, for example CPT or WC015. Set once, at creation. */
  demarcationCode: string;
  name: string;
  /** Derived from the name. Part of the public URL, so it never changes. */
  slug: string;
  province: {
    id: string;
    code: string;
    abbreviation: string;
    name: string;
  };
  type: {
    id: string;
    code: string;
    name: string;
    shortLabel: string;
  };
  /** The district a local municipality falls under. Null for metros and districts. */
  district: { id: string; code: string; name: string } | null;
  seatTown: string | null;
  websiteUrl: string | null;
  mapUrl: string | null;
  latitude: number | null;
  longitude: number | null;
  population: number | null;
  householdCount: number | null;
  summary: string | null;
  /** False keeps the row out of every public list and every dashboard. */
  isPublished: boolean;
  /** The municipal `index_scope.slug`. Null when the row has no scope at all. */
  indexScopeSlug: string | null;
  /**
   * Readings recorded against its scope, across every period.
   *
   * On screen it answers "has anybody uploaded anything for this one yet".
   * It is also half of what makes a delete refusable, the other half being
   * `scoreCount`: deleting a municipality cascades through `index_scope` to
   * both tables, so a row with either is a 409 rather than a silent wipe.
   */
  metricValueCount: number;
  /** Published and draft SCI scores against its scope. */
  scoreCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminMunicipalityListQuery {
  /** Matches a name or a demarcation code, case insensitively. */
  search?: string;
  /** Province codes or two-letter abbreviations, comma separated. */
  province?: string;
  /** Municipality type codes, comma separated. */
  type?: string;
  /** `published` or `draft`. Omitted means both. */
  status?: string;
  page?: number;
  pageSize?: number;
}

export type AdminMunicipalityListResponse = Page<AdminMunicipalityRecord>;

/**
 * The fields `POST /api/admin/municipalities` accepts.
 *
 * Sent as `multipart/form-data`, because the spreadsheet of readings comes
 * with it. Every field below therefore arrives as a string and is coerced by
 * the Zod schema; this interface describes what the values mean, not their
 * wire type.
 *
 * The spreadsheet is the optional `data` part, `.xlsx`, `.xlsm` or `.csv`,
 * with the same columns `POST /api/admin/municipalities/:code/metrics/import`
 * reads. It is not described below, because a file is not a field.
 */
export interface AdminMunicipalityCreateRequest {
  name: string;
  /** Upper-cased by the schema. Unique, and fixed once the row exists. */
  demarcationCode: string;
  /** `province.code` or its two-letter abbreviation. */
  province: string;
  /** `municipality_type.code`, for example `local`, `district` or `metro`. */
  type: string;
  /** Derived from the name when omitted. Must be unique. */
  slug?: string;
  /** The district's demarcation code, for a local municipality. */
  district?: string;
  seatTown?: string;
  websiteUrl?: string;
  mapUrl?: string;
  /** -90 to 90. */
  latitude?: number;
  /** -180 to 180. */
  longitude?: number;
  population?: number;
  householdCount?: number;
  summary?: string;
  /** Defaults to false, so a half-filled register entry is never live. */
  isPublished?: boolean;
  /**
   * The first and last day the attached spreadsheet covers, inclusive, as
   * `YYYY-MM-DD`.
   *
   * Required when a spreadsheet is attached and meaningless without one. An
   * import writes, and writing readings into whichever period happened to be
   * newest is the kind of default that is only noticed months later.
   */
  periodStart?: string;
  periodEnd?: string;
}

/**
 * The fields `PATCH /api/admin/municipalities/:id` accepts.
 *
 * JSON, not multipart: there is no file here. Uploading readings for a
 * municipality that already exists is
 * `POST /api/admin/municipalities/:code/metrics/import`, which answers with a
 * row-by-row verdict a PATCH has no room for.
 *
 * Every field is optional and at least one has to be present. `seatTown`,
 * `websiteUrl`, `mapUrl`, `latitude`, `longitude`, `population`,
 * `householdCount`, `summary` and `district` take null to clear them.
 *
 * Neither `demarcationCode` nor `slug` is here. Both are public identifiers:
 * the code is what `/dashboard/:code` carries and the slug is what the index
 * scope and the eventual profile page are addressed by, so a link already
 * handed out has to keep working. Correcting either means creating the row
 * again.
 */
export interface AdminMunicipalityUpdateRequest {
  name?: string;
  province?: string;
  type?: string;
  district?: string | null;
  seatTown?: string | null;
  websiteUrl?: string | null;
  mapUrl?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  population?: number | null;
  householdCount?: number | null;
  summary?: string | null;
  isPublished?: boolean;
}

/**
 * What creating a municipality answers with.
 *
 * Two parts, because the request does two things and either can go its own
 * way. The row is written first and kept whatever the spreadsheet turns out
 * to say: the demarcation details somebody typed are worth keeping, and a
 * rejected file is corrected and sent again rather than retyped.
 *
 * `import` is null when no spreadsheet was attached. When one was, it is the
 * same verdict the standalone import endpoint returns, `rejected` included,
 * so the screen can show which rows were refused and why.
 */
export interface AdminMunicipalityCreateResponse {
  municipality: AdminMunicipalityRecord;
  import: MetricImportResponse | null;
}
