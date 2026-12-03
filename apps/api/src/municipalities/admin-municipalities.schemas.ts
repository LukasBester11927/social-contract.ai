import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@social-contracts/shared/api-types';
import { z } from 'zod';
import {
  clearableNumber,
  clearableText,
  formBoolean,
  isoDate,
  optionalText,
} from '../validation/form-fields';
import { slugify } from '../validation/slug';

const csv = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.string()).min(1, 'Provide at least one value'));

/**
 * Filters and paging for the register's management list.
 *
 * `status` defaults to both rather than to `published`, for the reason the
 * publication list has the same default: the unpublished rows are half of
 * why this screen exists alongside `GET /municipalities`, which only ever
 * serves live ones.
 */
export const adminMunicipalityListSchema = z.object({
  search: z.string().trim().min(2).max(100).optional(),
  province: csv.optional(),
  type: csv.optional(),
  status: z.enum(['published', 'draft']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
});

export const municipalityIdSchema = z.object({
  id: z.uuid('Not a valid municipality id'),
});

/**
 * A demarcation code as the register stores it: alphanumeric, upper case.
 *
 * The same rule `municipalityCodeSchema` applies to the path segment, so a
 * code typed into the form and a code pasted into a URL cannot disagree
 * about what is acceptable.
 */
const demarcationCode = z
  .string()
  .trim()
  .min(2)
  .max(10)
  .regex(/^[A-Za-z0-9]+$/, 'Letters and digits only, for example WC015')
  .transform((value) => value.toUpperCase());

/**
 * Coordinates are checked here as well as by the check constraints.
 *
 * Not belt and braces for its own sake: `chk_municipality_latitude` produces
 * a 500 with the message withheld, and a transposed pair of coordinates is
 * an ordinary typo that deserves "Latitude runs from -90 to 90" against the
 * field.
 */
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);

/** A count of people or households. Zero is meaningful, negative is not. */
const wholeCount = z.number().int().min(0).max(2_000_000_000);

/**
 * Everything both the create and the update accept, with the update's
 * meaning: absent is "leave alone", and an empty value clears the column.
 *
 * Every one of these is nullable in the schema, so every one of them can be
 * cleared. The three that are not here, `demarcationCode`, `slug` and the
 * spreadsheet, are create-only for reasons given on
 * {@link municipalityCreateSchema}.
 */
const municipalityFields = {
  name: optionalText(z.string().min(2).max(150)),
  /** `province.code` or its abbreviation, resolved to an id by the service. */
  province: optionalText(z.string().max(10)),
  /** `municipality_type.code`, resolved to an id by the service. */
  type: optionalText(z.string().max(20)),
  /** The district's demarcation code. Empty clears the link. */
  district: clearableText(demarcationCode),
  seatTown: clearableText(z.string().max(150)),
  websiteUrl: clearableText(z.url('Give a full address, https://...').max(255)),
  mapUrl: clearableText(z.url('Give a full address, https://...').max(500)),
  latitude: clearableNumber(latitude),
  longitude: clearableNumber(longitude),
  population: clearableNumber(wholeCount),
  householdCount: clearableNumber(wholeCount),
  summary: clearableText(z.string().max(5000)),
  isPublished: formBoolean.optional(),
};

/**
 * Creating a municipality.
 *
 * Four fields are required: the name, the demarcation code, the province and
 * the type. Everything else describes the place rather than identifying it,
 * and a register entry with only those four is a usable one.
 *
 * `demarcationCode` and `slug` are set here and nowhere else. Both are
 * public identifiers, the code being what `/dashboard/:code` carries and the
 * slug what the index scope is addressed by, so correcting either means
 * creating the row again rather than breaking a link somebody already has.
 *
 * `isPublished` defaults to false. A municipality created live would appear
 * on the public register with no readings behind it, which is the one state
 * the picker cannot explain.
 *
 * `periodStart` and `periodEnd` come as a pair or not at all, and are
 * required when a spreadsheet is attached. The file is not visible to Zod, so
 * the route checks that last part rather than this schema refusing an import
 * with no period.
 */
export const municipalityCreateSchema = z
  .object({
    ...municipalityFields,
    name: z.string().trim().min(2).max(150),
    demarcationCode,
    province: z.string().trim().min(2).max(10),
    type: z.string().trim().min(2).max(20),
    /** Derived from the name when omitted. Unique across the register. */
    slug: optionalText(
      z
        .string()
        .max(150)
        .regex(/^[a-z0-9-]+$/, 'Lower case letters, digits and hyphens only'),
    ),
    isPublished: formBoolean.optional().default(false),
    /** The first day the attached spreadsheet covers, `YYYY-MM-DD`. */
    periodStart: optionalText(isoDate),
    /** The last day it covers, inclusive. */
    periodEnd: optionalText(isoDate),
  })
  .superRefine((value, ctx) => {
    if (value.periodStart && value.periodEnd) {
      if (value.periodEnd <= value.periodStart) {
        ctx.addIssue({
          code: 'custom',
          path: ['periodEnd'],
          message: 'The end date has to be after the start date',
        });
      }
    } else if (value.periodStart || value.periodEnd) {
      ctx.addIssue({
        code: 'custom',
        path: [value.periodStart ? 'periodEnd' : 'periodStart'],
        message: 'Give both the start and the end date',
      });
    }
  });

/**
 * Changing a municipality.
 *
 * At least one field is required, checked in the route so that the message
 * can mention the spreadsheet route as the other thing a caller might have
 * meant. A PATCH that silently does nothing and answers 200 is how a client
 * with a typo in a field name goes unnoticed.
 */
export const municipalityUpdateSchema = z.object(municipalityFields);

export type AdminMunicipalityListInput = z.infer<typeof adminMunicipalityListSchema>;
export type MunicipalityCreateInput = z.infer<typeof municipalityCreateSchema>;
export type MunicipalityUpdateInput = z.infer<typeof municipalityUpdateSchema>;

/** How long a municipality slug may be, matching the column. */
const SLUG_MAX_LENGTH = 150;

/**
 * The slug a new municipality gets.
 *
 * Derived from the name, with no random suffix, unlike a publication's.
 * Municipality names are unique in practice and the slug is read by people
 * ("cape-town", not "cape-town-k3f9zq"), so a collision is worth a 409 that
 * says which name is taken rather than two near-identical URLs nobody can
 * tell apart. An admin who really does need both passes `slug` explicitly.
 *
 * @param name The municipality name, already trimmed.
 * @returns At most 150 characters. Empty for a name with no letters or
 *   digits in it, which the caller turns into a 422 rather than storing.
 */
export function municipalitySlug(name: string): string {
  return slugify(name, SLUG_MAX_LENGTH);
}
