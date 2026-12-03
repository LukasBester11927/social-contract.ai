import type { Page } from './pagination';

/**
 * A contact form submission, as the admin queue sees it.
 *
 * Everything the submitter typed, plus who has picked it up. The public
 * endpoint that creates these returns only an id, so this is the first place
 * the message itself is readable, and it is behind an analyst role for that
 * reason: it holds names, email addresses and phone numbers.
 */
export interface EnquiryRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  organisation: string | null;
  subject: string | null;
  message: string;
  enquiryType: string | null;
  /** The municipality the enquiry is about, when one was named. */
  municipality: { code: string; name: string } | null;
  sourcePage: string | null;
  /** `new`, `read`, `responded` or `archived`. */
  status: string;
  respondedBy: { email: string; displayName: string | null } | null;
  respondedAt: string | null;
  createdAt: string;
}

export interface EnquiryListQuery {
  /** Statuses, comma separated. Defaults to everything except archived. */
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface EnquiryUpdateRequest {
  status: string;
}

export type EnquiryListResponse = Page<EnquiryRecord>;
