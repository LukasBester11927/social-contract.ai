import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { createTransport, type Transporter } from 'nodemailer';
import { env } from '../config/env';
import { logger } from '../config/logger';

/** One outbound message. */
export interface MailMessage {
  to: string;
  subject: string;
  /**
   * The plain-text part. Required, never optional: some clients prefer it,
   * some readers are set to it, and a message with no text alternative scores
   * worse with spam filters than one that has both.
   */
  body: string;
  /** The HTML part, when there is a template for this message. */
  html?: string;
  /**
   * Where a reply goes, when that is somebody other than the From address.
   * Forwarded feedback sets it to the author, so answering them is a matter
   * of pressing Reply rather than digging their address out of the body.
   */
  replyTo?: string;
}

/**
 * Everything that sends email goes through this.
 *
 * An interface with one method, because the point is the seam rather than the
 * abstraction: verification, password reset and invitations all need to send
 * mail, and none of them should know which provider is in use or whether one
 * has been chosen at all.
 */
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/**
 * The development mailer: writes the message to the log instead of sending it.
 *
 * This is what open item 2 of `docs/auth-api-design.md` calls for. It means
 * the verification flow is testable end to end today, with the tester reading
 * the link out of the API's own output, and it means the day a provider is
 * chosen the change is one class and one line in `resolveMailer`.
 *
 * It logs at `warn` deliberately. An `info` line about a mail that was never
 * sent is the kind of thing that scrolls past in production for a fortnight
 * before anyone notices the address never received anything.
 */
export class LoggingMailer implements Mailer {
  async send(message: MailMessage): Promise<void> {
    logger.warn(
      { to: message.to, subject: message.subject, body: message.body },
      'No mail provider configured, logging the message instead of sending it',
    );
  }
}

/**
 * A mailer that refuses to pretend.
 *
 * Production must not silently drop mail that someone is waiting on, so
 * outside development the absence of a provider is an error at the point of
 * sending rather than a log line nobody reads.
 */
export class UnconfiguredMailer implements Mailer {
  async send(message: MailMessage): Promise<void> {
    logger.error(
      { to: message.to, subject: message.subject },
      'Refusing to send: no mail provider is configured',
    );

    throw new Error('No mail provider is configured');
  }
}

/**
 * Sends through a nodemailer transport.
 *
 * The two real mailers differ only in the transport they build, so the From
 * line, the message shape and the logging live here once. A third copy of
 * `sendMail` was the alternative, and the two would drift on the first field
 * somebody added to `MailMessage`.
 *
 * Failures are logged and rethrown rather than swallowed. Callers decide what
 * a failed send means: registration keeps the account and lets the visitor
 * press Resend, while a forwarded enquiry is already stored and only logs.
 */
abstract class TransportMailer implements Mailer {
  private readonly from: string;

  /**
   * @param extra Merged into every message. The SES mailer uses it to name
   *   its configuration set, which nodemailer reads per message rather than
   *   per transport.
   */
  protected constructor(
    private readonly transport: Transporter<{ messageId: string }>,
    private readonly extra: Record<string, unknown> = {},
  ) {
    const config = env();
    this.from = `${config.MAIL_FROM_NAME} <${config.MAIL_FROM_ADDRESS}>`;
  }

  /**
   * Release the transport.
   *
   * Nodemailer's SMTP transport keeps handles alive, so a process that never
   * closes it does not exit on its own. That shows up first in tests, as a
   * run that reports every assertion passing and then hangs.
   */
  close(): void {
    this.transport.close();
  }

  async send(message: MailMessage): Promise<void> {
    try {
      const result = await this.transport.sendMail({
        ...this.extra,
        from: this.from,
        to: message.to,
        subject: message.subject,
        text: message.body,
        html: message.html,
        replyTo: message.replyTo,
      });

      logger.info({ to: message.to, messageId: result.messageId }, 'Mail sent');
    } catch (error) {
      logger.error({ err: error, to: message.to }, 'Mail failed to send');
      throw error;
    }
  }
}

/**
 * Sends through an SMTP relay: Mailpit locally, SendGrid in sandbox.
 *
 * The transport is built once and reused. Nodemailer pools nothing by default
 * but it does keep the resolved configuration, and building one per message
 * would mean a TLS handshake per message.
 */
export class SmtpMailer extends TransportMailer {
  constructor() {
    const config = env();

    super(
      createTransport({
        host: config.SMTP_HOST,
        port: config.SMTP_PORT,
        secure: config.SMTP_SECURE,
        // Undefined rather than empty strings: nodemailer treats the presence
        // of an `auth` object as "authenticate", and offering blank
        // credentials to a relay that wants none is an error rather than a
        // no-op.
        auth: config.SMTP_USER
          ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD ?? '' }
          : undefined,
        tls: { rejectUnauthorized: config.SMTP_REJECT_UNAUTHORIZED },
      }),
    );
  }
}

/**
 * Sends through Amazon SES's v2 API: production.
 *
 * Not SES's SMTP interface, which af-south-1 does not offer, and not a second
 * region, which would carry every recipient's address and every forwarded
 * enquiry out of the one this data is kept in. The client picks its
 * credentials up from the ECS task role, so there is no SMTP password to
 * rotate or leak.
 *
 * Nodemailer still builds the MIME message, so the HTML and text parts,
 * Reply-To and headers come out exactly as they do over SMTP, and only the
 * last hop differs.
 */
export class SesMailer extends TransportMailer {
  private readonly client: SESv2Client;

  /**
   * @param client Defaults to one for `SES_REGION`. Tests pass a stand-in
   *   that records the command instead of calling AWS.
   */
  constructor(client?: SESv2Client) {
    const config = env();
    const ses = client ?? new SESv2Client({ region: config.SES_REGION });

    super(
      createTransport({ SES: { sesClient: ses, SendEmailCommand } }),
      config.SES_CONFIGURATION_SET
        ? { ses: { ConfigurationSetName: config.SES_CONFIGURATION_SET } }
        : {},
    );

    this.client = ses;
  }

  override close(): void {
    super.close();
    this.client.destroy();
  }
}

let cached: Mailer | undefined;

/**
 * The mailer for this process.
 *
 * `SES_REGION` or `SMTP_HOST` is the switch, rather than an explicit transport
 * name: a provider is either configured or it is not, and env.ts refuses both
 * at once. Locally the SMTP host is the Mailpit container, so development sends
 * real SMTP to a fake inbox and exercises the same message-building code
 * production does.
 *
 * Memoised so the transport is built once. `setMailer` exists for tests.
 *
 * @returns `SesMailer` when `SES_REGION` is set, `SmtpMailer` when a relay is.
 *   Otherwise the logging mailer in development and test, and one that throws
 *   in production, because the one thing worse than not sending is believing
 *   you did.
 */
export function mailer(): Mailer {
  if (cached) {
    return cached;
  }

  const config = env();

  if (config.SES_REGION) {
    cached = new SesMailer();
  } else if (config.SMTP_HOST) {
    cached = new SmtpMailer();
  } else {
    cached =
      config.NODE_ENV === 'production' ? new UnconfiguredMailer() : new LoggingMailer();
  }

  return cached;
}

/**
 * Swap the mailer. Tests use this to capture what would have been sent.
 *
 * @param replacement The stand-in, or undefined to fall back to `mailer`'s
 *   own choice on the next call. Closes whatever it replaces, so swapping
 *   does not strand an open transport.
 */
export function setMailer(replacement: Mailer | undefined): void {
  closeMailer();
  cached = replacement;
}

/**
 * Close the current mailer and forget it.
 *
 * Called on graceful shutdown, and between tests that build a real transport.
 * Safe to call when there is nothing to close.
 */
export function closeMailer(): void {
  if (cached instanceof TransportMailer) {
    cached.close();
  }

  cached = undefined;
}
