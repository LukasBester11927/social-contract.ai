import type {
  EnquiryListResponse,
  EnquiryRecord,
} from '@social-contracts/shared/api-types';
import type { SQL } from 'drizzle-orm';
import { and, count, desc, eq, ilike, inArray, ne, or } from 'drizzle-orm';
import { db } from '../db/client';
import { contactEnquiry, municipality, users } from '../db/schema';
import { NotFoundError } from '../errors/http-error';
import type { EnquiryListInput, EnquiryUpdateInput } from './enquiries.schemas';

/** The columns every enquiry read needs, joined to the two optional owners. */
const projection = {
  id: contactEnquiry.id,
  fullName: contactEnquiry.fullName,
  email: contactEnquiry.email,
  phone: contactEnquiry.phone,
  organisation: contactEnquiry.organisation,
  subject: contactEnquiry.subject,
  message: contactEnquiry.message,
  enquiryType: contactEnquiry.enquiryType,
  sourcePage: contactEnquiry.sourcePage,
  status: contactEnquiry.status,
  respondedAt: contactEnquiry.respondedAt,
  createdAt: contactEnquiry.createdAt,
  municipalityCode: municipality.demarcationCode,
  municipalityName: municipality.name,
  responderEmail: users.email,
  responderDisplayName: users.displayName,
};

/**
 * One selected row. Spelled out rather than inferred because the two left
 * joins make four of these columns nullable, and a mapped type over
 * `projection` loses that.
 */
interface Row {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  organisation: string | null;
  subject: string | null;
  message: string;
  enquiryType: string | null;
  sourcePage: string | null;
  status: string;
  respondedAt: Date | null;
  createdAt: Date;
  municipalityCode: string | null;
  municipalityName: string | null;
  responderEmail: string | null;
  responderDisplayName: string | null;
}

function toRecord(row: Row): EnquiryRecord {
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    phone: row.phone,
    organisation: row.organisation,
    subject: row.subject,
    message: row.message,
    enquiryType: row.enquiryType,
    municipality: row.municipalityCode
      ? { code: row.municipalityCode, name: row.municipalityName as string }
      : null,
    sourcePage: row.sourcePage,
    status: row.status,
    respondedBy: row.responderEmail
      ? {
          email: row.responderEmail,
          displayName: row.responderDisplayName,
        }
      : null,
    respondedAt: row.respondedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * The enquiry queue, oldest problem first.
 *
 * Ordered newest first, which is what a queue that people actually work needs:
 * the thing that arrived this morning is the thing somebody is asking about.
 *
 * Archived enquiries are hidden unless asked for by name. An archive that
 * still fills the default view is not an archive.
 *
 * @param input Validated filters and paging.
 * @returns One page of enquiries with the responder resolved.
 */
export async function listEnquiries(
  input: EnquiryListInput,
): Promise<EnquiryListResponse> {
  const clauses: SQL[] = [];

  if (input.status) {
    clauses.push(inArray(contactEnquiry.status, input.status));
  } else {
    clauses.push(ne(contactEnquiry.status, 'archived'));
  }

  if (input.search) {
    const term = `%${input.search}%`;
    clauses.push(
      or(
        ilike(contactEnquiry.fullName, term),
        ilike(contactEnquiry.email, term),
        ilike(contactEnquiry.subject, term),
        ilike(contactEnquiry.message, term),
      ) as SQL,
    );
  }

  const where = and(...clauses) as SQL;
  const offset = (input.page - 1) * input.pageSize;

  const [rows, [totals]] = await Promise.all([
    db
      .select(projection)
      .from(contactEnquiry)
      .leftJoin(municipality, eq(municipality.id, contactEnquiry.municipalityId))
      .leftJoin(users, eq(users.id, contactEnquiry.respondedByUserId))
      .where(where)
      .orderBy(desc(contactEnquiry.createdAt))
      .limit(input.pageSize)
      .offset(offset),
    db.select({ total: count() }).from(contactEnquiry).where(where),
  ]);

  const totalItems = totals?.total ?? 0;

  return {
    items: rows.map(toRecord),
    meta: {
      page: input.page,
      pageSize: input.pageSize,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / input.pageSize)),
    },
  };
}

/**
 * Move an enquiry through the queue.
 *
 * The responder and the timestamp come from the access token, never from the
 * request body. Moving to `responded` stamps both; moving away from it clears
 * them, so an enquiry reopened by mistake does not keep claiming somebody
 * answered it.
 *
 * @param id The enquiry being worked.
 * @param input The new status.
 * @param userId The admin making the change, from `req.auth`.
 * @throws NotFoundError When no enquiry has that id.
 */
export async function updateEnquiry(
  id: string,
  input: EnquiryUpdateInput,
  userId: string,
): Promise<EnquiryRecord> {
  const responded = input.status === 'responded';

  const [updated] = await db
    .update(contactEnquiry)
    .set({
      status: input.status,
      respondedByUserId: responded ? userId : null,
      respondedAt: responded ? new Date() : null,
    })
    .where(eq(contactEnquiry.id, id))
    .returning({ id: contactEnquiry.id });

  if (!updated) {
    throw new NotFoundError(`No enquiry with id ${id}`);
  }

  // Read back through the same projection so the response shape matches the
  // list exactly. Two shapes for one resource is how clients end up with two
  // parsers.
  const [row] = await db
    .select(projection)
    .from(contactEnquiry)
    .leftJoin(municipality, eq(municipality.id, contactEnquiry.municipalityId))
    .leftJoin(users, eq(users.id, contactEnquiry.respondedByUserId))
    .where(eq(contactEnquiry.id, id))
    .limit(1);

  return toRecord(row);
}
