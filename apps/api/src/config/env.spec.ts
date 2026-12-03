import { describe, expect, it } from 'vitest';
import { loadEnv } from './env';

const valid = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
};

describe('loadEnv', () => {
  it('applies defaults for optional variables', () => {
    const env = loadEnv(valid);

    expect(env.API_PORT).toBe(3000);
    expect(env.API_PREFIX).toBe('/api');
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:4200']);
    expect(env.DATABASE_SSL).toBe(false);
    expect(env.DATABASE_SSL_REJECT_UNAUTHORIZED).toBe(true);
    expect(env.TRUST_PROXY).toBe(0);
  });

  it('defaults the connection and keep-alive timeouts', () => {
    const env = loadEnv(valid);

    expect(env.DATABASE_CONNECTION_TIMEOUT_MS).toBe(5000);
    expect(env.DATABASE_STATEMENT_TIMEOUT_MS).toBe(30_000);
    expect(env.DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS).toBe(60_000);
    // Above an ALB's default 60 second idle timeout, or the balancer reuses
    // sockets Node has already closed and answers 502.
    expect(env.HTTP_KEEP_ALIVE_TIMEOUT_MS).toBe(65_000);
  });

  it('lets 0 turn a database timeout off, and reads a blank one as unset', () => {
    // The migrator runs with DATABASE_STATEMENT_TIMEOUT_MS=0.
    expect(
      loadEnv({ ...valid, DATABASE_STATEMENT_TIMEOUT_MS: '0' })
        .DATABASE_STATEMENT_TIMEOUT_MS,
    ).toBe(0);
    // `Number('')` is 0, so without the blank check an empty value in a
    // compose file would quietly mean "no timeout".
    expect(
      loadEnv({ ...valid, DATABASE_STATEMENT_TIMEOUT_MS: '' })
        .DATABASE_STATEMENT_TIMEOUT_MS,
    ).toBe(30_000);
  });

  it('reads a proxy hop count as a number and an address list as a string', () => {
    expect(loadEnv({ ...valid, TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1);
    expect(loadEnv({ ...valid, TRUST_PROXY: 'loopback,10.0.0.0/8' }).TRUST_PROXY).toBe(
      'loopback,10.0.0.0/8',
    );
  });

  it('refuses TRUST_PROXY=true, which trusts the whole forwarded chain', () => {
    expect(() => loadEnv({ ...valid, TRUST_PROXY: 'true' })).toThrow(/TRUST_PROXY/);
  });

  it('leaves the admin account unset when neither half is given', () => {
    const env = loadEnv(valid);

    expect(env.ADMIN_EMAIL).toBeUndefined();
    expect(env.ADMIN_PASSWORD).toBeUndefined();
  });

  it('lower-cases the admin address', () => {
    const env = loadEnv({
      ...valid,
      ADMIN_EMAIL: '  Admin@Example.COM ',
      ADMIN_PASSWORD: 'a-long-enough-password',
    });

    // `users_email_key` indexes lower(email), so a mixed-case value here has
    // to normalise the same way the register and login schemas do or the
    // lookup in `ensureBootstrapAdmin` misses an account that is already there
    // and tries to insert a second one.
    expect(env.ADMIN_EMAIL).toBe('admin@example.com');
  });

  it('refuses one half of the admin credentials without the other', () => {
    expect(() => loadEnv({ ...valid, ADMIN_EMAIL: 'admin@example.com' })).toThrow(
      /ADMIN_EMAIL and ADMIN_PASSWORD/,
    );

    expect(() =>
      loadEnv({ ...valid, ADMIN_PASSWORD: 'a-long-enough-password' }),
    ).toThrow(/ADMIN_EMAIL and ADMIN_PASSWORD/);
  });

  it('refuses an admin password too short to be worth having', () => {
    expect(() =>
      loadEnv({
        ...valid,
        ADMIN_EMAIL: 'admin@example.com',
        ADMIN_PASSWORD: 'short',
      }),
    ).toThrow(/at least 12 characters/);
  });

  it('defaults mail to the local Mailpit relay', () => {
    const env = loadEnv(valid);

    expect(env.SMTP_HOST).toBeUndefined();
    expect(env.SMTP_PORT).toBe(1025);
    expect(env.SMTP_SECURE).toBe(false);
    expect(env.SMTP_REJECT_UNAUTHORIZED).toBe(true);
    expect(env.MAIL_FROM_NAME).toBe('Social Contract');
  });

  it('refuses SES and an SMTP relay at once', () => {
    expect(() =>
      loadEnv({ ...valid, SES_REGION: 'af-south-1', SMTP_HOST: 'smtp.example.test' }),
    ).toThrow(/SES_REGION and SMTP_HOST/);
  });

  it('refuses an SES configuration set with no SES region to send through', () => {
    expect(() =>
      loadEnv({ ...valid, SES_CONFIGURATION_SET: 'social-contract' }),
    ).toThrow(/SES_CONFIGURATION_SET needs SES_REGION/);
  });

  it('reads an empty SES_REGION as unset, as docker-compose writes it', () => {
    expect(loadEnv({ ...valid, SES_REGION: '' }).SES_REGION).toBeUndefined();
  });

  it('reads the SMTP booleans as strings, because that is what env gives it', () => {
    const env = loadEnv({
      ...valid,
      SMTP_SECURE: 'true',
      SMTP_REJECT_UNAUTHORIZED: 'false',
      SMTP_PORT: '465',
    });

    expect(env.SMTP_SECURE).toBe(true);
    expect(env.SMTP_REJECT_UNAUTHORIZED).toBe(false);
    expect(env.SMTP_PORT).toBe(465);
  });

  it('splits CORS_ORIGINS on commas', () => {
    const env = loadEnv({
      ...valid,
      CORS_ORIGINS: 'http://localhost:4200, https://socialcontracts.co.za',
    });

    expect(env.CORS_ORIGINS).toEqual([
      'http://localhost:4200',
      'https://socialcontracts.co.za',
    ]);
  });

  it('rejects a missing DATABASE_URL', () => {
    const { DATABASE_URL, ...withoutDb } = valid;
    void DATABASE_URL;

    expect(() => loadEnv(withoutDb)).toThrow(/DATABASE_URL/);
  });

  it('rejects short JWT secrets', () => {
    expect(() => loadEnv({ ...valid, JWT_ACCESS_SECRET: 'too-short' })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
  });

  it('rejects reusing one secret for both tokens', () => {
    expect(() =>
      loadEnv({ ...valid, JWT_REFRESH_SECRET: valid.JWT_ACCESS_SECRET }),
    ).toThrow(/must differ/);
  });
});
