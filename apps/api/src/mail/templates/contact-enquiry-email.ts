import type { MailMessage } from '../mailer';
import { emailLayout, emailTimestamp, escapeHtml } from './layout';

/** What `contactEnquiryEmail` needs to say who asked what. */
export interface ContactEnquiryEmailInput {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  organisation: string | null;
  subject: string | null;
  message: string;
  /** The stored value, `general`, `data`, `media` or `partnership`. */
  enquiryType: string | null;
  /** Set when the enquiry named one, resolved from its demarcation code. */
  municipality: { code: string; name: string } | null;
  sourcePage: string | null;
  createdAt: Date;
}

/** How the inbox reads an enquiry type. The stored values mean nothing to a person. */
const ENQUIRY_TYPE_LABELS: Record<string, string> = {
  general: 'General',
  data: 'Data access',
  media: 'Media',
  partnership: 'Partnership',
};

/**
 * The forwarded copy of one contact form enquiry, for the team inbox.
 *
 * Everything in it but the reference and the date was typed by an anonymous
 * visitor, so every value in the HTML goes through `escapeHtml`. The mail's
 * own Subject is a header rather than HTML, and nodemailer encodes it, but it
 * is still prefixed so the inbox can tell a form enquiry from a sender who
 * titled theirs "Invoice overdue". The message keeps its line breaks, added
 * back as `<br>` after escaping and never before.
 *
 * Rows the visitor left blank are left out rather than printed empty. The
 * form asks for a phone number and a subject, but the API does not insist on
 * either, and "Phone: " with nothing after it reads like a lost field.
 *
 * `replyTo` is the sender, so answering the mail answers them.
 *
 * @param to The configured `CONTACT_ENQUIRY_EMAIL`.
 */
export function contactEnquiryEmail(
  to: string,
  enquiry: ContactEnquiryEmailInput,
): MailMessage {
  const from = `${enquiry.fullName} <${enquiry.email}>`;
  const received = emailTimestamp(enquiry.createdAt);

  const details: [string, string | null][] = [
    ['From', from],
    ['Phone', enquiry.phone],
    ['Organisation', enquiry.organisation],
    [
      'Enquiry type',
      enquiry.enquiryType
        ? (ENQUIRY_TYPE_LABELS[enquiry.enquiryType] ?? enquiry.enquiryType)
        : null,
    ],
    [
      'Municipality',
      enquiry.municipality
        ? `${enquiry.municipality.name} (${enquiry.municipality.code})`
        : null,
    ],
    ['Sent from', enquiry.sourcePage],
    ['Received', received],
  ];
  const shown = details.filter((entry): entry is [string, string] => Boolean(entry[1]));

  const row = (label: string, value: string) => `
              <tr>
                <td style="padding:0 16px 6px 0;color:#6b7488;vertical-align:top;">${escapeHtml(label)}</td>
                <td style="padding:0 0 6px 0;">${escapeHtml(value)}</td>
              </tr>`;

  const heading = enquiry.subject
    ? `
            <p style="margin:0 0 12px 0;font-size:16px;"><strong>${escapeHtml(enquiry.subject)}</strong></p>`
    : '';

  const content = `
            <p style="margin:0 0 20px 0;">New enquiry through the contact form.</p>

            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px 0;font-size:14px;">${shown
              .map(([label, value]) => row(label, value))
              .join('')}
            </table>
${heading}
            <p style="margin:0;padding:16px;background-color:#f1f3f9;border-radius:8px;">
              ${escapeHtml(enquiry.message).replace(/\r?\n/g, '<br>')}
            </p>

            <p style="margin:20px 0 0 0;font-size:13px;color:#6b7488;">
              Reply to this email to answer the sender directly. Reference
              ${escapeHtml(enquiry.id)}.
            </p>`;

  return {
    to,
    replyTo: enquiry.email,
    subject: `Contact enquiry: ${enquiry.subject ?? `from ${enquiry.fullName}`}`,
    body:
      'New enquiry through the contact form.\n\n' +
      shown.map(([label, value]) => `${label}: ${value}\n`).join('') +
      (enquiry.subject ? `\n${enquiry.subject}\n` : '') +
      `\n${enquiry.message}\n\n` +
      `Reply to this email to answer the sender directly. Reference ${enquiry.id}.`,
    html: emailLayout(content),
  };
}
