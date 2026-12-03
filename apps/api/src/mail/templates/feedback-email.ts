import type { MailMessage } from '../mailer';
import { emailLayout, emailTimestamp, escapeHtml } from './layout';

/** What `feedbackEmail` needs to say who wrote what about where. */
export interface FeedbackEmailInput {
  id: string;
  municipality: { code: string; name: string };
  author: { email: string; displayName: string | null };
  neighbourhood: string;
  occupation: string;
  /**
   * In the order the form asks them. `answer` is the label the author picked,
   * such as "Mostly reliable", rather than the number stored for it, which
   * means nothing to somebody reading the inbox.
   */
  ratings: { prompt: string; answer: string }[];
  /** Null when the author left the comment blank. */
  message: string | null;
  createdAt: Date;
}

/**
 * The forwarded copy of one piece of citizen feedback, for the team inbox.
 *
 * Unlike every other template, nearly everything in here was typed by
 * somebody outside the team: the neighbourhood, the occupation, the message
 * and the display name.
 * All of it goes through `escapeHtml`, so a message containing `<img src=x
 * onerror=...>` arrives as the text it is. The message keeps its line breaks,
 * which are added back as `<br>` after escaping and never before.
 *
 * `replyTo` is the author, so the inbox answers them and not the no-reply
 * From address.
 *
 * @param to The configured `CITIZEN_FEEDBACK_EMAIL`.
 */
export function feedbackEmail(to: string, feedback: FeedbackEmailInput): MailMessage {
  const { municipality, author } = feedback;
  const from = author.displayName
    ? `${author.displayName} <${author.email}>`
    : author.email;
  const place = `${municipality.name} (${municipality.code})`;
  const received = emailTimestamp(feedback.createdAt);

  const row = (label: string, value: string) => `
              <tr>
                <td style="padding:0 16px 6px 0;color:#6b7488;vertical-align:top;">${escapeHtml(label)}</td>
                <td style="padding:0 0 6px 0;">${escapeHtml(value)}</td>
              </tr>`;

  const comment = feedback.message
    ? `
            <p style="margin:0;padding:16px;background-color:#f1f3f9;border-radius:8px;">
              ${escapeHtml(feedback.message).replace(/\r?\n/g, '<br>')}
            </p>`
    : `
            <p style="margin:0;color:#6b7488;">No comment left.</p>`;

  const content = `
            <p style="margin:0 0 20px 0;">
              New citizen feedback for <strong>${escapeHtml(place)}</strong>.
            </p>

            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px 0;font-size:14px;">${row('From', from)}${row('Neighbourhood', feedback.neighbourhood)}${row('Occupation', feedback.occupation)}${row('Received', received)}
            </table>

            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px 0;font-size:14px;">${feedback.ratings
              .map(({ prompt, answer }) => row(prompt, answer))
              .join('')}
            </table>
${comment}

            <p style="margin:20px 0 0 0;font-size:13px;color:#6b7488;">
              Reply to this email to answer the author directly. Reference
              ${escapeHtml(feedback.id)}.
            </p>`;

  return {
    to,
    replyTo: author.email,
    subject: `Citizen feedback for ${municipality.name}: ${feedback.neighbourhood}`,
    body:
      `New citizen feedback for ${place}.\n\n` +
      `From: ${from}\n` +
      `Neighbourhood: ${feedback.neighbourhood}\n` +
      `Occupation: ${feedback.occupation}\n` +
      `Received: ${received}\n\n` +
      feedback.ratings.map(({ prompt, answer }) => `${prompt} ${answer}\n`).join('') +
      `\n${feedback.message ?? 'No comment left.'}\n\n` +
      `Reply to this email to answer the author directly. Reference ${feedback.id}.`,
    html: emailLayout(content),
  };
}
