import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  inet,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { citext } from './_custom-types';
import { municipality } from './municipality';
import { users } from './users';

/**
 * One contact form submission.
 *
 * Written before the team is mailed about it, and the record either way.
 * `emailed_at` is stamped only once the relay has accepted that message, so a
 * null there means the team never heard: `CONTACT_ENQUIRY_EMAIL` was not set,
 * or the send failed. It is the list to resend from, exactly as on
 * `citizen_feedback`.
 */
export const contactEnquiry = pgTable(
  'contact_enquiry',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    fullName: varchar('full_name', { length: 150 }).notNull(),
    email: citext('email').notNull(),
    phone: varchar('phone', { length: 30 }),
    organisation: varchar('organisation', { length: 150 }),
    subject: varchar('subject', { length: 200 }),
    message: text('message').notNull(),
    enquiryType: varchar('enquiry_type', { length: 50 }),
    municipalityId: uuid('municipality_id').references(() => municipality.id, {
      onDelete: 'set null',
    }),
    sourcePage: varchar('source_page', { length: 255 }),
    consentGiven: boolean('consent_given').notNull().default(false),
    submittedIp: inet('submitted_ip'),
    status: varchar('status', { length: 20 }).notNull().default('new'),
    respondedByUserId: uuid('responded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    emailedAt: timestamp('emailed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_contact_enquiry_status').on(
      table.status,
      table.createdAt.desc().nullsFirst(),
    ),
    index('idx_contact_enquiry_created').on(table.createdAt.desc().nullsFirst()),
    check(
      'chk_contact_enquiry_status',
      sql`${table.status} IN ('new', 'read', 'responded', 'archived')`,
    ),
    check(
      'chk_contact_enquiry_type',
      sql`${table.enquiryType} IS NULL OR ${table.enquiryType} IN ('general', 'data', 'media', 'partnership')`,
    ),
  ],
);

export type ContactEnquiry = typeof contactEnquiry.$inferSelect;
export type NewContactEnquiry = typeof contactEnquiry.$inferInsert;
