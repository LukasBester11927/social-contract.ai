import { describe, expect, it } from 'vitest';
import { verificationEmail } from './verification-email';

const LINK = 'http://localhost:4200/verify-email/confirm?token=abc123';

describe('verificationEmail', () => {
  const message = verificationEmail('tshilidzi@example.com', LINK, '24h');

  it('carries both parts, because some readers only show one', () => {
    expect(message.body).toContain(LINK);
    expect(message.html).toBeTruthy();
    expect(message.html).toContain('Verify Email');
  });

  it('puts the link in the button and in plain sight', () => {
    // The visible fallback matters: a client that mangles the button leaves
    // the reader with nothing to click otherwise.
    const occurrences = message.html?.match(/verify-email\/confirm/g) ?? [];
    expect(occurrences.length).toBeGreaterThanOrEqual(2);
  });

  it('escapes the link rather than trusting it', () => {
    const nasty = verificationEmail(
      'a@b.test',
      'https://example.test/?a=1&b="><script>alert(1)</script>',
      '24h',
    );

    expect(nasty.html).not.toContain('<script>');
    expect(nasty.html).toContain('&amp;');
    expect(nasty.html).toContain('&lt;script&gt;');
  });

  it('uses tables and inline styles, which is what Outlook renders', () => {
    // A regression guard rather than a style preference: a div-and-class
    // rewrite of this template would look fine everywhere except Word's HTML
    // engine, which is where it would not be noticed.
    expect(message.html).toContain('<table');
    expect(message.html).not.toContain('display:flex');
    expect(message.html).not.toContain('<style');
  });

  it('points the logo and the footer link at the configured site', () => {
    expect(message.html).toContain('/email/logo.png');
    expect(message.html).toContain('Visit website');
  });
});

describe('verificationEmail lifetime', () => {
  it('spells the lifetime out rather than printing the config string', () => {
    const message = verificationEmail('a@b.test', LINK, '24h');

    expect(message.body).toContain('good for 24 hours');
    expect(message.html).toContain('good for 24 hours');
  });
});
