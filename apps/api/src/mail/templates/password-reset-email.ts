import { durationInWords } from '../../auth/duration';
import type { MailMessage } from '../mailer';
import { emailButton, emailLayout, escapeHtml } from './layout';

/**
 * Who set the reset in motion, which changes the opening line and nothing
 * else. `self` is the "Forgot password" form; `admin` is the user directory.
 */
export type PasswordResetOrigin = 'self' | 'admin';

/**
 * The "choose a new password" message.
 *
 * One template for both ways in, because the link and what it does are the
 * same. Only the first sentence differs: somebody who never pressed "Forgot
 * password" and receives "you asked to reset your password" will reasonably
 * conclude that somebody else did, and report a takeover that is really an
 * admin helping them.
 *
 * The admin variant does not name the admin. Unlike an invitation, this
 * arrives for an account the reader already holds, and "an administrator" is
 * enough to tell them it came from inside the organisation.
 *
 * @param link The reset URL, already carrying its token.
 * @param ttl How long the link lasts, as the configured duration string,
 *   which is spelled out ("7 days") before it reaches the reader.
 */
export function passwordResetEmail(
  to: string,
  link: string,
  ttl: string,
  origin: PasswordResetOrigin,
): MailMessage {
  const safeLink = escapeHtml(link);
  const lasts = durationInWords(ttl);
  const opening =
    origin === 'admin'
      ? 'An administrator has asked for a password reset on your Social-Contract.ai account.'
      : 'We received a request to reset the password on your Social-Contract.ai account.';

  const content = `
            <p style="margin:0 0 28px 0;">
              ${opening} Choose a new one using the link below. Every device
              that is signed in to the account will be signed out.
            </p>

            ${emailButton(safeLink, 'Reset Password')}

            <p style="margin:28px 0 0 0;font-size:13px;color:#6b7488;">
              The link is good for ${escapeHtml(lasts)} and works once. If the button
              does not work, paste this into your browser:<br>
              <a href="${safeLink}" style="color:#1f4fe0;word-break:break-all;">${safeLink}</a>
            </p>

            <p style="margin:28px 0 0 0;">
              If you did not expect this, you can ignore this email. Your password
              stays as it is until the link is used.
            </p>

            <p style="margin:16px 0 0 0;">
              Sincerely, The Social-Contract.ai Team
            </p>`;

  return {
    to,
    subject: 'Reset your password',
    body:
      `${opening}\n\n` +
      `Choose a new one using the link below. Every device that is signed in\n` +
      `to the account will be signed out.\n\n` +
      `${link}\n\n` +
      `The link is good for ${lasts} and works once.\n\n` +
      `If you did not expect this, you can ignore this email. Your password\n` +
      `stays as it is until the link is used.\n\n` +
      `Sincerely, The Social-Contract.ai Team`,
    html: emailLayout(content),
  };
}
