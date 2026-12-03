import { env } from '../../config/env';

/**
 * Escape text that is about to be interpolated into HTML.
 *
 * Today the only values that reach a template are links the API built from
 * configuration plus its own random tokens, so nothing hostile can get in.
 * Everything is escaped anyway because the day somebody interpolates a
 * display name into one of these is the day it matters, and a set of
 * templates that escapes nothing teaches the next person to do the same.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * South African time, which is where every reader of these emails is.
 *
 * A server has no idea of its reader's zone, and the container runs on UTC,
 * so leaving the zone to the runtime would stamp a submission made at nine in
 * the morning in Durban as seven.
 */
const TIMESTAMP = new Intl.DateTimeFormat('en-ZA', {
  timeZone: 'Africa/Johannesburg',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'short',
});

/**
 * A moment as a person reads it, such as "2 October 2026 at 10:14 SAST".
 *
 * For anything an email shows. `toISOString()` is for the wire and the logs:
 * in an inbox it reads as `2026-10-02T08:14:03.123Z`, two hours off for
 * anybody who does not know what the Z means. ICU spaces some locales with a
 * narrow no-break space, which is folded to a plain one here for the
 * plain-text part.
 */
export function emailTimestamp(moment: Date): string {
  return TIMESTAMP.format(moment).replace(/\s/g, ' ');
}

/**
 * Chrome shared by every email: the logo, the white card it all sits on, and
 * the footer.
 *
 * Tables rather than divs, and inline styles rather than a stylesheet, because
 * Outlook on Windows renders mail through Word's HTML engine: no flexbox, no
 * grid, and `<style>` blocks are unreliable across clients generally. This
 * reads like 2005 markup on purpose.
 *
 * @param content The card's inner HTML, already escaped by the caller.
 */
export function emailLayout(content: string): string {
  const config = env();
  const site = config.WEB_APP_URL;
  const year = new Date().getFullYear();

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<title>Social Contract</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f3f9;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f1f3f9" style="background-color:#f1f3f9;">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background-color:#ffffff;border-radius:12px;">
        <tr>
          <td style="padding:40px 40px 0 40px;">
            <img src="${site}/email/logo.png" width="162" height="30" alt="social-contract.ai"
                 style="display:block;border:0;outline:none;text-decoration:none;height:auto;">
          </td>
        </tr>
        <tr>
          <td style="padding:40px 40px 32px 40px;font-family:Roboto,'Helvetica Neue',Arial,sans-serif;font-size:16px;line-height:1.6;color:#4a5568;">
${content}
          </td>
        </tr>
        <tr>
          <td style="padding:0 40px 40px 40px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td align="left" style="font-family:Roboto,'Helvetica Neue',Arial,sans-serif;font-size:13px;color:#6b7488;">
                  &copy; ${year} Social-Contract.ai
                </td>
                <td align="right" style="font-family:Roboto,'Helvetica Neue',Arial,sans-serif;font-size:13px;">
                  <a href="${site}" style="color:#1f4fe0;text-decoration:none;font-weight:500;">Visit website</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

/**
 * A filled blue button.
 *
 * Built as a single-cell table rather than a padded anchor: Word's engine
 * drops padding on an inline element, which in Outlook turns the button into
 * bare blue text. The `border-radius` it ignores, so the button is a rectangle
 * there, which is a fair trade for it being a button at all.
 *
 * @param label Shown on the button. Not escaped: callers pass literals.
 */
export function emailButton(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0">
  <tr>
    <td align="center" bgcolor="#1f4fe0" style="background-color:#1f4fe0;border-radius:999px;">
      <a href="${href}" style="display:inline-block;padding:14px 28px;font-family:Roboto,'Helvetica Neue',Arial,sans-serif;font-size:16px;font-weight:500;line-height:1;color:#ffffff;text-decoration:none;border-radius:999px;">${label}</a>
    </td>
  </tr>
</table>`;
}
