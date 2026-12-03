import { z } from 'zod';

/**
 * Trim first, then validate. The order is not cosmetic.
 *
 * A Zod chain runs left to right, so `z.email().trim()` checks the raw
 * string and only trims what survives. `"thandi@example.co.za "` fails,
 * with a trailing space nobody can see in the input box. Pasting from a
 * contact card and iOS autocomplete both add one.
 *
 * `auth/auth.schemas.ts` has the same rule for the same reason. Worth
 * collapsing into one shared definition if a third endpoint needs it.
 */
const email = z.string().trim().pipe(z.email('Enter a valid email address').max(254));

export const contactEnquirySchema = z.object({
  fullName: z.string().trim().min(2, 'Please give your name').max(150),
  email,
  // Loose on purpose. South African numbers arrive as 0821234567,
  // +27 82 123 4567 and (082) 123-4567, and rejecting any of those to enforce
  // a format helps nobody. The column is varchar(30).
  phone: z.string().trim().max(30).optional(),
  organisation: z.string().trim().max(150).optional(),
  subject: z.string().trim().max(200).optional(),
  message: z.string().trim().min(10, 'Please tell us a little more').max(5000),
  // These four are the whole of chk_contact_enquiry_type. Add a fifth here
  // without adding it to the constraint and the insert fails at the database,
  // which surfaces as a 500 on a form the user filled in correctly.
  enquiryType: z.enum(['general', 'data', 'media', 'partnership']).optional(),
  municipalityCode: z
    .string()
    .trim()
    .min(2)
    .max(10)
    .regex(/^[A-Za-z0-9]+$/, 'Not a valid demarcation code')
    .transform((value) => value.toUpperCase())
    .optional(),
  sourcePage: z.string().trim().max(255).optional(),
  /**
   * `z.literal(true)`, so a false makes it a validation error and never a
   * stored row with `consent_given = false`. Under POPIA the lawful basis for
   * keeping someone's name, email and phone number is their consent, so a
   * submission without it is not a record we are entitled to hold.
   */
  consentGiven: z.literal(true, {
    message: 'Please accept the privacy notice to continue',
  }),
});

export type ContactEnquiryInput = z.infer<typeof contactEnquirySchema>;
