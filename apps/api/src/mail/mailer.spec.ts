import type { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetEnv } from '../config/env';
import {
  LoggingMailer,
  SesMailer,
  SmtpMailer,
  UnconfiguredMailer,
  closeMailer,
  mailer,
} from './mailer';

const original = { ...process.env };

/**
 * Drop the memoised environment before each test, not only after.
 *
 * `config/logger.ts` calls `env()` while this file's imports are still being
 * resolved, so the environment is already cached by the time the first test
 * body runs. Without this the first test's `process.env.SMTP_HOST = ...` was
 * read by nobody, and it passed only on a machine whose `.env` happened to set
 * `SMTP_HOST`, which Nx loads into every task. On a clone with no `.env`, and
 * so in CI, it failed. Every later test was already covered by the `afterEach`
 * below, which is why only the first one ever broke.
 */
beforeEach(() => {
  resetEnv();
  closeMailer();
});

afterEach(() => {
  process.env = { ...original };
  // Both are memoised, and the choice of mailer is made from the environment,
  // so leaving either in place would decide the next test for it. Closing
  // matters beyond tidiness: an SMTP transport left open holds the event loop
  // and vitest never exits.
  resetEnv();
  closeMailer();
});

describe('mailer', () => {
  it('sends over SMTP once a relay is configured', () => {
    process.env.SMTP_HOST = 'localhost';

    expect(mailer()).toBeInstanceOf(SmtpMailer);
  });

  it('prefers the relay over logging even in development', () => {
    // Which is what makes development exercise the same path production does,
    // with Mailpit standing in for the inbox.
    process.env.NODE_ENV = 'development';
    process.env.SMTP_HOST = 'localhost';

    expect(mailer()).toBeInstanceOf(SmtpMailer);
  });

  it('logs instead of sending when no relay is configured in development', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.SMTP_HOST;

    expect(mailer()).toBeInstanceOf(LoggingMailer);
  });

  it('treats an empty SMTP_HOST as no relay', () => {
    // docker-compose passes `SMTP_HOST: ${SMTP_HOST:-}`, which arrives as an
    // empty string rather than an absent variable.
    process.env.NODE_ENV = 'development';
    process.env.SMTP_HOST = '';

    expect(mailer()).toBeInstanceOf(LoggingMailer);
  });

  it('refuses to send in production with no relay, rather than pretending', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.SMTP_HOST;

    const chosen = mailer();
    expect(chosen).toBeInstanceOf(UnconfiguredMailer);

    await expect(
      chosen.send({ to: 'a@b.test', subject: 'x', body: 'y' }),
    ).rejects.toThrow('No mail provider is configured');
  });

  it('memoises, so the SMTP transport is built once', () => {
    process.env.SMTP_HOST = 'localhost';

    expect(mailer()).toBe(mailer());
  });

  it('sends through SES when a region is configured', () => {
    // Cleared because env.ts refuses SES and SMTP together, and a developer's
    // .env copied from .env.example names the local Mailpit.
    delete process.env.SMTP_HOST;
    process.env.SES_REGION = 'af-south-1';

    expect(mailer()).toBeInstanceOf(SesMailer);
  });

  it('swallows a message without throwing when logging', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.SMTP_HOST;

    await expect(
      mailer().send({ to: 'a@b.test', subject: 'x', body: 'y' }),
    ).resolves.toBeUndefined();
  });
});

/**
 * A client that records the command it is handed instead of calling AWS.
 *
 * Only `send`, `destroy` and `config` are touched: nodemailer calls the first,
 * `SesMailer.close` the second, and the transport reads the region off the
 * third to build the message id.
 */
function recordingClient(): { client: SESv2Client; sent: SendEmailCommand[] } {
  const sent: SendEmailCommand[] = [];
  const client = {
    config: { region: async () => 'af-south-1' },
    send: async (command: SendEmailCommand) => {
      sent.push(command);
      return { MessageId: 'test-message-id' };
    },
    destroy: () => undefined,
  };

  return { client: client as unknown as SESv2Client, sent };
}

describe('SesMailer', () => {
  // The same .env leak as above: these build their own client, but env.ts
  // still refuses SES_REGION beside an SMTP_HOST the developer's .env sets.
  beforeEach(() => {
    delete process.env.SMTP_HOST;
  });

  it('sends the whole MIME message from the configured address', async () => {
    process.env.MAIL_FROM_ADDRESS = 'no-reply@example.test';
    process.env.MAIL_FROM_NAME = 'Social Contract';
    const { client, sent } = recordingClient();

    const ses = new SesMailer(client);
    await ses.send({
      to: 'reader@example.test',
      subject: 'Hello',
      body: 'Plain part',
      html: '<p>HTML part</p>',
      replyTo: 'author@example.test',
    });
    ses.close();

    expect(sent).toHaveLength(1);
    const input = sent[0].input;
    // The task role's policy matches on this address, so a change in how it
    // is written would refuse every send in production and nowhere else.
    expect(input.FromEmailAddress).toBe('Social Contract <no-reply@example.test>');
    expect(input.Destination?.ToAddresses).toEqual(['reader@example.test']);
    expect(input.ConfigurationSetName).toBeUndefined();

    const raw = Buffer.from(input.Content?.Raw?.Data ?? new Uint8Array()).toString();
    expect(raw).toContain('Subject: Hello');
    expect(raw).toContain('Reply-To: author@example.test');
    expect(raw).toContain('Plain part');
    expect(raw).toContain('<p>HTML part</p>');
  });

  it('names the configuration set on every message when one is configured', async () => {
    process.env.SES_REGION = 'af-south-1';
    process.env.SES_CONFIGURATION_SET = 'social-contract-production';
    const { client, sent } = recordingClient();

    const ses = new SesMailer(client);
    await ses.send({ to: 'a@example.test', subject: 'x', body: 'y' });
    ses.close();

    expect(sent[0].input.ConfigurationSetName).toBe('social-contract-production');
  });

  it('rethrows what SES refuses, so the caller can decide what it means', async () => {
    const { client } = recordingClient();
    (client as unknown as { send: () => Promise<never> }).send = async () => {
      throw new Error('AccessDenied');
    };

    const ses = new SesMailer(client);
    await expect(
      ses.send({ to: 'a@example.test', subject: 'x', body: 'y' }),
    ).rejects.toThrow('AccessDenied');
    ses.close();
  });
});
