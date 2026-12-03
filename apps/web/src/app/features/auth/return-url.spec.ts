import { describe, expect, it } from 'vitest';
import { safeReturnUrl } from './return-url';

describe('safeReturnUrl', () => {
  it('keeps a same-origin path', () => {
    expect(safeReturnUrl('/dashboard/municipality/CPT')).toBe(
      '/dashboard/municipality/CPT',
    );
    expect(safeReturnUrl('/explore?province=WC')).toBe('/explore?province=WC');
  });

  it('falls back to the dashboard when nothing was asked for', () => {
    expect(safeReturnUrl(null)).toBe('/dashboard');
    expect(safeReturnUrl('')).toBe('/dashboard');
  });

  it('refuses a round trip back to the login form', () => {
    // `signedInGuard` reads the same parameter, so honouring this would send
    // a signed-in visitor from the form to the form.
    expect(safeReturnUrl('/login')).toBe('/dashboard');
    expect(safeReturnUrl('/login/')).toBe('/dashboard');
    expect(safeReturnUrl('/login?returnUrl=%2Flogin')).toBe('/dashboard');

    // Whole segment, so a path that merely starts with the same letters is
    // still honoured.
    expect(safeReturnUrl('/login-help')).toBe('/login-help');
  });

  it('refuses anything that would leave the origin', () => {
    // The two that matter: both survive a naive `startsWith('/')` check and
    // both send the browser to another host.
    expect(safeReturnUrl('//evil.test/pwn')).toBe('/dashboard');
    expect(safeReturnUrl('/\\evil.test/pwn')).toBe('/dashboard');

    expect(safeReturnUrl('https://evil.test')).toBe('/dashboard');
    expect(safeReturnUrl('javascript:alert(1)')).toBe('/dashboard');
    expect(safeReturnUrl('dashboard')).toBe('/dashboard');
  });
});
