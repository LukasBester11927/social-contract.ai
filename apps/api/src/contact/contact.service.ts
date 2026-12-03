import { and, count, eq, gt } from 'drizzle-orm';
import type { RequestContext } from '../auth/tokens.service';
import { env } from '../config/env';
import { db } from '../db/client';
import { contactEnquiry, municipality } from '../db/schema';
import { TooManyRequestsError, ValidationError } from '../errors/http-error';
import { mailer } from '../mail/mailer';
import {
  contactEnquiryEmail,
  type ContactEnquiryEmailInput,
} from '../mail/templates/contact-enquiry-email';
import type { ContactEnquiryInput } from './contact.schemas';

/** A stored enquiry, with everything {@link forwardEnquiry} needs to mail it. */
export type RecordedEnquiry = ContactEnquiryEmailInput;

/**
 * Matches the registration limiter in `auth/login-attempts.ts`. Any
 * unauthenticated POST that writes a row needs one of these, whether or not
 * the write itself is expensive.
 *
 * Five an hour is more than a person filling in a form will ever need and
 * not enough for anything automated to be worth the effort.
 */
const LIMIT = { max: 5, windowMinutes: 60 } as const;

/**
 * Refuse a submission when this address is over the hourly limit.
 *
 * The count runs against `contact_enquiry`, not the auth attempt log.
 * That log's `kind` column is constrained to `login` and `register`, and
 * widening it would put contact traffic and sign-in traffic on the same
 * ninety-day purge schedule for no reason. The enquiries are already the
 * record of who submitted what and when.
 *
 * Worth knowing: there is no index on `submitted_ip`, so this leans on
 * `idx_contact_enquiry_created` for the time range and filters from there.
 * Fine at form volumes, not fine if the endpoint ever gets hammered.
 *
 * @throws TooManyRequestsError Carrying a `Retry-After` the client can act
 *   on, not a bare refusal.
 */
async function assertNotFlooding(ip: string | undefined): Promise<void> {
  // No IP, nothing to count against. `trust proxy` is set in app.ts, so
  // behind the load balancer this is the real client address.
  if (!ip) {
    return;
  }

  const since = new Date(Date.now() - LIMIT.windowMinutes * 60_000);

  const [row] = await db
    .select({ total: count() })
    .from(contactEnquiry)
    .where(
      and(eq(contactEnquiry.submittedIp, ip), gt(contactEnquiry.createdAt, since)),
    );

  if ((row?.total ?? 0) < LIMIT.max) {
    return;
  }

  throw new TooManyRequestsError(
    'Too many enquiries from this address. Please try again later.',
    LIMIT.windowMinutes * 60,
  );
}

/**
 * Look up the municipality behind a demarcation code.
 *
 * A code that resolves to nothing is the submitter's typo, not a fault, so it
 * comes back as a 422 against the field they can fix. Passing it through
 * would instead produce a foreign key violation on insert, which reaches the
 * user as a 500 and tells them nothing.
 */
async function resolveMunicipality(
  code: string,
): Promise<{ id: string; code: string; name: string }> {
  const [row] = await db
    .select({
      id: municipality.id,
      code: municipality.demarcationCode,
      name: municipality.name,
    })
    .from(municipality)
    .where(eq(municipality.demarcationCode, code))
    .limit(1);

  if (!row) {
    throw new ValidationError({
      municipalityCode: [`No municipality with code ${code}`],
    });
  }

  return row;
}

/**
 * Record a contact form submission.
 *
 * `status` is left to its `new` default and the `responded_*` columns stay
 * null. Those belong to whoever works the queue, not to the submitter.
 *
 * @param ctx Supplies the IP, which is both counted against the limit and
 *   written to the row.
 * @returns The stored enquiry, ready for {@link forwardEnquiry}. Its id is
 *   the reference the submitter is shown.
 * @throws TooManyRequestsError When this IP is over the hourly limit.
 * @throws ValidationError When `municipalityCode` does not resolve.
 */
export async function createEnquiry(
  input: ContactEnquiryInput,
  ctx: RequestContext,
): Promise<RecordedEnquiry> {
  await assertNotFlooding(ctx.ip);

  const place = input.municipalityCode
    ? await resolveMunicipality(input.municipalityCode)
    : null;

  const [row] = await db
    .insert(contactEnquiry)
    .values({
      fullName: input.fullName,
      email: input.email,
      phone: input.phone ?? null,
      organisation: input.organisation ?? null,
      subject: input.subject ?? null,
      message: input.message,
      enquiryType: input.enquiryType ?? null,
      municipalityId: place?.id ?? null,
      sourcePage: input.sourcePage ?? null,
      consentGiven: input.consentGiven,
      submittedIp: ctx.ip ?? null,
    })
    .returning({ id: contactEnquiry.id, createdAt: contactEnquiry.createdAt });

  return {
    id: row.id,
    fullName: input.fullName,
    email: input.email,
    phone: input.phone ?? null,
    organisation: input.organisation ?? null,
    subject: input.subject ?? null,
    message: input.message,
    enquiryType: input.enquiryType ?? null,
    municipality: place ? { code: place.code, name: place.name } : null,
    sourcePage: input.sourcePage ?? null,
    createdAt: row.createdAt,
  };
}

/**
 * Mail a stored enquiry to `CONTACT_ENQUIRY_EMAIL`, and stamp `emailed_at`
 * once the relay has taken it.
 *
 * Kept apart from {@link createEnquiry} for the reason `forwardFeedback` is:
 * the visitor's enquiry is safe the moment the row exists, and a relay that
 * is down afterwards is ours to deal with. Failing the request then would only
 * get the same enquiry sent twice.
 *
 * @returns False when no address is configured, so nothing was sent. True
 *   once the message has been handed to the relay.
 * @throws Error Whatever the mailer throws when the send fails. `emailed_at`
 *   stays null in that case.
 */
export async function forwardEnquiry(enquiry: RecordedEnquiry): Promise<boolean> {
  const to = env().CONTACT_ENQUIRY_EMAIL;
  if (!to) {
    return false;
  }

  await mailer().send(contactEnquiryEmail(to, enquiry));

  await db
    .update(contactEnquiry)
    .set({ emailedAt: new Date() })
    .where(eq(contactEnquiry.id, enquiry.id));

  return true;
}
