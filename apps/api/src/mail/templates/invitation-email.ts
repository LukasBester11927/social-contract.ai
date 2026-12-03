import { durationInWords } from '../../auth/duration';
import type { MailMessage } from '../mailer';
import { emailButton, emailLayout, escapeHtml } from './layout';

/**
 * The "an admin has created an account for you" message.
 *
 * Says nothing about the role the invitation carries. Whether somebody is
 * being set up as an admin or as an ordinary reader is internal detail that
 * would only puzzle the recipient, and the words on the button have to work
 * for both.
 *
 * Unlike the verification mail, this one arrives unasked for, so it names the
 * person who sent it where that is known. Somebody who was told at a meeting
 * that an account was coming can match the message to the conversation, and
 * somebody who was not has the one detail that makes "I did not expect this"
 * worth reporting.
 *
 * @param link The invitation URL, already carrying its token.
 * @param ttl How long the link lasts, as the configured duration string,
 *   which is spelled out ("7 days") before it reaches the reader.
 * @param invitedBy The inviting admin's display name, or null when they have
 *   not set one.
 */
export function invitationEmail(
  to: string,
  link: string,
  ttl: string,
  invitedBy: string | null,
): MailMessage {
  const safeLink = escapeHtml(link);
  const lasts = durationInWords(ttl);
  const from = invitedBy
    ? `${escapeHtml(invitedBy)} has created an account for you on Social-Contract.ai.`
    : 'An account has been created for you on Social-Contract.ai.';
  const fromText = invitedBy
    ? `${invitedBy} has created an account for you on Social-Contract.ai.`
    : 'An account has been created for you on Social-Contract.ai.';

  const content = `
            <p style="margin:0 0 28px 0;">
              ${from} Choose a password using the link below and the account is
              yours. Nobody else has ever held it.
            </p>

            ${emailButton(safeLink, 'Create Your Account')}

            <p style="margin:28px 0 0 0;font-size:13px;color:#6b7488;">
              The link is good for ${escapeHtml(lasts)}. If the button does not work,
              paste this into your browser:<br>
              <a href="${safeLink}" style="color:#1f4fe0;word-break:break-all;">${safeLink}</a>
            </p>

            <p style="margin:28px 0 0 0;">
              If you were not expecting this invitation, please disregard this
              email. No account exists until the link is used.
            </p>

            <p style="margin:16px 0 0 0;">
              Sincerely, The Social-Contract.ai Team
            </p>`;

  return {
    to,
    subject: 'You have been invited to Social-Contract.ai',
    body:
      `${fromText}\n\n` +
      `Choose a password using the link below and the account is yours.\n` +
      `Nobody else has ever held it.\n\n` +
      `${link}\n\n` +
      `The link is good for ${lasts}.\n\n` +
      `If you were not expecting this invitation, please disregard this email.\n` +
      `No account exists until the link is used.\n\n` +
      `Sincerely, The Social-Contract.ai Team`,
    html: emailLayout(content),
  };
}
