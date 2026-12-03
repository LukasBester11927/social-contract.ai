import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const listPublications = vi.hoisted(() => vi.fn());
const resolvePublicationDownload = vi.hoisted(() => vi.fn());
vi.mock('../publications/publications.service', () => ({
  listPublications,
  resolvePublicationDownload,
}));
vi.mock('../db/client', () => ({ pingDatabase: vi.fn() }));

/**
 * The account `requireAuth` looks up, which is whatever the last `bearer`
 * signed for. There is no database here, and every test makes one caller.
 */
const caller = vi.hoisted(() => ({
  account: undefined as
    { role: 'user'; emailVerifiedAt: Date | null; disabledAt: Date | null } | undefined,
}));
vi.mock('../auth/current-account', () => ({
  currentAccount: async () => caller.account,
}));

// Imported after the mocks so the router picks up the stubbed service.
const { createApp } = await import('../app');
const { signAccessToken } = await import('../auth/tokens.service');
const app = createApp();

const PATH = '/api/publications/audit-outcomes-review-2025/download';

/**
 * A real signed token, so requireAuth and requireVerified are exercised rather
 * than stubbed.
 *
 * @param emailVerifiedAt Null signs a token for an unconfirmed address.
 */
async function bearer(emailVerifiedAt: Date | null = new Date()): Promise<string> {
  caller.account = { role: 'user', emailVerifiedAt, disabledAt: null };

  return `Bearer ${await signAccessToken({
    id: 'b0a1c2d3-0000-4000-8000-000000000002',
    role: 'user',
    emailVerifiedAt,
  })}`;
}

const link = {
  url: 'https://storage.example.test/private/publications/a.pdf?X-Amz-Signature=x',
  filename: 'audit-outcomes-review-2025.pdf',
  expiresAt: '2026-01-01T00:00:00.000Z',
};

describe('GET /api/publications/:slug/download', () => {
  beforeEach(() => {
    resolvePublicationDownload.mockReset();
    resolvePublicationDownload.mockResolvedValue(link);
  });

  it('refuses an anonymous caller', async () => {
    const response = await request(app).get(PATH);

    expect(response.status).toBe(401);
    expect(resolvePublicationDownload).not.toHaveBeenCalled();
  });

  it('refuses an account that has not confirmed its address', async () => {
    const response = await request(app)
      .get(PATH)
      .set('Authorization', await bearer(null));

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    expect(resolvePublicationDownload).not.toHaveBeenCalled();
  });

  it('hands back the signed link, and never caches it', async () => {
    const response = await request(app)
      .get(PATH)
      .set('Authorization', await bearer());

    expect(response.status).toBe(200);
    expect(response.body).toEqual(link);
    // The payload is a link that expires; a cached copy of it is a link that
    // has already run out.
    expect(response.headers['cache-control']).toBe('no-store');
    expect(resolvePublicationDownload).toHaveBeenCalledWith(
      'audit-outcomes-review-2025',
      'b0a1c2d3-0000-4000-8000-000000000002',
    );
  });

  it('refuses a slug that is not one', async () => {
    const response = await request(app)
      .get('/api/publications/..%2F..%2Fetc/download')
      .set('Authorization', await bearer());

    // 422 rather than 404: the schema turns it away before anything looks for
    // a row, which is the same answer every other validated route gives.
    expect(response.status).toBe(422);
    expect(resolvePublicationDownload).not.toHaveBeenCalled();
  });
});
