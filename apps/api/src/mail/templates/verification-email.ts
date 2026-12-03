import { durationInWords } from '../../auth/duration';
import type { MailMessage } from '../mailer';
import { emailButton, emailLayout, escapeHtml } from './layout';

/**
 * The "confirm your address" message sent on registration and on resend.
 *
 * Both parts are built here. The plain-text alternative is not an afterthought:
 * some clients show it by preference, some people set their reader to it, and
 * a message with no text part scores worse with spam filters than one with.
 *
 * @param link The verification URL, already carrying its token.
 * @param ttl How long the link lasts, as the configured duration string,
 *   which is spelled out ("7 days") before it reaches the reader.
 */
export function verificationEmail(to: string, link: string, ttl: string): MailMessage {
  const safeLink = escapeHtml(link);
  const lasts = durationInWords(ttl);

  const content = `
            <p style="margin:0 0 28px 0;">
              Thank you for registering with Social-Contract.ai. To complete your
              registration, please verify your email address by clicking the link below:
            </p>

            ${emailButton(safeLink, 'Verify Email')}

            <p style="margin:28px 0 0 0;font-size:13px;color:#6b7488;">
              The link is good for ${escapeHtml(lasts)}. If the button does not work,
              paste this into your browser:<br>
              <a href="${safeLink}" style="color:#1f4fe0;word-break:break-all;">${safeLink}</a>
            </p>

            <p style="margin:28px 0 0 0;">
              If you did not create this account, please disregard this email.
            </p>

            <p style="margin:16px 0 0 0;">
              Sincerely, The Social-Contract.ai Team
            </p>`;

  return {
    to,
    subject: 'Verify your email address',
    body:
      `Thank you for registering with Social-Contract.ai.\n\n` +
      `To complete your registration, verify your email address:\n\n` +
      `${link}\n\n` +
      `The link is good for ${lasts}.\n\n` +
      `If you did not create this account, please disregard this email.\n\n` +
      `Sincerely, The Social-Contract.ai Team`,
    html: emailLayout(content),
  };
}
